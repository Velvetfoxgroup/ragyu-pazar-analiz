import 'reflect-metadata';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { getPool, closePool, migrate, suggest, marginPct, parseCostLines } from '@ragyu/core';
import { createApp } from '../apps/api/src/bootstrap';

const H = { 'X-Requested-With': 'ragyu' };
const base = { ownPrice: '300', packKg: '0.4', avgUnit: '700', minUnit: '650', count: 3, cost: null, minMarginPct: null, minPrice: null, maxPrice: null, offsetPct: '0' };

describe('Fiyat önerisi mantığı (saf)', () => {
  it('rakip ortalamasından paket fiyatı; yön ve güven', () => {
    const s = suggest(base); expect(s.suggestedPrice).toBe('280'); expect(s.action).toBe('lower'); expect(s.changePct).toBe('-6.7'); expect(s.confidence).toBe('high');
    expect(suggest({ ...base, avgUnit: '752' }).action).toBe('keep'); expect(suggest({ ...base, avgUnit: '900' }).action).toBe('raise');
    expect(suggest({ ...base, count: 1 }).confidence).toBe('low');
  });
  it('hedef farkı uygulanır', () => { expect(suggest({ ...base, offsetPct: '-5' }).suggestedPrice).toBe('266'); expect(suggest({ ...base, offsetPct: '10' }).suggestedPrice).toBe('308'); });
  it('maliyet ve marj tabanı: öneri maliyetin/marjın altına inmez, en düşük fiyat hesaplanır', () => {
    const a = suggest({ ...base, cost: '250', minMarginPct: '20' }); // taban = 250/0.8 = 312.5
    expect(a.lowestPrice).toBe('312.5'); expect(a.suggestedPrice).toBe('312.5'); expect(a.limitReason).toBe('margin_floor'); expect(a.suggestedMarginPct).toBe('20'); expect(a.currentMarginPct).toBe('16.7');
    const b = suggest({ ...base, cost: '290' }); expect(b.suggestedPrice).toBe('290'); expect(b.limitReason).toBe('cost_floor');
  });
  it('alt/üst limitler ve çakışma', () => {
    expect(suggest({ ...base, minPrice: '295' }).suggestedPrice).toBe('295'); expect(suggest({ ...base, minPrice: '295' }).limitReason).toBe('min_price');
    expect(suggest({ ...base, avgUnit: '900', maxPrice: '340' }).suggestedPrice).toBe('340'); expect(suggest({ ...base, avgUnit: '900', maxPrice: '340' }).limitReason).toBe('max_price');
    expect(suggest({ ...base, minPrice: '350', maxPrice: '320' }).limitReason).toBe('limits_conflict');
  });
  it('eksik veri: öneri üretilmez', () => {
    expect(suggest({ ...base, ownPrice: null }).status).toBe('no_own'); expect(suggest({ ...base, packKg: null }).status).toBe('no_pack'); expect(suggest({ ...base, count: 0, avgUnit: null }).status).toBe('no_competitor');
  });
  it('marj ve toplu maliyet satırı ayrıştırma', () => {
    expect(marginPct('300', '240')).toBe('20'); expect(marginPct('0', '1')).toBeNull();
    const r = parseCostLines([{ sku: 'A', cost: '185,50' }, { sku: '', cost: '1' }, { sku: 'B', cost: 'abc' }, { sku: 'C', cost: '1.250,00' }]);
    expect(r.ok).toEqual([{ sku: 'A', cost: '185.5' }, { sku: 'C', cost: '1250' }]); expect(r.bad).toHaveLength(2);
  });
});

describe('Fiyat önerisi API', () => {
  let app: any; let admin: any; let variantId: string; let viewer: any;
  beforeAll(async () => {
    const db = getPool(); await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await migrate(db);
    app = await createApp(); await app.init();
    await request(app.getHttpServer()).post('/api/setup/admin').set(H).send({ token: process.env.SETUP_TOKEN, username: 'yonetici', displayName: 'Yönetici', password: 'Guclu-Parola-12' });
    admin = request.agent(app.getHttpServer()); await admin.post('/api/auth/login').set(H).send({ username: 'yonetici', password: 'Guclu-Parola-12' });
    const p = await admin.post('/api/products').set(H).send({ code: 'RGY-1', name: 'Dana Kıyma', variants: [{ sku: 'RGY-1-400', packQty: 400, packUnit: 'g', price: 300 }] });
    variantId = (await admin.get(`/api/products/${p.body.id}`)).body.variants[0].variant.id;
    const u = await admin.post('/api/users').set(H).send({ username: 'izleyici', displayName: 'İzleyici', role: 'viewer', password: 'Guclu-Parola-12' });
    if (u.status < 300) { viewer = request.agent(app.getHttpServer()); await viewer.post('/api/auth/login').set(H).send({ username: 'izleyici', password: 'Guclu-Parola-12' }); }
  });
  afterAll(async () => { await app?.close(); await closePool(); });

  it('maliyet ve limit kaydı, listede görünür; toplu maliyet; doğrulama', async () => {
    expect((await admin.put(`/api/variants/${variantId}/pricing`).set(H).send({ cost: 250, minMarginPct: 20, offsetPct: -2 })).status).toBe(200);
    const row = (await admin.get('/api/pricing/suggestions')).body.rows[0]; expect(Number(row.settings.cost)).toBe(250); expect(row.suggestion.lowestPrice).toBe('312.5'); expect(row.suggestion.status).toBe('no_competitor');
    expect((await admin.put(`/api/variants/${variantId}/pricing`).set(H).send({ minPrice: 400, maxPrice: 300 })).status).toBe(400);
    const b = await admin.post('/api/pricing/bulk-costs').set(H).send({ lines: [{ sku: 'rgy-1-400', cost: '260,5' }, { sku: 'YOK', cost: '1' }, { sku: 'RGY-1-400', cost: 'x' }] });
    expect(b.body.saved).toBe(1); expect(b.body.unknown).toHaveLength(1); expect(b.body.bad).toHaveLength(1);
    const after = (await admin.get('/api/pricing/suggestions')).body.rows[0]; expect(Number(after.settings.cost)).toBe(260.5); expect(Number(after.settings.minMarginPct)).toBe(20); // limitlere dokunulmadı
    expect((await admin.put('/api/variants/00000000-0000-0000-0000-000000000000/pricing').set(H).send({ cost: 1 })).status).toBe(404);
  });
  it('salt-okunur rol maliyet/marj görmez; girişsiz erişim reddedilir', async () => {
    expect(viewer).toBeTruthy(); expect((await viewer.get('/api/pricing/suggestions')).status).toBe(403);
    expect((await request(app.getHttpServer()).get('/api/pricing/suggestions')).status).toBe(401);
  });
});
