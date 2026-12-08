import 'reflect-metadata';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { getPool, closePool, migrate, detectSpecialDays, campaignSpecialDays } from '@ragyu/core';
import { createApp } from '../apps/api/src/bootstrap';

const H = { 'X-Requested-With': 'ragyu' };

describe('Özel gün etiketleme (saf)', () => {
  it('Türkçe karakter, büyük-küçük harf ve yazım farkları aynı özel güne gider', () => {
    for (const t of ['Yılbaşı fırsatları', 'YILBAŞI İNDİRİMİ', 'yilbasi kampanyasi', 'Yılbaşına özel %20 indirim', 'Yeni yıl sofrası', 'yilbasi-sofrasi-l-12']) expect(detectSpecialDays(t)).toEqual(['yilbasi']);
    expect(detectSpecialDays('Black Friday başladı')).toEqual(['efsane_cuma']);
    expect(detectSpecialDays('BLACKFRIDAY')).toEqual(['efsane_cuma']);
    expect(detectSpecialDays('Efsane Cuma indirimleri')).toEqual(['efsane_cuma']);
    expect(detectSpecialDays('Kurban Bayramı için kuzu')).toEqual(['kurban_bayrami']);
    expect(detectSpecialDays('Ramazan Bayramı kampanyası')).toEqual(['ramazan_bayrami']);
    expect(detectSpecialDays('Şeker Bayramı')).toEqual(['ramazan_bayrami']);
    expect(detectSpecialDays('Ramazan ayına özel iftar paketi')).toEqual(['ramazan']);
    expect(detectSpecialDays('Sevgililer Günü menüsü')).toEqual(['sevgililer']);
    expect(detectSpecialDays('Anneler Günü %10 indirim')).toEqual(['anneler']);
    expect(detectSpecialDays('BABALAR GÜNÜ')).toEqual(['babalar']);
    expect(detectSpecialDays('Cumhuriyet Bayramı özel')).toEqual(['cumhuriyet']);
    expect(detectSpecialDays('23 Nisan coşkusu')).toEqual(['nisan23']);
  });
  it('özel günle ilgisiz metin etiketlenmez; belirsiz "bayram" ayrı etiket alır; birden çok özel gün birlikte gelir', () => {
    expect(detectSpecialDays('Kıyma çeşitlerinde %15 indirim', null, '')).toEqual([]);
    expect(detectSpecialDays('Cuma günü kargo ücretsiz')).toEqual([]);
    expect(detectSpecialDays('Bayram indirimi')).toEqual(['bayram']);
    expect(detectSpecialDays('Kurban Bayramı indirimi')).not.toContain('bayram');
    expect(detectSpecialDays('Yılbaşı ve Sevgililer Günü paketleri')).toEqual(['yilbasi', 'sevgililer']);
  });
  it('kampanya satırı: başlık, açıklama, bağlantı adresi ve afiş yazısına bakar', () => {
    expect(campaignSpecialDays({ title: 'Hafta sonu fırsatı', link_url: 'https://x.com/tr/yilbasi-sofrasi-l-1' })).toEqual(['yilbasi']);
    expect(campaignSpecialDays({ title: 'Büyük indirim', ocr_text: 'BLACK FRIDAY\n%30 indirim' })).toEqual(['efsane_cuma']);
    expect(campaignSpecialDays({ title: 'Fırsat', description: 'Babalar Günü için' })).toEqual(['babalar']);
  });
});

describe('Özel güne göre kampanya listesi (API)', () => {
  let app: any; let admin: any; let viewer: any;
  beforeAll(async () => {
    const db = getPool(); await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await migrate(db);
    app = await createApp(); await app.init();
    await request(app.getHttpServer()).post('/api/setup/admin').set(H).send({ token: process.env.SETUP_TOKEN, username: 'yonetici', displayName: 'Yönetici', password: 'Guclu-Parola-12' });
    admin = request.agent(app.getHttpServer()); await admin.post('/api/auth/login').set(H).send({ username: 'yonetici', password: 'Guclu-Parola-12' });
    await admin.post('/api/users').set(H).send({ username: 'izleyici', displayName: 'İzleyici', role: 'viewer', password: 'Guclu-Parola-34' });
    await db.query(`UPDATE users SET must_change_password=false WHERE username='izleyici'`);
    viewer = request.agent(app.getHttpServer()); await viewer.post('/api/auth/login').set(H).send({ username: 'izleyici', password: 'Guclu-Parola-34' });
    const org = (await db.query('SELECT id FROM organizations LIMIT 1')).rows[0].id;
    const sid = (await db.query(`INSERT INTO sources(org_id,name,domain) VALUES ($1,'Hal Market','hal.test') RETURNING id`, [org])).rows[0].id;
    const ins = (key: string, title: string, offer: string, link: string, first: string, gone: string | null) => db.query(
      `INSERT INTO campaigns(org_id,source_id,key,title,offer_text,link_url,page_url,first_seen_at,last_seen_at,gone_at) VALUES ($1,$2,$3,$4,$5,$6,'https://hal.test/',$7,$7,$8)`, [org, sid, key, title, offer, link, first, gone]);
    await ins('a', 'YILBAŞI sofrası %20 indirim', '%20 indirim', 'https://hal.test/yilbasi', '2026-12-05T09:00:00Z', null);
    await ins('b', 'Kıyma çeşitlerinde %15 indirim', '%15 indirim', 'https://hal.test/kiyma', '2026-12-05T09:00:00Z', null);
    await ins('c', 'Kurban Bayramı kuzu %10 indirim', '%10 indirim', 'https://hal.test/kurban', '2026-05-10T09:00:00Z', '2026-06-01T09:00:00Z');
  });
  afterAll(async () => { await app?.close(); await closePool(); });

  it('özel günlere göre gruplanır; biten kampanya da görünür; özel günle ilgisizler dışarıda kalır', async () => {
    const r = (await admin.get('/api/campaigns/special-days')).body;
    expect(r.days.map((d: any) => d.key)).toEqual(['yilbasi', 'kurban_bayrami']);
    expect(r.days[0].label).toBe('Yılbaşı'); expect(r.days[0].campaigns).toHaveLength(1); expect(r.days[0].campaigns[0].sourceName).toBe('Hal Market'); expect(r.days[0].campaigns[0].linkUrl).toBe('https://hal.test/yilbasi');
    expect(r.days[1].campaigns[0].goneAt).not.toBeNull();
  });
  it('ana kampanya listesinde etiket rozeti için specialDays gelir', async () => {
    const l = (await admin.get('/api/campaigns')).body;
    expect(l.active.find((c: any) => c.title.startsWith('YILBAŞI')).specialDays).toEqual([{ key: 'yilbasi', label: 'Yılbaşı' }]);
    expect(l.active.find((c: any) => c.title.startsWith('Kıyma')).specialDays).toEqual([]);
  });
  it('mevsim analizi için özel güne ait kampanyalar gelir; yanlış özel gün 404; izleyiciye kapalı', async () => {
    const r = (await admin.get('/api/campaigns/by-event?event=yilbasi-2026')).body;
    expect(r.label).toBe('Yılbaşı'); expect(r.campaigns).toHaveLength(1);
    expect((await admin.get('/api/campaigns/by-event?event=kurban_bayrami-2025')).body.campaigns).toHaveLength(0);
    expect((await admin.get('/api/campaigns/by-event?event=kurban_bayrami-2026')).body.campaigns).toHaveLength(1);
    expect((await admin.get('/api/campaigns/by-event?event=yok-2026')).status).toBe(404);
    expect((await viewer.get('/api/campaigns/special-days')).status).toBe(403);
    expect((await viewer.get('/api/campaigns/by-event?event=yilbasi-2026')).status).toBe(403);
  });
});
