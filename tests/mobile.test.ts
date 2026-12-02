import 'reflect-metadata';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import request from 'supertest';
import { getPool, closePool, migrate, runCheck } from '@ragyu/core';
import { createApp } from '../apps/api/src/bootstrap';

const H = { 'X-Requested-With': 'ragyu' };
describe('Mobil özet ekranı (uçtan uca)', () => {
  let app: any; let srv: http.Server; let admin: any; let trackedId: string; let variantId: string;
  const html = (price: string, stock = true) => `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'Dana Kıyma 400 g', offers: { price, priceCurrency: 'TRY', availability: `https://schema.org/${stock ? 'InStock' : 'OutOfStock'}` } })}</script><h1>Dana Kıyma 400 g</h1>`;
  const body = { v: html('320.00') };
  beforeAll(async () => {
    const db = getPool(); await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await migrate(db);
    srv = http.createServer((_, res) => { res.setHeader('content-type', 'text/html'); res.end(body.v); });
    await new Promise<void>((r) => srv.listen(0, r)); const base = `http://localhost:${(srv.address() as any).port}`;
    process.env.SCRAPER_ALLOW_HOSTS = `localhost,localhost:${(srv.address() as any).port}`;
    app = await createApp(); await app.init();
    await request(app.getHttpServer()).post('/api/setup/admin').set(H).send({ token: process.env.SETUP_TOKEN, username: 'yonetici', displayName: 'Yönetici', password: 'Guclu-Parola-12' });
    admin = request.agent(app.getHttpServer()); await admin.post('/api/auth/login').set(H).send({ username: 'yonetici', password: 'Guclu-Parola-12' });
    const p = await admin.post('/api/products').set(H).send({ code: 'RGY-1', name: 'Dana Kıyma', variants: [{ sku: 'RGY-1-400', packQty: 400, packUnit: 'g', price: 300 }] });
    variantId = (await admin.get(`/api/products/${p.body.id}`)).body.variants[0].variant.id;
    const u = await admin.post(`/api/variants/${variantId}/urls`).set(H).send({ url: `${base}/dana`, title: 'Dana Kıyma 400 g' }); trackedId = u.body.trackedUrlId;
    const cpId = (await db.query('SELECT competitor_product_id id FROM tracked_urls WHERE id=$1', [trackedId])).rows[0].id;
    await db.query(`UPDATE product_links SET status='approved' WHERE competitor_product_id=$1`, [cpId]);
  });
  afterAll(async () => { await app?.close(); srv?.closeAllConnections?.(); srv?.close(); await closePool(); });
  const scan = async (price: string, minAgo: number, stock = true) => { body.v = html(price, stock); await runCheck(getPool(), trackedId, { trigger: 'manual', skipRateWait: true, now: () => new Date(Date.now() - minAgo * 60000) }); };

  it('giriş gerekir', async () => { expect((await request(app.getHttpServer()).get('/api/mobile/summary')).status).toBe(401); });

  it('özet: en büyük değişim, yeni stoksuz kalan ve alarm', async () => {
    await admin.post('/api/price-alert-rules').set(H).send({ type: 'below_own', thresholdPct: 0 });
    await scan('360.00', 100); await scan('250.00', 90); await scan('250.00', 80, false);
    const d = (await admin.get('/api/mobile/summary')).body;
    expect(d.changes.total).toBe(1);
    expect(d.changes.items[0]).toMatchObject({ title: 'Dana Kıyma', direction: 'down' });
    expect(d.stockouts.total).toBe(1); expect(d.stockouts.items[0].title).toBe('Dana Kıyma');
    expect(d.alerts.unread).toBe(1);
  });

  it('stoğa geri dönen artık “stoksuz” sayılmaz', async () => {
    await scan('250.00', 70, true);
    expect((await admin.get('/api/mobile/summary')).body.stockouts.total).toBe(0);
  });

  it('seçim yokken eşleşmesi olan ürünler; seçim kullanıcıya özel kaydedilir ve silinebilir', async () => {
    let c = (await admin.get('/api/mobile/compare')).body; expect(c.custom).toBe(false); expect(c.rows).toHaveLength(1);
    expect(c.rows[0]).toMatchObject({ name: 'Dana Kıyma', per: 'kg', ownUnitPrice: '750' }); expect(c.rows[0].offers[0].unitPrice).toBe('625');
    expect((await admin.get('/api/mobile/search?q=dana')).body.items).toHaveLength(1);
    expect((await admin.put('/api/mobile/selection').set(H).send({ variantIds: [variantId] })).body.saved).toBe(1);
    c = (await admin.get('/api/mobile/compare')).body; expect(c.custom).toBe(true);
    expect((await admin.get('/api/mobile/selection')).body.items[0].variantId).toBe(variantId);
    expect((await admin.put('/api/mobile/selection').set(H).send({ variantIds: ['00000000-0000-4000-8000-000000000000'] })).status).toBe(400);
    expect((await admin.put('/api/mobile/selection').set(H).send({ variantIds: [] })).body.saved).toBe(0);
    expect((await admin.get('/api/mobile/compare')).body.custom).toBe(false);
  });

  it('salt-okunur kullanıcı da görür; maliyet alanı yoktur; seçimi başkasına görünmez', async () => {
    await admin.post('/api/users').set(H).send({ username: 'izleyici', displayName: 'İzleyici', role: 'viewer', password: 'Guclu-Parola-34' });
    await getPool().query(`UPDATE users SET must_change_password=false WHERE username='izleyici'`);
    const v = request.agent(app.getHttpServer()); expect((await v.post('/api/auth/login').set(H).send({ username: 'izleyici', password: 'Guclu-Parola-34' })).status).toBeLessThan(300);
    const s = await v.get('/api/mobile/summary'); const c = await v.get('/api/mobile/compare');
    expect(s.status).toBe(200); expect(c.status).toBe(200);
    expect(JSON.stringify([s.body, c.body])).not.toMatch(/cost|maliyet|margin|marj/i);
    await admin.put('/api/mobile/selection').set(H).send({ variantIds: [variantId] });
    expect((await v.get('/api/mobile/compare')).body.custom).toBe(false);
    await admin.put('/api/mobile/selection').set(H).send({ variantIds: [] });
  });
});
