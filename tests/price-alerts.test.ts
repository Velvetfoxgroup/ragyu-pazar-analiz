import 'reflect-metadata';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import request from 'supertest';
import { getPool, closePool, migrate, runCheck, evaluateRule } from '@ragyu/core';
import { createApp } from '../apps/api/src/bootstrap';

const H = { 'X-Requested-With': 'ragyu' };
const ctx = { sourceName: 'Hal Market', productName: 'Dana Kıyma', variantLabel: '400 g', per: 'kg' as const, ownUnit: '750', variantId: 'v1' };

describe('Alarm kuralı mantığı (saf)', () => {
  const below = { id: 'r', type: 'below_own' as const, thresholdPct: '0', direction: 'any' as const };
  it('rakip bizim fiyatımızın altına inince bir kez uyarır', () => {
    expect(evaluateRule(below, { oldUnit: '800', newUnit: '700', changePct: '-12.5' }, ctx)?.message).toContain('daha ucuz');
    expect(evaluateRule(below, { oldUnit: '700', newUnit: '650', changePct: '-7' }, ctx)).toBeNull(); // zaten altındaydı
    expect(evaluateRule(below, { oldUnit: '700', newUnit: '800', changePct: '14' }, ctx)).toBeNull();
    expect(evaluateRule({ ...below, thresholdPct: '10' }, { oldUnit: '800', newUnit: '700', changePct: '-12' }, ctx)).toBeNull(); // %10 pay: 675'in altı gerekir
    expect(evaluateRule(below, { oldUnit: '800', newUnit: '700', changePct: '-12' }, { ...ctx, ownUnit: null })).toBeNull();
  });
  it('yüzde değişim: eşik ve yön', () => {
    const r = { id: 'r', type: 'change_pct' as const, thresholdPct: '10', direction: 'down' as const };
    expect(evaluateRule(r, { oldUnit: '800', newUnit: '700', changePct: '-12.5' }, ctx)?.message).toContain('düştü');
    expect(evaluateRule(r, { oldUnit: '800', newUnit: '760', changePct: '-5' }, ctx)).toBeNull();
    expect(evaluateRule(r, { oldUnit: '800', newUnit: '900', changePct: '12.5' }, ctx)).toBeNull();
    expect(evaluateRule({ ...r, direction: 'any' }, { oldUnit: '800', newUnit: '900', changePct: '12.5' }, ctx)?.message).toContain('arttı');
  });
});

describe('Fiyat alarmları (uçtan uca)', () => {
  let app: any; let srv: http.Server; let admin: any; let trackedId: string; let variantId: string; let cpId: string;
  const html = (price: string) => `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'Dana Kıyma 400 g', offers: { price, priceCurrency: 'TRY', availability: 'https://schema.org/InStock' } })}</script><h1>Dana Kıyma 400 g</h1>`;
  const body = { v: html('320.00') };
  beforeAll(async () => {
    const db = getPool(); await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await migrate(db);
    srv = http.createServer((_, res) => { res.setHeader('content-type', 'text/html'); res.end(body.v); });
    await new Promise<void>((r) => srv.listen(0, r)); const base = `http://localhost:${(srv.address() as any).port}`;
    process.env.SCRAPER_ALLOW_HOSTS = `localhost,localhost:${(srv.address() as any).port}`;
    app = await createApp(); await app.init();
    await request(app.getHttpServer()).post('/api/setup/admin').set(H).send({ token: process.env.SETUP_TOKEN, username: 'yonetici', displayName: 'Yönetici', password: 'Guclu-Parola-12' });
    admin = request.agent(app.getHttpServer()); await admin.post('/api/auth/login').set(H).send({ username: 'yonetici', password: 'Guclu-Parola-12' });
    const p = await admin.post('/api/products').set(H).send({ code: 'RGY-1', name: 'Dana Kıyma', variants: [{ sku: 'RGY-1-400', packQty: 400, packUnit: 'g', price: 300 }] }); // bizim: 750 TL/kg
    variantId = (await admin.get(`/api/products/${p.body.id}`)).body.variants[0].variant.id;
    const u = await admin.post(`/api/variants/${variantId}/urls`).set(H).send({ url: `${base}/dana`, title: 'Dana Kıyma 400 g' }); trackedId = u.body.trackedUrlId;
    cpId = (await db.query('SELECT competitor_product_id id FROM tracked_urls WHERE id=$1', [trackedId])).rows[0].id;
    await db.query(`UPDATE product_links SET status='approved' WHERE competitor_product_id=$1`, [cpId]);
  });
  afterAll(async () => { await app?.close(); srv?.closeAllConnections?.(); srv?.close(); await closePool(); });
  const scan = async (price: string, minAgo: number) => { body.v = html(price); await runCheck(getPool(), trackedId, { trigger: 'manual', skipRateWait: true, now: () => new Date(Date.now() - minAgo * 60000) }); };

  it('kural yokken alarm üretilmez; kural eklenince alt geçiş ve %değişim alarmı oluşur, okundu işaretlenir', async () => {
    await scan('360.00', 100); await scan('340.00', 90);
    expect((await admin.get('/api/price-alerts')).body.rows).toHaveLength(0);
    expect((await admin.post('/api/price-alert-rules').set(H).send({ type: 'below_own', thresholdPct: 0 })).status).toBe(201);
    expect((await admin.post('/api/price-alert-rules').set(H).send({ type: 'change_pct', thresholdPct: 15, direction: 'any' })).status).toBe(201);
    expect((await admin.post('/api/price-alert-rules').set(H).send({ type: 'change_pct', thresholdPct: 0 })).status).toBe(400);
    await scan('300.00', 80);   // 850→750 TL/kg: sınırda (eşit, altı değil) → alt alarmı yok; %11.8 düşüş → eşik altı
    expect((await admin.get('/api/price-alerts')).body.rows).toHaveLength(0);
    await scan('250.00', 70);   // 625 TL/kg < 750 → alt alarmı; %16.7 düşüş → değişim alarmı
    const rows = (await admin.get('/api/price-alerts')).body.rows; expect(rows.map((r: any) => r.alert_type).sort()).toEqual(['below_own', 'change_pct']);
    expect(rows.find((r: any) => r.alert_type === 'below_own').message).toContain('daha ucuz');
    await scan('240.00', 60);   // zaten altında: yeni alt alarmı yok
    expect((await admin.get('/api/price-alerts')).body.rows).toHaveLength(2);
    expect((await admin.get('/api/price-alerts/summary')).body.open).toBe(2);
    expect((await admin.post('/api/price-alerts/read').set(H).send({ ids: [rows[0].id] })).body.updated).toBe(1);
    expect((await admin.get('/api/price-alerts/summary')).body.open).toBe(1);
    expect((await admin.post('/api/price-alerts/read').set(H).send({ all: true })).body.updated).toBe(1);
    expect((await admin.get('/api/price-alerts?status=open')).body.rows).toHaveLength(0);
  });
  it('kural ekranının kullandığı /sources yanıtı { sources: [...] } biçiminde (arayüz bu biçime dayanır)', async () => {
    const r = await admin.get('/api/sources'); expect(r.status).toBe(200); expect(Array.isArray(r.body.sources)).toBe(true); expect(Array.isArray(r.body)).toBe(false);
  });
  it('kural düzenleme/silme; yetkisiz erişim reddedilir', async () => {
    const rules = (await admin.get('/api/price-alert-rules')).body; expect(rules).toHaveLength(2);
    expect((await admin.put(`/api/price-alert-rules/${rules[0].id}`).set(H).send({ type: 'below_own', thresholdPct: 0, active: false })).status).toBe(200);
    expect((await admin.delete(`/api/price-alert-rules/${rules[1].id}`).set(H)).status).toBe(200);
    expect((await admin.get('/api/price-alert-rules')).body).toHaveLength(1);
    expect((await request(app.getHttpServer()).get('/api/price-alerts')).status).toBe(401);
  });
});
