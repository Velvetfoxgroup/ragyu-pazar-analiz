import 'reflect-metadata';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { readFileSync } from 'node:fs';
import { getPool, closePool, migrate, extractCampaigns, parseOffer, parseEndDate, titleFromSlug, findCampaignPage, scanSourceCampaigns, scanDueCampaigns } from '@ragyu/core';
import { createApp } from '../apps/api/src/bootstrap';

const H = { 'X-Requested-With': 'ragyu' };
const fx = (n: string) => readFileSync(new URL(`./fixtures/kampanya/${n}`, import.meta.url), 'utf8');
const NOW = new Date('2026-12-07T09:00:00Z');

describe('Kampanya çıkarma (saf)', () => {
  it('teklif ifadeleri: yüzde, al-öde, ücretsiz teslimat', () => {
    expect(parseOffer('Kıyma çeşitlerinde %15 indirim')).toEqual({ offerText: '%15 indirim', discountPct: 15 });
    expect(parseOffer('butcher kofte cesitlerinde 3 al 2 ode')).toEqual({ offerText: '3 al 2 öde', discountPct: 33 });
    expect(parseOffer('Ücretsiz teslimat').offerText).toBe('ücretsiz teslimat');
    expect(parseOffer('Cailler %80 Kuvertür Çikolata')).toEqual({ offerText: null, discountPct: null });
  });
  it('bitiş tarihi: aralık, tek gün, noktalı tarih', () => {
    expect(parseEndDate('5-7-aralik-butcher-kofte', NOW)).toBe('2026-12-07');
    expect(parseEndDate('7 Aralık tarihinde geçerli', NOW)).toBe('2026-12-07');
    expect(parseEndDate('31.12.2026 tarihine kadar', NOW)).toBe('2026-12-31');
    expect(parseEndDate('çeşitlerde indirim', NOW)).toBeNull();
  });
  it('adresten okunur başlık', () => {
    expect(titleFromSlug('https://x.com/kiyma-cesitlerinde-15-indirim-l-bbc4538')).toBe('Kiyma cesitlerinde 15 indirim');
    expect(titleFromSlug('https://x.com/tr/mangal-urunleri')).toBe('Mangal urunleri');
  });
  it('Macrocenter tarzı slider: kampanyalar bulunur, ürün kartı ve logo alınmaz', () => {
    const r = extractCampaigns(fx('macrocenter-anasayfa.html'), 'https://www.macrocenter.com.tr/', NOW);
    const kamp = r.filter((c) => c.kind === 'kampanya');
    expect(kamp.map((c) => c.offerText).sort()).toEqual(['3 al 2 öde', 'ücretsiz teslimat']);
    const al = kamp.find((c) => c.offerText === '3 al 2 öde')!; expect(al.endsAt).toBe('2026-12-07'); expect(al.textBasis).toBe('adres'); expect(al.imageOnly).toBe(true); expect(al.imageUrl).toContain('migrosone');
    expect(r.find((c) => /susleri/.test(c.title))?.kind).toBe('afis');
    expect(r.some((c) => /Cailler|Logo/i.test(c.title))).toBe(false);
    expect(findCampaignPage(fx('macrocenter-anasayfa.html'), 'https://www.macrocenter.com.tr/')).toBe('https://www.macrocenter.com.tr/kampanyalar');
  });
  it('Etin En İyisi tarzı: yazı duyurusu yakalanır, ürün ve haber bülteni yakalanmaz', () => {
    const r = extractCampaigns(fx('etineniyisi-anasayfa.html'), 'https://www.etineniyisi.com/', NOW);
    const k = r.filter((c) => c.kind === 'kampanya'); expect(k).toHaveLength(1); expect(k[0].title).toContain('Doğal Sosis'); expect(k[0].discountPct).toBe(10);
    expect(r.some((c) => /Zeytinyağı|haberdar/i.test(c.title))).toBe(false);
  });
  it('Nebyan tarzı yalnızca görsel afiş: kampanya sayılmaz, afiş olarak işaretlenir; yazı duyurusu yine bulunur', () => {
    const r = extractCampaigns(fx('nebyandogal-anasayfa.html'), 'https://www.nebyandogal.com/tr', NOW);
    expect(r.filter((c) => c.kind === 'afis').map((c) => c.title)).toContain('Avantajli paketler');
    expect(r.find((c) => c.kind === 'kampanya')?.discountPct).toBe(10);
  });
});

describe('Kampanya tarama ve API', () => {
  let app: any; let admin: any; let viewer: any; let sid: string; let org: string;
  const pages: Record<string, string> = {};
  const fake: any = async (url: string) => { if (!(url in pages)) throw new Error('bağlantı yok'); return { status: 200, body: pages[url], finalUrl: url, contentType: 'text/html' }; };
  beforeAll(async () => {
    const db = getPool(); await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await migrate(db);
    app = await createApp(); await app.init();
    await request(app.getHttpServer()).post('/api/setup/admin').set(H).send({ token: process.env.SETUP_TOKEN, username: 'yonetici', displayName: 'Yönetici', password: 'Guclu-Parola-12' });
    admin = request.agent(app.getHttpServer()); await admin.post('/api/auth/login').set(H).send({ username: 'yonetici', password: 'Guclu-Parola-12' });
    await admin.post('/api/users').set(H).send({ username: 'izleyici', displayName: 'İzleyici', role: 'viewer', password: 'Guclu-Parola-34' });
    await db.query(`UPDATE users SET must_change_password=false WHERE username='izleyici'`);
    viewer = request.agent(app.getHttpServer()); await viewer.post('/api/auth/login').set(H).send({ username: 'izleyici', password: 'Guclu-Parola-34' });
    org = (await db.query('SELECT id FROM organizations LIMIT 1')).rows[0].id;
    sid = (await db.query(`INSERT INTO sources(org_id,name,domain) VALUES ($1,'Makro Market','www.macrocenter.com.tr') RETURNING id`, [org])).rows[0].id;
  });
  afterAll(async () => { await app?.close(); await closePool(); });

  it('ilk tarama: kampanyalar kaydedilir ama "yeni" sayılmaz; ikinci günde çıkan yeni sayılır', async () => {
    const db = getPool(); pages['https://www.macrocenter.com.tr/'] = fx('macrocenter-anasayfa.html'); pages['https://www.macrocenter.com.tr/kampanyalar'] = '<html><body><p>boş</p></body></html>';
    const r1 = await scanSourceCampaigns(db, sid, { fetcher: fake, skipRateWait: true, now: NOW }); expect(r1.status).toBe('ok'); expect(r1.pages).toBe(2); expect(r1.newCount).toBe(0); expect(r1.found).toBe(3);
    let l = (await admin.get('/api/campaigns')).body; expect(l.summary.activeCount).toBe(2); expect(l.summary.newCount).toBe(0); expect(l.summary.sourcesScanned).toBe(1);
    pages['https://www.macrocenter.com.tr/'] = fx('macrocenter-anasayfa.html').replace('</div>\n<div class="product">', '<a href="https://www.macrocenter.com.tr/et-urunlerinde-25-indirim-l-bbcd999"><img src="https://images.migrosone.com/macrocenter/banner/main_page_slider/9.jpg"></a></div>\n<div class="product">');
    const r2 = await scanSourceCampaigns(db, sid, { fetcher: fake, skipRateWait: true, now: NOW }); expect(r2.newCount).toBe(1);
    l = (await admin.get('/api/campaigns')).body; expect(l.summary.newCount).toBe(1); expect(l.new[0].offerText).toBe('%25 indirim'); expect(l.new[0].sourceName).toBe('Makro Market');
  });
  it('2 taramadır görünmeyen kampanya biter; hiç kampanya bulunamazsa kimse bitmiş sayılmaz', async () => {
    const db = getPool();
    pages['https://www.macrocenter.com.tr/'] = '<html><body><p>bakım</p></body></html>';
    const e = await scanSourceCampaigns(db, sid, { fetcher: fake, skipRateWait: true, now: NOW }); expect(e.status).toBe('empty');
    expect((await admin.get('/api/campaigns')).body.summary.activeCount).toBe(3);
    pages['https://www.macrocenter.com.tr/'] = fx('macrocenter-anasayfa.html');   // ilk 2'si geri gelir, 25% olan görünmez
    await scanSourceCampaigns(db, sid, { fetcher: fake, skipRateWait: true, now: NOW });
    await scanSourceCampaigns(db, sid, { fetcher: fake, skipRateWait: true, now: NOW });
    const l = (await admin.get('/api/campaigns')).body; expect(l.summary.activeCount).toBe(2); expect(l.ended.map((c: any) => c.offerText)).toContain('%25 indirim');
  });
  it('okunamayan site hata olarak kaydedilir; elle tarama izleyiciye kapalı', async () => {
    const db = getPool(); delete pages['https://www.macrocenter.com.tr/'];
    const r = await scanSourceCampaigns(db, sid, { fetcher: fake, skipRateWait: true, now: NOW }); expect(r.status).toBe('error');
    const l = (await admin.get('/api/campaigns')).body; expect(l.sources[0].lastScan.status).toBe('error');
    expect((await viewer.post('/api/campaigns/scan').set(H).send({})).status).toBe(403);
    expect((await viewer.get('/api/campaigns')).status).toBe(403);   // pazarlama özellikleri şimdilik yalnız yönetici
    const due = await scanDueCampaigns(db, 3, 0); expect(due).toHaveLength(0);   // 22 saat içinde zaten tarandı
  });
});
