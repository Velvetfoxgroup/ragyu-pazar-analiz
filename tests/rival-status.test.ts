import 'reflect-metadata';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import request from 'supertest';
import { getPool, closePool, migrate, runCheck, parseShipping, saveShipping, scanSourceCampaigns } from '@ragyu/core';
import { createApp } from '../apps/api/src/bootstrap';

const H = { 'X-Requested-With': 'ragyu' };

describe('Kargo koşulu okuma (saf)', () => {
  it('"X TL ve üzeri ücretsiz kargo" biçimleri', () => {
    expect(parseShipping('1.500 TL ve üzeri siparişlerde ücretsiz kargo').freeOver).toBe(1500);
    expect(parseShipping('Ücretsiz teslimat: 750 TL ve üzeri alışverişlerde').freeOver).toBe(750);
    expect(parseShipping('1000₺ üzeri ücretsiz kargo!').freeOver).toBe(1000);
    expect(parseShipping('Minimum sepet tutarı 300 TL').minBasket).toBe(300);
    expect(parseShipping('Minimum sipariş tutarı: 1.000,00 TL').minBasket).toBe(1000);
  });
  it('alakasız yazı ve uçuk tutarlar yok sayılır', () => {
    expect(parseShipping('Ücretsiz kargo fırsatı! Sepette %10 indirim 3 TL')).toEqual({ freeOver: null, minBasket: null, snippet: null });
    expect(parseShipping('2 TL üzeri ücretsiz kargo').freeOver).toBeNull();
  });
});

describe('Rakip durumu: kargo geçmişi, stok, yeni ürün', () => {
  let app: any; let srv: http.Server; let base: string; let admin: any; let editor: any; let variantId: string; let org: string; let srcId: string;
  const pages: Record<string, string> = {};
  const prod = (stock: boolean) => `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'Dana Kıyma 400 g', offers: { price: '320.00', priceCurrency: 'TRY', availability: `https://schema.org/${stock ? 'InStock' : 'OutOfStock'}` } })}</script><h1>Dana Kıyma 400 g</h1>`;
  beforeAll(async () => {
    const db = getPool(); await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await migrate(db);
    srv = http.createServer((q, res) => { res.setHeader('content-type', 'text/html'); res.end(pages[q.url ?? ''] ?? ''); });
    await new Promise<void>((r) => srv.listen(0, r)); const port = (srv.address() as any).port; base = `http://localhost:${port}`;
    process.env.SCRAPER_ALLOW_HOSTS = `localhost,127.0.0.1,localhost:${port},127.0.0.1:${port}`;
    app = await createApp(); await app.init();
    await request(app.getHttpServer()).post('/api/setup/admin').set(H).send({ token: process.env.SETUP_TOKEN, username: 'yonetici', displayName: 'Yönetici', password: 'Guclu-Parola-12' });
    admin = request.agent(app.getHttpServer()); await admin.post('/api/auth/login').set(H).send({ username: 'yonetici', password: 'Guclu-Parola-12' });
    await admin.post('/api/users').set(H).send({ username: 'editor', displayName: 'Editör', role: 'editor', password: 'Guclu-Parola-34' });
    await db.query(`UPDATE users SET must_change_password=false WHERE username='editor'`);
    editor = request.agent(app.getHttpServer()); await editor.post('/api/auth/login').set(H).send({ username: 'editor', password: 'Guclu-Parola-34' });
    org = (await db.query('SELECT id FROM organizations LIMIT 1')).rows[0].id;
    const p = await admin.post('/api/products').set(H).send({ code: 'RGY-1', name: 'Dana Kıyma', variants: [{ sku: 'RGY-1-400', packQty: 400, packUnit: 'g', price: 300 }] });
    variantId = (await admin.get(`/api/products/${p.body.id}`)).body.variants[0].variant.id;
  });
  afterAll(async () => { await app?.close(); srv?.closeAllConnections?.(); srv?.close(); await closePool(); });

  it('kargo koşulu ilk okumada kaydedilir, değişince geçmişe yazılır; bulunamazsa eski kayıt silinmez', async () => {
    const db = getPool(); srcId = (await db.query(`INSERT INTO sources(org_id,name,domain) VALUES ($1,'Kargo Market','kargo.test') RETURNING id`, [org])).rows[0].id;
    const fake: any = async (url: string) => ({ status: 200, body: pages[url] ?? '', finalUrl: url, contentType: 'text/html' });
    pages['https://kargo.test/'] = '<html><body><div>1.000 TL ve üzeri siparişlerde ücretsiz kargo</div></body></html>';
    await scanSourceCampaigns(db, srcId, { fetcher: fake, skipRateWait: true });
    let r = (await admin.get('/api/marketing/shipping')).body; expect(r.sources.find((s: any) => s.name === 'Kargo Market').freeOver).toBe(1000); expect(r.changes).toHaveLength(0);
    pages['https://kargo.test/'] = '<html><body><div>1.500 TL ve üzeri siparişlerde ücretsiz kargo</div></body></html>';
    await scanSourceCampaigns(db, srcId, { fetcher: fake, skipRateWait: true });
    r = (await admin.get('/api/marketing/shipping')).body; expect(r.changes).toHaveLength(1); expect(r.changes[0]).toMatchObject({ field: 'free_over', oldValue: 1000, newValue: 1500, sourceName: 'Kargo Market' });
    pages['https://kargo.test/'] = '<html><body><div>Hoş geldiniz</div></body></html>';
    await scanSourceCampaigns(db, srcId, { fetcher: fake, skipRateWait: true });
    r = (await admin.get('/api/marketing/shipping')).body; expect(r.sources.find((s: any) => s.name === 'Kargo Market').freeOver).toBe(1500); expect(r.changes).toHaveLength(1);
  });

  it('stok: tek rakip stoksuzsa "hiçbiri stokta değil"; ikinci rakip stoktaysa "bazıları"', async () => {
    const db = getPool();
    pages['/a'] = prod(false); pages['/b'] = prod(true);
    const t1 = (await admin.post(`/api/variants/${variantId}/urls`).set(H).send({ url: `${base}/a`, title: 'Dana Kıyma 400 g' })).body.trackedUrlId;
    await runCheck(db, t1, { trigger: 'manual', skipRateWait: true });
    let r = (await admin.get('/api/marketing/stock-outs')).body; expect(r.rows).toHaveLength(1); expect(r.rows[0].level).toBe('all'); expect(r.summary.allOut).toBe(1); expect(r.rows[0].out[0].since).not.toBeNull();
    const t2 = (await admin.post(`/api/variants/${variantId}/urls`).set(H).send({ url: `http://127.0.0.1:${new URL(base).port}/b`, title: 'Dana Kıyma 400 g' })).body.trackedUrlId;
    await runCheck(db, t2, { trigger: 'manual', skipRateWait: true });
    r = (await admin.get('/api/marketing/stock-outs')).body; expect(r.rows[0].level).toBe('some'); expect(r.rows[0].inStockCount).toBe(1); expect(r.rows[0].vsInStockPct).toBe('-6.3');
    expect((await editor.get('/api/marketing/stock-outs')).status).toBe(403);
  });

  it('yeni ürün bildirimi: elle girilen eşleşmemiş ürün bildirim açar, dosyayla içe aktarılan açmaz; okundu işaretlenir', async () => {
    const db = getPool();
    const ins = async (title: string, by: string) => (await db.query(`INSERT INTO competitor_products(org_id,source_id,title,discovered_by) VALUES ($1,$2,$3,$4) RETURNING id`, [org, srcId, title, by])).rows[0].id;
    await ins('Yeni Kuzu Pirzola 500 g', 'manual'); await ins('Toplu Ürün 1', 'import');
    let r = (await admin.get('/api/marketing/new-products')).body; expect(r.rows.map((x: any) => x.title)).toEqual(['Yeni Kuzu Pirzola 500 g']); expect(r.unread).toBe(1);
    expect((await admin.get('/api/marketing/summary')).body.newProducts).toBe(1);
    expect((await admin.post('/api/marketing/new-products/read').set(H).send({ all: true })).body.updated).toBe(1);
    r = (await admin.get('/api/marketing/new-products')).body; expect(r.rows).toHaveLength(0); expect((await admin.get('/api/marketing/new-products?all=1')).body.rows).toHaveLength(1);
    expect((await editor.get('/api/marketing/new-products')).status).toBe(403);
  });
});
