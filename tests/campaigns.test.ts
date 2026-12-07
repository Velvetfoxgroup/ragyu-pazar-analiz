import 'reflect-metadata';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { readFileSync } from 'node:fs';
import { getPool, closePool, migrate, extractCampaigns, parseOffer, parseEndDate, titleFromSlug, findCampaignPage, scanSourceCampaigns, scanDueCampaigns, extractBannerImages, titleFromOcr, parseTsv, ocrBuffer, ocrAvailable, extractCampaignDetail } from '@ragyu/core';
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
    expect(r.find((c) => /susleri/.test(c.title))).toBeUndefined();   // teklifi olmayan tanıtım afişi artık saklanmaz
    expect(r.some((c) => /Cailler|Logo/i.test(c.title))).toBe(false);
    expect(findCampaignPage(fx('macrocenter-anasayfa.html'), 'https://www.macrocenter.com.tr/')).toBe('https://www.macrocenter.com.tr/kampanyalar');
  });
  it('Etin En İyisi tarzı: yazı duyurusu yakalanır, ürün ve haber bülteni yakalanmaz', () => {
    const r = extractCampaigns(fx('etineniyisi-anasayfa.html'), 'https://www.etineniyisi.com/', NOW);
    const k = r.filter((c) => c.kind === 'kampanya'); expect(k).toHaveLength(1); expect(k[0].title).toContain('Doğal Sosis'); expect(k[0].discountPct).toBe(10);
    expect(r.some((c) => /Zeytinyağı|haberdar/i.test(c.title))).toBe(false);
  });
  it('Nebyan tarzı yalnızca görsel afiş: kampanya sayılmaz (görsel okuma adayı olur); yazı duyurusu yine bulunur', () => {
    const r = extractCampaigns(fx('nebyandogal-anasayfa.html'), 'https://www.nebyandogal.com/tr', NOW);
    expect(r).toHaveLength(1); expect(r[0].discountPct).toBe(10);
    const b = extractBannerImages(fx('nebyandogal-anasayfa.html'), 'https://www.nebyandogal.com/tr');
    expect(b.map((x) => x.linkUrl)).toEqual(['https://www.nebyandogal.com/tr/avantajli-paketler', 'https://www.nebyandogal.com/tr/mangal-urunleri']);
  });
  it('afiş adayları: logo, ürün kartı ve ana sayfa bağlantısı alınmaz', () => {
    const b = extractBannerImages(fx('macrocenter-anasayfa.html'), 'https://www.macrocenter.com.tr/');
    expect(b.length).toBeGreaterThan(0); expect(b.some((x) => /logo/i.test(x.imageUrl))).toBe(false);
  });
  it('OCR çıktısı: TSV satırlara çevrilir, düşük güvenli sözcükler atılır; başlık büyük harften düzeltilir', () => {
    const head = 'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext';
    const row = (ln: number, w: number, conf: number, t: string) => `5\t1\t1\t1\t${ln}\t${w}\t0\t0\t10\t10\t${conf}\t${t}`;
    const r = parseTsv([head, row(1, 1, 91, 'KIYMA'), row(1, 2, 90, 'İNDİRİM'), row(2, 1, 20, 'xx'), row(2, 2, 88, '%20')].join('\n'));
    expect(r.status).toBe('ok'); expect(r.lines).toEqual(['KIYMA İNDİRİM', '%20']);
    expect(parseTsv(head).status).toBe('empty');
    expect(titleFromOcr(['KIYMA ÇEŞİTLERİNDE', 'İNDİRİM %20', 'geçerlidir'])).toBe('Kıyma çeşitlerinde indirim %20');
  });
});

describe('Kampanya tarama ve API', () => {
  let app: any; let admin: any; let viewer: any; let sid: string; let org: string;
  const pages: Record<string, string> = {};
  const png = (n: string) => readFileSync(new URL(`./fixtures/kampanya/${n}`, import.meta.url));
  const nobuf: any = async () => ({ status: 404, buf: Buffer.alloc(0), finalUrl: '', contentType: 'text/html' });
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
    const r1 = await scanSourceCampaigns(db, sid, { fetcher: fake, bufFetcher: nobuf, skipRateWait: true, now: NOW }); expect(r1.status).toBe('ok'); expect(r1.pages).toBe(2); expect(r1.newCount).toBe(0); expect(r1.found).toBe(2);
    let l = (await admin.get('/api/campaigns')).body; expect(l.summary.activeCount).toBe(2); expect(l.summary.newCount).toBe(0); expect(l.summary.sourcesScanned).toBe(1);
    pages['https://www.macrocenter.com.tr/'] = fx('macrocenter-anasayfa.html').replace('</div>\n<div class="product">', '<a href="https://www.macrocenter.com.tr/et-urunlerinde-25-indirim-l-bbcd999"><img src="https://images.migrosone.com/macrocenter/banner/main_page_slider/9.jpg"></a></div>\n<div class="product">');
    const r2 = await scanSourceCampaigns(db, sid, { fetcher: fake, bufFetcher: nobuf, skipRateWait: true, now: NOW }); expect(r2.newCount).toBe(1);
    l = (await admin.get('/api/campaigns')).body; expect(l.summary.newCount).toBe(1); expect(l.new[0].offerText).toBe('%25 indirim'); expect(l.new[0].sourceName).toBe('Makro Market');
  });
  it('2 taramadır görünmeyen kampanya biter; hiç kampanya bulunamazsa kimse bitmiş sayılmaz', async () => {
    const db = getPool();
    pages['https://www.macrocenter.com.tr/'] = '<html><body><p>bakım</p></body></html>';
    const e = await scanSourceCampaigns(db, sid, { fetcher: fake, bufFetcher: nobuf, skipRateWait: true, now: NOW }); expect(e.status).toBe('empty');
    expect((await admin.get('/api/campaigns')).body.summary.activeCount).toBe(3);
    pages['https://www.macrocenter.com.tr/'] = fx('macrocenter-anasayfa.html');   // ilk 2'si geri gelir, 25% olan görünmez
    await scanSourceCampaigns(db, sid, { fetcher: fake, bufFetcher: nobuf, skipRateWait: true, now: NOW });
    await scanSourceCampaigns(db, sid, { fetcher: fake, bufFetcher: nobuf, skipRateWait: true, now: NOW });
    const l = (await admin.get('/api/campaigns')).body; expect(l.summary.activeCount).toBe(2); expect(l.ended.map((c: any) => c.offerText)).toContain('%25 indirim');
  });
  it('okunamayan site hata olarak kaydedilir; elle tarama izleyiciye kapalı', async () => {
    const db = getPool(); delete pages['https://www.macrocenter.com.tr/'];
    const r = await scanSourceCampaigns(db, sid, { fetcher: fake, bufFetcher: nobuf, skipRateWait: true, now: NOW }); expect(r.status).toBe('error');
    const l = (await admin.get('/api/campaigns')).body; expect(l.sources[0].lastScan.status).toBe('error');
    expect((await viewer.post('/api/campaigns/scan').set(H).send({})).status).toBe(403);
    expect((await viewer.get('/api/campaigns')).status).toBe(403);   // pazarlama özellikleri şimdilik yalnız yönetici
    const due = await scanDueCampaigns(db, 3, 0); expect(due).toHaveLength(0);   // 22 saat içinde zaten tarandı
  });

  it('görsel afiş okuma: teklifli afiş kampanya olur, yazısız afiş "okunamadı" olur, sonuç önbellekten gelir', async () => {
    const db = getPool();
    const sid2 = (await db.query(`INSERT INTO sources(org_id,name,domain) VALUES ($1,'Görsel Market','gorsel.example.com') RETURNING id`, [org])).rows[0].id;
    const home = 'https://gorsel.example.com/';
    pages[home] = `<html><body><div class="banner"><a href="${home}kiyma-firsati"><img src="${home}img/a.png"></a><a href="${home}kategori/sebze"><img src="${home}img/b.png"></a></div></body></html>`;
    const files: Record<string, Buffer> = { [`${home}img/a.png`]: png('afis-yazili.png'), [`${home}img/b.png`]: png('afis-yazisiz.png') };
    let downloads = 0; let reads = 0;
    const buf: any = async (u: string) => { downloads++; return { status: 200, buf: files[u], finalUrl: u, contentType: 'image/png' }; };
    const ocr = async (b: Buffer, ext: string) => { reads++; return ocrBuffer(b, ext); };
    if (!(await ocrAvailable())) return;   // Tesseract kurulu olmayan makinede bu uçtan uca deneme atlanır
    const run = () => scanSourceCampaigns(db, sid2, { fetcher: fake, bufFetcher: buf, ocr, skipRateWait: true, now: NOW });
    const r1 = await run(); expect(r1.found).toBe(1);
    let l = (await admin.get('/api/campaigns')).body; const c = l.active.find((x: any) => x.sourceName === 'Görsel Market');
    expect(c.textBasis).toBe('gorsel'); expect(c.offerText).toMatch(/indirim/); expect(c.title.toLowerCase()).toContain('kıyma'); expect(c.linkUrl).toBe(`${home}kiyma-firsati`);
    expect(l.unreadable.some((u: any) => u.sourceName === 'Görsel Market')).toBe(true);
    expect(l.ocrAvailable).toBe(true);
    const d1 = downloads; const r1reads = reads; expect(r1reads).toBe(2);
    await run(); expect(downloads).toBe(d1); expect(reads).toBe(r1reads);   // ikinci taramada görseller yeniden indirilmez/okunmaz
    l = (await admin.get('/api/campaigns')).body; expect(l.active.filter((x: any) => x.sourceName === 'Görsel Market')).toHaveLength(1);
  });
  it('görsel okuma kapalıysa ya da görsel indirilemezse kampanya uydurulmaz', async () => {
    const db = getPool();
    const sid3 = (await db.query(`INSERT INTO sources(org_id,name,domain) VALUES ($1,'Bozuk Market','bozuk.example.com') RETURNING id`, [org])).rows[0].id;
    pages['https://bozuk.example.com/'] = `<html><body><div class="banner"><a href="https://bozuk.example.com/x-urunleri"><img src="https://bozuk.example.com/img/z.png"></a></div></body></html>`;
    const r = await scanSourceCampaigns(db, sid3, { fetcher: fake, bufFetcher: nobuf, ocr: async () => { throw new Error('kullanılmamalı'); }, skipRateWait: true, now: NOW });
    expect(r.found).toBe(0);
  });
  it('kampanya sayfası: açıklama, bitiş ve eşleşmiş ürün bulunur', async () => {
    const d = extractCampaignDetail(`<html><head><title>Hafta Sonu Fırsatı</title><meta name="description" content="Kıyma çeşitlerinde %15 indirim, 7 Aralık tarihine kadar geçerlidir."></head><body><h1>Hafta Sonu Fırsatı</h1><a href="/dana-kiyma-p-abc123">Dana kıyma 450 TL</a></body></html>`, 'https://x.example.com/kampanya/hafta-sonu', NOW);
    expect(d.description).toContain('%15 indirim'); expect(d.discountPct).toBe(15); expect(d.endsAt).toBe('2026-12-07'); expect(d.products.map((p) => p.url)).toContain('https://x.example.com/dana-kiyma-p-abc123');
  });
});
