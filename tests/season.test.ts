import 'reflect-metadata';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { getPool, closePool, migrate, eventsForYear, listEvents, aggregateChange, aggregateYoy, parseHistoryRows } from '@ragyu/core';
import { createApp } from '../apps/api/src/bootstrap';

const H = { 'X-Requested-With': 'ragyu' };

describe('Özel gün takvimi ve hesap mantığı (saf)', () => {
  it('sabit ve hareketli günler doğru tarihte', () => {
    const e = Object.fromEntries(eventsForYear(2026).map((x) => [x.key, x]));
    expect(e.anneler.start).toBe('2026-05-10'); expect(e.babalar.start).toBe('2026-06-21'); expect(e.efsane_cuma.start).toBe('2026-11-27'); expect(e.efsane_cuma.end).toBe('2026-11-30');
    expect(e.kurban_bayrami.start).toBe('2026-05-27'); expect(e.kurban_bayrami.windowStart).toBe('2026-05-13'); expect(e.kurban_bayrami.baselineEnd).toBe('2026-05-12'); expect(e.kurban_bayrami.baselineStart).toBe('2026-04-15');
    expect(e.yilbasi.end).toBe('2027-01-01'); expect(eventsForYear(2040).some((x) => x.key === 'ramazan')).toBe(false);
  });
  it('liste: durum ve gün sayısı', () => {
    const l = listEvents(new Date('2026-12-02T10:00:00Z')); const bf = l.find((x) => x.id === 'efsane_cuma-2026')!; expect(bf.status).toBe('past');
    expect(l.find((x) => x.id === 'ramazan-2027')!.status).toBe('upcoming'); expect(listEvents(new Date('2026-12-25T10:00:00Z')).find((x) => x.id === 'yilbasi-2026')!.status).toBe('ongoing');
  });
  it('değişim ve yıllık fark toplama', () => {
    const a = aggregateChange([{ source: 'A', code: 'x', win: 110, base: 100 }, { source: 'A', code: 'y', win: 90, base: 100 }, { source: 'A', code: 'z', win: 130, base: 100 }, { source: 'B', code: 'x', win: 100, base: null }]);
    expect(a.sources).toHaveLength(1); expect(a.sources[0].avgChangePct).toBe('10'); expect(a.sources[0].up).toBe(2); expect(a.sources[0].down).toBe(1); expect(a.overall.compared).toBe(3);
    const y = aggregateYoy([{ source: 'A', code: 'x', win: 120, base: 100 }, { source: 'A', code: 'q', win: 50, base: 40 }], [{ source: 'a', code: 'X', win: 100, base: 90 }]);
    expect(y.sources).toEqual([{ source: 'A', compared: 1, yoyPct: '20' }]);
  });
  it('CSV satırları: tarih biçimleri, Türkçe ondalık ve hatalar', () => {
    const r = parseHistoryRows([['Tarih', 'Rakip', 'Ürün Kodu', 'TL/kg'], ['15.03.2025', 'A', 'x', '780,50'], ['2025-03-16', 'A', 'x', '790'], ['31.02.2025', 'A', 'x', '1'], ['01.03.2025', '', 'x', '1'], ['01.03.2025', 'A', 'x', 'abc']]);
    expect(r.ok.map((x) => [x.date, x.price])).toEqual([['2025-03-15', '780.5'], ['2025-03-16', '790']]); expect(r.bad).toHaveLength(3);
    expect(parseHistoryRows([['a', 'b']]).headerError).toContain('Başlıklar');
  });
});

describe('Mevsim analizi API', () => {
  let app: any; let admin: any; let sourceId: string; let cpId: string;
  beforeAll(async () => {
    const db = getPool(); await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await migrate(db);
    app = await createApp(); await app.init();
    await request(app.getHttpServer()).post('/api/setup/admin').set(H).send({ token: process.env.SETUP_TOKEN, username: 'yonetici', displayName: 'Yönetici', password: 'Guclu-Parola-12' });
    admin = request.agent(app.getHttpServer()); await admin.post('/api/auth/login').set(H).send({ username: 'yonetici', password: 'Guclu-Parola-12' });
    const p = await admin.post('/api/products').set(H).send({ code: 'RGY-1', name: 'Dana Kıyma', variants: [{ sku: 'RGY-1-400', packQty: 400, packUnit: 'g', price: 300 }] });
    const variantId = (await admin.get(`/api/products/${p.body.id}`)).body.variants[0].variant.id;
    const org = (await db.query('SELECT id FROM organizations LIMIT 1')).rows[0].id;
    sourceId = (await db.query(`INSERT INTO sources(org_id,name,domain) VALUES ($1,'Hal Market','hal.test') RETURNING id`, [org])).rows[0].id;
    cpId = (await db.query(`INSERT INTO competitor_products(org_id,source_id,title) VALUES ($1,$2,'Dana Kıyma 400 g') RETURNING id`, [org, sourceId])).rows[0].id;
    const tu = (await db.query(`INSERT INTO tracked_urls(org_id,source_id,competitor_product_id,url,origin) VALUES ($1,$2,$3,'http://hal.test/x','manual') RETURNING id`, [org, sourceId, cpId])).rows[0].id;
    await db.query(`INSERT INTO product_links(org_id,variant_id,competitor_product_id,status,origin) VALUES ($1,$2,$3,'approved','manual')`, [org, variantId, cpId]);
    // Kurban Bayramı 2026: normal dönem 15 Nis–12 May → 700 TL/kg; pencere 13–30 May → 770 TL/kg
    const obs = (day: string, unit: number) => db.query(`INSERT INTO price_observations(org_id,tracked_url_id,competitor_product_id,url,observed_at,sale_price,unit_price,base_unit,quality) VALUES ($1,$2,$3,'u',$4,$5,$6,'g','ok')`, [org, tu, cpId, day + 'T12:00:00Z', unit * 0.4, unit]);
    await obs('2026-04-20', 700); await obs('2026-05-05', 700); await obs('2026-05-20', 770); await obs('2026-05-28', 770);
  });
  afterAll(async () => { await app?.close(); await closePool(); });

  it('bu yıl değişimi hesaplanır; geçen yıl verisi yokken bunu bildirir; CSV yüklenince kıyas açılır', async () => {
    const ev = await admin.get('/api/season/events'); expect(ev.status).toBe(200); expect(ev.body.events.length).toBeGreaterThan(5); expect(ev.body.history.rows).toBe(0);
    let r = (await admin.get('/api/season/report?event=kurban_bayrami-2026')).body;
    expect(r.current.hasData).toBe(true); expect(r.current.sources[0].source).toBe('Hal Market'); expect(r.current.overall.avgChangePct).toBe('10'); expect(r.previous.hasData).toBe(false);
    expect((await admin.get('/api/season/report?event=yok-2026')).status).toBe(404);
    const csv = 'Tarih;Rakip;Ürün Kodu;TL/kg\n01.06.2025;Hal Market;RGY-1;600\n20.06.2025;Hal Market;RGY-1;660\n10.06.2025;Bilinmeyen;RGY-1;1\n';
    // Kurban 2025: 6–9 Haz; pencere 23 May–9 Haz; normal dönem 25 Nis–22 May → burada veri 1 Haz (pencere) ve 20 Haz (dışarıda)
    const up = await admin.post('/api/season/history/import').set(H).attach('file', Buffer.from(csv), 'gecmis.csv'); expect(up.status).toBe(201); expect(up.body.inserted).toBe(3); expect(up.body.unknownSources).toEqual(['Bilinmeyen']);
    const csv2 = 'Tarih;Rakip;Ürün Kodu;TL/kg\n10.05.2025;Hal Market;RGY-1;550\n01.06.2025;Hal Market;RGY-1;600\n';
    expect((await admin.post('/api/season/history/import').set(H).attach('file', Buffer.from(csv2), 'g2.csv')).status).toBe(201);
    r = (await admin.get('/api/season/report?event=kurban_bayrami-2026')).body;
    expect(r.previous.hasData).toBe(true); expect(r.yoy.sources[0].yoyPct).toBe('28.3');          // 770 / 600 − 1
    expect(r.previous.overall.avgChangePct).toBe('9.1');                                          // 600 / 550 − 1
    const b = (await admin.get('/api/season/history')).body; expect(b).toHaveLength(2);
    expect((await admin.delete(`/api/season/history/${b[0].id}`).set(H)).status).toBe(200);
    expect((await admin.get('/api/season/history')).body).toHaveLength(1);
    expect((await admin.post('/api/season/history/import').set(H).attach('file', Buffer.from('a;b\n1;2\n'), 'x.csv')).status).toBe(400);
    expect((await request(app.getHttpServer()).get('/api/season/events')).status).toBe(401);
  });
});
