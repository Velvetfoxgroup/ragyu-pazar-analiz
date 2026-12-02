import 'reflect-metadata';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import request from 'supertest';
import { getPool, closePool, migrate, runCheck, deriveEvents, buildPeriods, discountPct } from '@ragyu/core';
import { createApp } from '../apps/api/src/bootstrap';

const H = { 'X-Requested-With': 'ragyu' };
const lite = (o: Partial<any> = {}) => ({ salePrice: '100', unitPrice: '250', listPrice: null, inStock: true as boolean | null, discountPct: null, campaign: null, observedAt: new Date(), ...o });

describe('Fiyat/stok/indirim olay mantığı (saf fonksiyonlar)', () => {
  it('indirim oranı: liste > satış ise yüzde, değilse null', () => {
    expect(discountPct('200', '150')).toBe('25');
    expect(discountPct('150', '150')).toBeNull(); expect(discountPct(null, '150')).toBeNull(); expect(discountPct('100', '150')).toBeNull();
  });
  it('ilk gözlem: yalnız mevcut durum (stok yok / indirim var) başlangıç olarak işaretlenir', () => {
    expect(deriveEvents(null, lite()).length).toBe(0);
    const e = deriveEvents(null, lite({ inStock: false, listPrice: '200', salePrice: '150', discountPct: '25' }));
    expect(e.map((x) => x.type).sort()).toEqual(['discount_start', 'stock_out']); expect(e.every((x) => x.isInitial)).toBe(true);
  });
  it('geçişler: fiyat değişimi, stok çıkışı/girişi, indirim başlangıç/değişim/bitiş', () => {
    const t = (p: any, c: any) => deriveEvents(lite(p), lite(c)).map((x) => x.type);
    expect(t({}, { salePrice: '110' })).toEqual(['price_change']);
    expect(deriveEvents(lite(), lite({ salePrice: '110' }))[0].changePct).toBe('10');
    expect(t({}, { inStock: false })).toEqual(['stock_out']); expect(t({ inStock: false }, { inStock: true })).toEqual(['stock_in']);
    expect(t({ inStock: null }, { inStock: false })).toEqual([]); // bilinmeyen → belirsiz, geçiş sayılmaz
    expect(t({}, { discountPct: '10', listPrice: '110' })).toEqual(['discount_start']);
    expect(t({ discountPct: '10' }, { discountPct: '20' })).toEqual(['discount_change']);
    expect(t({ discountPct: '10' }, { discountPct: '10.04' })).toEqual([]);
    expect(t({ discountPct: '10' }, { discountPct: null })).toEqual(['discount_end']);
  });
  it('dönemler: kampanya ve stoksuz dönemler olaylardan türetilir; bitişi olmayan sürüyor sayılır', () => {
    const ev = (type: any, at: string, extra: any = {}) => ({ trackedUrlId: 'u1', type, occurredAt: at, ...extra });
    const p = buildPeriods([ev('discount_start', '2026-01-01T00:00:00Z', { discountPct: '10' }), ev('discount_change', '2026-01-03T00:00:00Z', { discountPct: '25' }), ev('discount_end', '2026-01-05T00:00:00Z'),
      ev('discount_start', '2026-02-01T00:00:00Z', { discountPct: '15' }), ev('stock_out', '2026-01-02T00:00:00Z'), ev('stock_in', '2026-01-04T00:00:00Z'), ev('stock_out', '2026-02-02T00:00:00Z')]);
    expect(p.campaigns).toHaveLength(2); expect(p.campaigns[1].maxDiscountPct).toBe('25'); expect(p.campaigns[1].end).toBe('2026-01-05T00:00:00.000Z'.replace('.000', '')); expect(p.campaigns[0].ongoing).toBe(true);
    expect(p.stockouts).toHaveLength(2); expect(p.stockouts[0].ongoing).toBe(true); expect(p.stockouts[1].end).toBe('2026-01-04T00:00:00Z');
  });
});

describe('Olayların taramadan kaydı ve zaman çizgisi API’si', () => {
  let app: any; let srv: http.Server; let base: string; let admin: any; let variantId: string; let trackedId: string;
  const html = (price: string, opts: { list?: string; stock?: boolean } = {}) => `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'Dana Kıyma 400 g', offers: { price, priceCurrency: 'TRY', availability: `https://schema.org/${opts.stock === false ? 'OutOfStock' : 'InStock'}`, ...(opts.list ? { priceSpecification: [{ priceType: 'https://schema.org/ListPrice', price: opts.list }] } : {}) } })}</script><h1>Dana Kıyma 400 g</h1>`;
  const body: { v: string } = { v: html('320.00') };

  beforeAll(async () => {
    const db = getPool(); await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await migrate(db);
    srv = http.createServer((_, res) => { res.setHeader('content-type', 'text/html'); res.end(body.v); });
    await new Promise<void>((r) => srv.listen(0, r)); base = `http://localhost:${(srv.address() as any).port}`;
    process.env.SCRAPER_ALLOW_HOSTS = `localhost,localhost:${(srv.address() as any).port}`;
    app = await createApp(); await app.init();
    expect((await request(app.getHttpServer()).post('/api/setup/admin').set(H).send({ token: process.env.SETUP_TOKEN, username: 'yonetici', displayName: 'Yönetici', password: 'Guclu-Parola-12' })).status).toBe(201);
    admin = request.agent(app.getHttpServer()); await admin.post('/api/auth/login').set(H).send({ username: 'yonetici', password: 'Guclu-Parola-12' });
    const p = await admin.post('/api/products').set(H).send({ code: 'RGY-1', name: 'Dana Kıyma', variants: [{ sku: 'RGY-1-400', packQty: 400, packUnit: 'g', price: 300 }] });
    variantId = (await admin.get(`/api/products/${p.body.id}`)).body.variants[0].variant.id;
    const u = await admin.post(`/api/variants/${variantId}/urls`).set(H).send({ url: `${base}/dana`, title: 'Dana Kıyma 400 g' }); trackedId = u.body.trackedUrlId;
  });
  afterAll(async () => { await app?.close(); srv?.closeAllConnections?.(); srv?.close(); await closePool(); });

  const scan = async (html: string, minutesAgo: number) => {
    body.v = html; const db = getPool();
    const r = await runCheck(db, trackedId, { trigger: 'manual', skipRateWait: true, now: () => new Date(Date.now() - minutesAgo * 60000) }); expect(r.status).toBe('ok'); return r;
  };

  it('fiyat düşüşü, indirim, stok bitişi ve dönüşü olay olarak kaydedilir; ilk gözlem olay üretmez', async () => {
    const db = getPool();
    await scan(html('320.00'), 100);                              // ilk gözlem
    await scan(html('280.00', { list: '320.00' }), 80);           // fiyat düştü + indirim başladı (%12,5)
    await scan(html('280.00', { list: '320.00', stock: false }), 60); // stok bitti
    await scan(html('280.00', { list: '320.00' }), 40);           // stok geldi
    await scan(html('320.00'), 20);                               // indirim bitti + fiyat yükseldi
    const types = (await db.query('SELECT event_type, is_initial FROM price_events ORDER BY occurred_at, event_type')).rows.map((r) => `${r.event_type}${r.is_initial ? '*' : ''}`);
    expect(types).toEqual(['discount_start', 'price_change', 'stock_out', 'stock_in', 'discount_end', 'price_change']);
    const obs = (await db.query(`SELECT discount_pct, list_price FROM price_observations WHERE list_price IS NOT NULL ORDER BY observed_at LIMIT 1`)).rows[0];
    expect(Number(obs.discount_pct)).toBeCloseTo(12.5, 3);
    const chg = (await db.query(`SELECT change_pct, old_price, new_price FROM price_events WHERE event_type='price_change' ORDER BY occurred_at LIMIT 1`)).rows[0];
    expect(Number(chg.change_pct)).toBeCloseTo(-12.5, 3);
    // aynı gözlem tekrar işlenirse çift satır oluşmaz
    const { recordEvents } = await import('@ragyu/core');
    const id = (await db.query(`SELECT id FROM price_observations ORDER BY observed_at DESC LIMIT 1`)).rows[0].id; await recordEvents(db, id);
    expect(Number((await db.query('SELECT count(*) n FROM price_events')).rows[0].n)).toBe(6);
  });

  it('zaman çizgisi API’si: rakip serisi, kampanya ve stoksuz dönemler, olay listesi', async () => {
    const r = await admin.get(`/api/variants/${variantId}/timeline?days=30`); expect(r.status).toBe(200);
    expect(r.body.series).toHaveLength(1); expect(r.body.series[0].points.length).toBe(5);
    expect(r.body.periods.campaigns).toHaveLength(1); expect(r.body.periods.campaigns[0].ongoing).toBe(false); expect(Number(r.body.periods.campaigns[0].maxDiscountPct)).toBeCloseTo(12.5, 3);
    expect(r.body.periods.stockouts).toHaveLength(1); expect(r.body.periods.stockouts[0].ongoing).toBe(false);
    expect(r.body.events.map((e: any) => e.type)).toContain('stock_out');
    expect((await admin.get('/api/variants/00000000-0000-0000-0000-000000000000/timeline')).status).toBe(404);
    const list = (await admin.get('/api/products')).body.rows[0]; expect(list.outOfStockCount).toBe(0); expect(list.discountCount).toBe(0);
  });

  it('geriye uyumlu geçmiş doldurma: migrasyon sorgusu mevcut gözlemlerden aynı olayları üretir', async () => {
    const db = getPool(); const before = (await db.query('SELECT event_type FROM price_events ORDER BY occurred_at, event_type')).rows.map((r) => r.event_type);
    await db.query('DELETE FROM price_events'); await db.query(`DELETE FROM schema_migrations WHERE name='010_price_events.sql'`);
    await migrate(db);
    const after = (await db.query('SELECT event_type FROM price_events ORDER BY occurred_at, event_type')).rows.map((r) => r.event_type);
    expect(after).toEqual(before);
  });
});
