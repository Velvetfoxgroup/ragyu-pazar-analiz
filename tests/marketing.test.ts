import 'reflect-metadata';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import request from 'supertest';
import { getPool, closePool, migrate, runCheck, weekdayTR, buildCalendar, seasonPatterns, eventsForYear, can } from '@ragyu/core';
import { createApp } from '../apps/api/src/bootstrap';

const H = { 'X-Requested-With': 'ragyu' };
const mv = (at: string, src = 'A', depth = 10, id = at + src): any => ({ id, at, sourceId: src, sourceName: src, competitorProductId: 'cp' + id, trackedUrlId: 't', title: 'x', kind: 'indirim', depthPct: depth, oldPrice: null, newPrice: null, newUnitPrice: null });

describe('İndirim takvimi (saf)', () => {
  it('hafta günü Türkiye saatine göre hesaplanır', () => {
    expect(weekdayTR('2026-12-06T22:00:00Z')).toBe(0);   // Pazartesi 01:00 (TR)
    expect(weekdayTR('2026-12-06T20:00:00Z')).toBe(6);   // Pazar 23:00 (TR)
  });
  it('rakip bazında özet, hafta sonu payı, en yoğun gün', () => {
    const c = buildCalendar([mv('2026-12-05T10:00:00Z', 'A', 10), mv('2026-12-06T10:00:00Z', 'A', 20), mv('2026-12-02T10:00:00Z', 'B', 5), mv('2026-12-12T10:00:00Z', 'A', 10)]);
    expect(c.total).toBe(4); expect(c.weekendSharePct).toBe(75); expect(c.sources[0].name).toBe('A'); expect(c.sources[0].moves).toBe(3); expect(c.sources[0].avgDepthPct).toBe(13.3);
    expect(c.sources[0].products).toBe(3); expect(c.daily).toHaveLength(4); expect(buildCalendar([]).weekendSharePct).toBeNull();
  });
  it('bayram penceresindeki günlük hamle, normal günlerle kıyaslanır; veri başlamadan önceki günler sayılmaz', () => {
    const ev = eventsForYear(2026).filter((e) => e.key === 'efsane_cuma');   // pencere 20–30 Kasım 2026
    const moves = [...Array(6)].map((_, i) => mv(`2026-11-2${i}T10:00:00Z`, 'A', 10, 'e' + i)).concat([mv('2026-11-05T10:00:00Z', 'A', 10, 'n1'), mv('2026-11-12T10:00:00Z', 'A', 10, 'n2')]);
    const r = seasonPatterns(moves, ev, '2026-11-01', '2026-11-30');
    expect(r.dataDays).toBe(30); const p = r.patterns[0]; expect(p.days).toBe(11); expect(p.moves).toBe(6); expect(p.perDay).toBe(0.5); expect(r.normalPerDay).toBe(0.1); expect(p.ratio).toBe(5.2);
    expect(seasonPatterns(moves, ev, '2026-11-25', '2026-11-30').patterns[0].days).toBe(6);   // veri 25 Kasım'da başlamış
    expect(seasonPatterns(moves, ev, '2026-12-05', '2026-12-06').patterns).toHaveLength(0);
  });
  it('pazarlama yetkisi şimdilik yalnız yöneticide', () => {
    expect(can('admin', 'marketing:read')).toBe(true); expect(can('editor', 'marketing:read')).toBe(false); expect(can('viewer', 'marketing:read')).toBe(false);
  });
});

describe('Kampanya fırsatı ve takvim API', () => {
  let app: any; let srv: http.Server; let base: string; let admin: any; let editor: any; let variantId: string; let trackedId: string;
  const html = (price: string, list?: string) => `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'Dana Kıyma 400 g', offers: { price, priceCurrency: 'TRY', availability: 'https://schema.org/InStock', ...(list ? { priceSpecification: [{ priceType: 'https://schema.org/ListPrice', price: list }] } : {}) } })}</script><h1>Dana Kıyma 400 g</h1>`;
  const body = { v: html('320.00') };
  beforeAll(async () => {
    const db = getPool(); await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await migrate(db);
    srv = http.createServer((_, res) => { res.setHeader('content-type', 'text/html'); res.end(body.v); });
    await new Promise<void>((r) => srv.listen(0, r)); base = `http://localhost:${(srv.address() as any).port}`;
    process.env.SCRAPER_ALLOW_HOSTS = `localhost,localhost:${(srv.address() as any).port}`;
    app = await createApp(); await app.init();
    await request(app.getHttpServer()).post('/api/setup/admin').set(H).send({ token: process.env.SETUP_TOKEN, username: 'yonetici', displayName: 'Yönetici', password: 'Guclu-Parola-12' });
    admin = request.agent(app.getHttpServer()); await admin.post('/api/auth/login').set(H).send({ username: 'yonetici', password: 'Guclu-Parola-12' });
    await admin.post('/api/users').set(H).send({ username: 'editor', displayName: 'Editör', role: 'editor', password: 'Guclu-Parola-34' });
    await db.query(`UPDATE users SET must_change_password=false WHERE username='editor'`);
    editor = request.agent(app.getHttpServer()); await editor.post('/api/auth/login').set(H).send({ username: 'editor', password: 'Guclu-Parola-34' });
    const p = await admin.post('/api/products').set(H).send({ code: 'RGY-1', name: 'Dana Kıyma', variants: [{ sku: 'RGY-1-400', packQty: 400, packUnit: 'g', price: 300 }] });
    variantId = (await admin.get(`/api/products/${p.body.id}`)).body.variants[0].variant.id;
    trackedId = (await admin.post(`/api/variants/${variantId}/urls`).set(H).send({ url: `${base}/dana`, title: 'Dana Kıyma 400 g' })).body.trackedUrlId;
    const scan = async (h: string, minAgo: number) => { body.v = h; await runCheck(db, trackedId, { trigger: 'manual', skipRateWait: true, now: () => new Date(Date.now() - minAgo * 60000) }); };
    await scan(html('320.00'), 100); await scan(html('280.00', '320.00'), 20);   // rakip %12,5 indirim yaptı: 700 TL/kg; bizim fiyat 750 TL/kg
  });
  afterAll(async () => { await app?.close(); srv?.closeAllConnections?.(); srv?.close(); await closePool(); });

  it('editör pazarlama API’lerine giremez', async () => {
    expect((await editor.get('/api/marketing/calendar')).status).toBe(403); expect((await editor.get('/api/marketing/opportunities')).status).toBe(403);
  });
  it('takvim: tek hamle (indirim ve fiyat düşüşü çift sayılmaz), güvenilirlik düşük', async () => {
    const r = (await admin.get('/api/marketing/calendar?days=30')).body;
    expect(r.total).toBe(1); expect(r.recent[0].kind).toBe('indirim'); expect(r.recent[0].depthPct).toBe(12.5); expect(r.sources).toHaveLength(1); expect(r.reliable).toBe('low');
    expect(r.weekdays.reduce((a: number, b: number) => a + b, 0)).toBe(1);
  });
  it('fırsat: rakip indirimde bizden ucuz; maliyet yokken eşitleme önerilir', async () => {
    const r = (await admin.get('/api/marketing/opportunities?days=7')).body;
    expect(r.summary.behind).toBe(1); const x = r.rows[0];
    expect(x.status).toBe('behind'); expect(x.rivalUnit).toBe('700'); expect(x.ownUnit).toBe('750'); expect(x.gapPct).toBe('7.1'); expect(x.counterPrice).toBe('280'); expect(x.limited).toBe(false); expect(x.counterDiscountPct).toBe('6.7');
  });
  it('fırsat: marj alt sınırı eşitlemeyi sınırlar; çok yüksek sınır karşı fiyat bırakmaz', async () => {
    await admin.put(`/api/variants/${variantId}/pricing`).set(H).send({ cost: 250, minMarginPct: 15, offsetPct: 0 });
    let x = (await admin.get('/api/marketing/opportunities')).body.rows[0]; expect(x.limited).toBe(true); expect(x.counterPrice).toBe('294.12'); expect(x.marginAtCounter).toBe('15');
    await admin.put(`/api/variants/${variantId}/pricing`).set(H).send({ cost: 250, minMarginPct: 25, offsetPct: 0 });
    x = (await admin.get('/api/marketing/opportunities')).body.rows[0]; expect(x.counterPrice).toBeNull(); expect(x.limited).toBe(true);
  });
  it('haftalık pazarlama özeti: yönetici görür, içerik fırsat ve fiyat değişimini taşır; editör 403; Genel özet bölümü yalnız yöneticide', async () => {
    const r = await admin.get('/api/reports/marketing'); expect(r.status).toBe(200);
    expect(r.body.kpis.behind).toBe(1); expect(r.body.kpis.discountMoves).toBe(1); expect(r.body.movers.falls[0].changePct).toBeCloseTo(-12.5, 1); expect(r.body.opportunities.behind[0].productName).toBe('Dana Kıyma');
    expect(r.body.insights.join(' ')).toContain('Dana Kıyma'); expect(r.body.meta.formula).toContain('Kampanyalar');
    expect((await editor.get('/api/reports/marketing')).status).toBe(403); expect((await editor.get('/api/reports/marketing?format=pdf')).status).toBe(403);
    expect((await admin.get('/api/reports/marketing?format=xlsx')).status).toBe(400);
    const ov = (await admin.get('/api/reports/overview')).body; expect(ov.marketing.kpis.behind).toBe(1);
    const ov2 = (await editor.get('/api/reports/overview')).body; expect(ov2.rows).toBeDefined(); expect(ov2.marketing).toBeUndefined();
  });
  it('rakip indirimi bitince fırsat listesinden kalkar; Ragyu zaten ucuzsa "öne çıkar" notu', async () => {
    const db = getPool(); body.v = html('320.00');
    await runCheck(db, trackedId, { trigger: 'manual', skipRateWait: true, now: () => new Date(Date.now() - 5 * 60000) });
    expect((await admin.get('/api/marketing/opportunities')).body.rows).toHaveLength(0);
  });
});

describe('En çok indirim uygulanan ürünler (saf)', () => {
  it('ürün, sektör, kategori ve rakip bazında toplar; eşleşen ürünler Ragyu ürünü altında birleşir', async () => {
    const { buildTopDiscounts } = await import('@ragyu/core');
    const m = (cp: string, src: string, depth: number, at = '2026-12-01T10:00:00Z'): any => ({ id: cp + src + depth + at, at, sourceId: src, sourceName: src, competitorProductId: cp, trackedUrlId: 't', title: 't' + cp, kind: 'indirim', depthPct: depth, oldPrice: null, newPrice: null, newUnitPrice: '100' });
    const info = new Map([['a1', { ownName: 'Dana Kıyma', category: 'Kıyma', key: 'p:1' }], ['b1', { ownName: 'Dana Kıyma', category: 'Kıyma', key: 'p:1' }]]);
    const r = buildTopDiscounts([m('a1', 'A', 10), m('a1', 'A', 20), m('b1', 'B', 15), m('c9', 'B', 30)], info);
    expect(r.total).toBe(4); expect(r.products[0].moves).toBe(2); expect(r.products[0].avgDepthPct).toBe(15);
    expect(r.sector[0]).toMatchObject({ name: 'Dana Kıyma', moves: 3, rivals: ['A', 'B'], matched: true, maxDepthPct: 20 });
    expect(r.sector).toHaveLength(2); expect(r.categories).toEqual([{ category: 'Kıyma', products: 2, moves: 3, avgDepthPct: 15 }]);
    expect(r.sources.map((s) => s.moves)).toEqual([2, 2]);
    expect(buildTopDiscounts([], new Map()).total).toBe(0);
  });
});
