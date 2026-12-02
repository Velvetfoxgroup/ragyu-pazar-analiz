import 'reflect-metadata';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import request from 'supertest';
import { getPool, closePool, migrate, runCheck, frequencyLabel } from '@ragyu/core';
import { createApp } from '../apps/api/src/bootstrap';

const H = { 'X-Requested-With': 'ragyu' };

describe('Rakip performansı', () => {
  it('sıklık etiketi sade eşiklerle belirlenir', () => {
    expect(frequencyLabel(null)).toBe('nodata'); expect(frequencyLabel(0)).toBe('none'); expect(frequencyLabel(0.1)).toBe('low'); expect(frequencyLabel(0.5)).toBe('medium'); expect(frequencyLabel(2)).toBe('high');
  });

  let app: any; let srv: http.Server; let base: string; let admin: any; let trackedId: string;
  const html = (price: string, stock = true) => `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'Dana Kıyma 400 g', offers: { price, priceCurrency: 'TRY', availability: `https://schema.org/${stock ? 'InStock' : 'OutOfStock'}` } })}</script><h1>Dana Kıyma 400 g</h1>`;
  const body: { v: string } = { v: html('320.00') };
  beforeAll(async () => {
    const db = getPool(); await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await migrate(db);
    srv = http.createServer((_, res) => { res.setHeader('content-type', 'text/html'); res.end(body.v); });
    await new Promise<void>((r) => srv.listen(0, r)); base = `http://localhost:${(srv.address() as any).port}`;
    process.env.SCRAPER_ALLOW_HOSTS = `localhost,localhost:${(srv.address() as any).port}`;
    app = await createApp(); await app.init();
    await request(app.getHttpServer()).post('/api/setup/admin').set(H).send({ token: process.env.SETUP_TOKEN, username: 'yonetici', displayName: 'Yönetici', password: 'Guclu-Parola-12' });
    admin = request.agent(app.getHttpServer()); await admin.post('/api/auth/login').set(H).send({ username: 'yonetici', password: 'Guclu-Parola-12' });
    const p = await admin.post('/api/products').set(H).send({ code: 'RGY-1', name: 'Dana Kıyma', variants: [{ sku: 'RGY-1-400', packQty: 400, packUnit: 'g', price: 300 }] });
    const variantId = (await admin.get(`/api/products/${p.body.id}`)).body.variants[0].variant.id;
    trackedId = (await admin.post(`/api/variants/${variantId}/urls`).set(H).send({ url: `${base}/dana`, title: 'Dana Kıyma 400 g' })).body.trackedUrlId;
  });
  afterAll(async () => { await app?.close(); srv?.closeAllConnections?.(); srv?.close(); await closePool(); });
  const scan = async (h: string, daysAgo: number) => { body.v = h; await runCheck(getPool(), trackedId, { trigger: 'manual', skipRateWait: true, now: () => new Date(Date.now() - daysAgo * 86400000) }); };

  it('fiyat değişimi ve stoksuz kalma ürün listesiyle birlikte hesaplanır', async () => {
    await scan(html('320.00'), 20); await scan(html('300.00'), 15); await scan(html('300.00', false), 10); await scan(html('300.00'), 5); await scan(html('330.00', false), 1);
    const r = await admin.get('/api/competitor-performance?days=30'); expect(r.status).toBe(200);
    expect(r.body.sources).toHaveLength(1); const s = r.body.sources[0];
    expect(s.products).toBe(1); expect(s.changes).toBe(2); expect(s.ups).toBe(1); expect(s.downs).toBe(1); expect(s.lowData).toBe(false);
    expect(s.stockouts).toBe(2); expect(s.currentlyOut).toBe(1); expect(Number(s.outRatePct)).toBeCloseTo(40, 0);
    expect(s.stockProducts[0].title).toContain('Dana'); expect(s.stockProducts[0].stockouts).toBe(2); expect(s.stockProducts[0].currentlyOut).toBe(true);
    const short = await admin.get('/api/competitor-performance?days=7'); expect(short.body.sources[0].changes).toBe(1);
    expect((await request(app.getHttpServer()).get('/api/competitor-performance')).status).toBe(401);
  });
});
