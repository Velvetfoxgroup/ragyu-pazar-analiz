import 'reflect-metadata';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import request from 'supertest';
import ExcelJS from 'exceljs';
import { can, getPool, closePool, migrate, runCheck, claimDue, refreshStaleAlerts, comparison, periodChange, worklist, priceChanges } from '@ragyu/core';
import { createApp } from '../apps/api/src/bootstrap';

const H = { 'X-Requested-With': 'ragyu' };
let app: any; let srv: http.Server; let base: string;
const pages = new Map<string, { status?: number; html: string }>();
const page = (price: string, title: string, extra = '') => `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: title, offers: { price, priceCurrency: 'TRY', availability: 'https://schema.org/InStock' } })}</script><h1>${title}</h1>${extra}`;

const agent = () => request.agent(app.getHttpServer());
async function login(username: string, password: string) {
  const a = agent(); const r = await a.post('/api/auth/login').set(H).send({ username, password }); return { a, r };
}
const post = (a: any, url: string, body: any = {}) => a.post(url).set(H).send(body);
const patch = (a: any, url: string, body: any = {}) => a.patch(url).set(H).send(body);

let admin: any; let editor: any; let approver: any; let viewer: any;
let productId: string; let variantId: string;

beforeAll(async () => {
  const db = getPool(); await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await migrate(db);
  srv = http.createServer((req, res) => { const p = pages.get(req.url ?? ''); if (!p) { res.statusCode = 404; return res.end('yok'); } res.statusCode = p.status ?? 200; res.setHeader('content-type', 'text/html'); res.end(p.html); });
  await new Promise<void>((r) => srv.listen(0, r)); base = `http://localhost:${(srv.address() as any).port}`;
  process.env.SCRAPER_ALLOW_HOSTS = `localhost,localhost:${(srv.address() as any).port}`;
  app = await createApp(); await app.init();
});
afterAll(async () => { await app?.close(); srv?.closeAllConnections?.(); srv?.close(); await closePool(); });

describe('G) Giriş, hesaplar ve yetkiler', () => {
  it('kurulum olmadan kullanıcı yok; yanlış anahtar reddedilir; ilk yönetici güvenli adımla oluşur; ikinci kurulum reddedilir', async () => {
    expect((await request(app.getHttpServer()).get('/api/setup/status')).body.needsSetup).toBe(true);
    expect((await request(app.getHttpServer()).post('/api/auth/login').set(H).send({ username: 'admin', password: 'admin' })).status).toBe(401);
    const bad = await request(app.getHttpServer()).post('/api/setup/admin').set(H).send({ token: 'yanlis-anahtar-yanlis', username: 'yonetici', displayName: 'Yönetici', password: 'Guclu-Parola-12' });
    expect(bad.status).toBe(403);
    const weak = await request(app.getHttpServer()).post('/api/setup/admin').set(H).send({ token: process.env.SETUP_TOKEN, username: 'yonetici', displayName: 'Yönetici', password: 'zayif' });
    expect(weak.status).toBe(400);
    const ok = await request(app.getHttpServer()).post('/api/setup/admin').set(H).send({ token: process.env.SETUP_TOKEN, username: 'yonetici', displayName: 'Yönetici', password: 'Guclu-Parola-12' });
    expect(ok.status).toBe(201);
    expect((await request(app.getHttpServer()).post('/api/setup/admin').set(H).send({ token: process.env.SETUP_TOKEN, username: 'ikinci', displayName: 'İkinci', password: 'Guclu-Parola-12' })).status).toBe(409);
    expect((await request(app.getHttpServer()).get('/api/setup/status')).body.needsSetup).toBe(false);
    const stored = (await getPool().query('SELECT password_hash FROM users')).rows[0].password_hash; expect(stored).not.toContain('Guclu');
    admin = (await login('yonetici', 'Guclu-Parola-12')).a;
  });

  it('API oturumsuz isteği ve CSRF başlığı olmayan değişikliği reddeder', async () => {
    expect((await request(app.getHttpServer()).get('/api/products')).status).toBe(401);
    expect((await admin.post('/api/users').send({})).status).toBe(403); // başlık yok
  });

  it('yönetici çalışanlara ayrı kullanıcı adı/rol tanımlar; ilk girişte şifre değişimi zorunlu', async () => {
    const mk = async (username: string, role: string) => { const r = await post(admin, '/api/users', { username, displayName: username.toUpperCase(), role }); expect(r.status).toBe(201); return r.body; };
    const e = await mk('editor1', 'editor'); const ap = await mk('onay1', 'approver'); const v = await mk('izleyici1', 'viewer');
    expect(e.temporaryPassword).toBeTruthy();
    expect((await post(admin, '/api/users', { username: 'EDITOR1', displayName: 'xx', role: 'viewer' })).status).toBe(409);
    const first = await login('editor1', e.temporaryPassword);
    expect(first.r.body.mustChangePassword).toBe(true);
    expect((await first.a.get('/api/products')).status).toBe(403); // şifre değişmeden kullanılamaz
    expect((await post(first.a, '/api/auth/password', { currentPassword: e.temporaryPassword, newPassword: 'kisa' })).status).toBe(400);
    expect((await post(first.a, '/api/auth/password', { currentPassword: e.temporaryPassword, newPassword: 'Editor-Yeni-Parola1' })).status).toBe(201);
    expect((await first.a.get('/api/products')).status).toBe(200);
    editor = first.a;
    for (const [u, b] of [['onay1', ap], ['izleyici1', v]] as const) { const x = await login(u, b.temporaryPassword); await post(x.a, '/api/auth/password', { currentPassword: b.temporaryPassword, newPassword: 'Yeni-Parola-' + u + '9' }); }
    approver = (await login('onay1', 'Yeni-Parola-onay19')).a; viewer = (await login('izleyici1', 'Yeni-Parola-izleyici19')).a;
  });

  it('başarısız girişlere hız sınırı uygulanır', async () => {
    for (let i = 0; i < 5; i++) expect((await login('editor1', 'yanlis-sifre-' + i)).r.status).toBe(401);
    expect((await login('editor1', 'Editor-Yeni-Parola1')).r.status).toBe(429);
    await getPool().query('DELETE FROM login_attempts');
    expect((await login('editor1', 'Editor-Yeni-Parola1')).r.status).toBe(201);
  });

  it('şifre sıfırlama: geçici şifre, oturumlar kapanır; devre dışı hesap giriş yapamaz; son yönetici korunur', async () => {
    const list = (await admin.get('/api/users')).body.users; const ed = list.find((u: any) => u.username === 'editor1'); const me = list.find((u: any) => u.username === 'yonetici');
    const r = await post(admin, `/api/users/${ed.id}/reset-password`); expect(r.body.temporaryPassword).toBeTruthy();
    expect((await editor.get('/api/products')).status).toBe(401);
    const x = await login('editor1', r.body.temporaryPassword); await post(x.a, '/api/auth/password', { currentPassword: r.body.temporaryPassword, newPassword: 'Editor-Yeni-Parola2' }); editor = x.a;
    expect((await patch(admin, `/api/users/${me.id}`, { active: false })).status).toBe(400);
    expect((await patch(admin, `/api/users/${me.id}`, { role: 'viewer' })).status).toBe(400);
    const tmp = (await post(admin, '/api/users', { username: 'gecici1', displayName: 'Geçici', role: 'viewer' })).body;
    await patch(admin, `/api/users/${tmp.id}`, { active: false });
    expect((await login('gecici1', tmp.temporaryPassword)).r.status).toBe(401);
  });

  it('salt okunur yönetici raporları görür; ürün, URL ve kullanıcı değiştiremez (API reddeder)', async () => {
    for (const p of ['/api/dashboard', '/api/products', '/api/reports/comparison', '/api/worklist', '/api/sources']) expect((await viewer.get(p)).status, p).toBe(200);
    expect((await viewer.get('/api/users')).status).toBe(403);
    expect((await viewer.get('/api/audit')).status).toBe(403);
    expect((await post(viewer, '/api/products', { code: 'X', name: 'X', variants: [{ sku: 'X', packQty: 1, packUnit: 'kg' }] })).status).toBe(403);
    expect((await post(viewer, '/api/variants/00000000-0000-0000-0000-000000000000/urls', { url: 'https://example.com/a' })).status).toBe(403);
    expect((await post(viewer, '/api/users', { username: 'hack', displayName: 'Hack', role: 'admin' })).status).toBe(403);
    expect((await patch(viewer, '/api/variants/00000000-0000-0000-0000-000000000000', { price: 1 })).status).toBe(403);
    expect((await post(viewer, '/api/urls/00000000-0000-0000-0000-000000000000/check-now')).status).toBe(403);
    expect((await post(viewer, '/api/matching/suggest')).status).toBe(403);
  });
});

describe('A-D) Katalog, manuel URL, gramaj kıyası', () => {
  it('ürün + varyant oluşturur (Ragyu 500 g, 500 TL → 1000 TL/kg)', async () => {
    const r = await post(editor, '/api/products', { code: 'RGY-1', name: 'Dana Kıyma', category: 'Dana', brand: 'Ragyu', variants: [{ sku: 'RGY-1-500', packQty: 500, packUnit: 'g', price: 500 }, { sku: 'RGY-1-1000', packQty: 1, packUnit: 'kg', price: 950 }] });
    expect(r.status).toBe(201); productId = r.body.id;
    const d = (await editor.get(`/api/products/${productId}`)).body; expect(d.variants).toHaveLength(2);
    variantId = d.variants.find((v: any) => v.variant.sku === 'RGY-1-500').variant.id;
    expect((await post(editor, '/api/products', { code: 'rgy-1', name: 'x', variants: [{ sku: 'a', packQty: 1, packUnit: 'kg' }] })).status).toBe(409);
  });

  let trackedId: string; let linkId: string; const url1 = () => `${base}/dana-kiyma-400`;

  it('URL güvenliği: yerel/dahili adresler ve geçersiz şemalar API tarafından reddedilir', async () => {
    for (const url of ['http://127.0.0.1/a', 'http://169.254.169.254/latest', 'http://10.0.0.1/', 'file:///etc/passwd', 'ftp://example.com/x', 'http://intranet/']) {
      const prev = process.env.SCRAPER_ALLOW_HOSTS; process.env.SCRAPER_ALLOW_HOSTS = '';
      const r = await post(editor, `/api/variants/${variantId}/urls`, { url }); process.env.SCRAPER_ALLOW_HOSTS = prev;
      expect(r.status, url).toBe(400);
    }
  });

  it('rakip ürün otomatik bulunamayınca URL elle eklenir; editör eklemesi onay bekler; şimdi kontrol et sonucu görünür', async () => {
    pages.set('/dana-kiyma-400', { html: page('320.00', 'Dana Kıyma 400 g') });
    const r = await post(editor, `/api/variants/${variantId}/urls`, { url: url1(), title: 'Dana Kıyma 400 g' });
    expect(r.status).toBe(201); expect(r.body.linkStatus).toBe('review'); trackedId = r.body.trackedUrlId; linkId = r.body.linkId;
    expect((await post(editor, `/api/variants/${variantId}/urls`, { url: url1() })).status).toBe(409);
    const c = await post(editor, `/api/urls/${trackedId}/check-now`);
    expect(c.status).toBe(201); expect(c.body.status).toBe('ok');
    expect(c.body.extracted).toMatchObject({ title: 'Dana Kıyma 400 g', salePrice: '320', packQty: '400', packUnit: 'g', inStock: true });
    expect(c.body.checkedAt).toBeTruthy(); expect(c.body.unitPrice.value).toBe('800'); // 400 g, 320 TL = 800 TL/kg
  });

  it('onaysız eşleşme güvenilir kıyasa ve "en ucuz" sıralamasına girmez; dışlama nedeni görünür', async () => {
    const rep = await comparison(getPool(), (await getPool().query('SELECT org_id FROM users LIMIT 1')).rows[0].org_id, { variantId });
    const o = rep.rows[0].offers[0]; expect(o.eligible).toBe(false); expect(o.excluded).toBe('match_unapproved'); expect(rep.rows[0].stats.count).toBe(0); expect(rep.rows[0].position.key).toBe('none');
    const ch = (await editor.get('/api/reports/cheapest')).body; expect(ch.rows.find((r: any) => r.variantId === variantId).top).toHaveLength(0);
  });

  it('editör kendi eklediği eşleşmeyi onaylayamaz; onay yetkilisi onaylar; 500 g Ragyu ↔ 400 g rakip doğru TL/kg kıyası verir', async () => {
    expect((await post(editor, `/api/links/${linkId}/status`, { status: 'approved' })).status).toBe(403);
    const ap = await post(approver, `/api/links/${linkId}/status`, { status: 'approved', note: 'Gramaj farkı bilinçli: TL/kg ile kıyaslanıyor' });
    expect(ap.status).toBe(201);
    const row = (await viewer.get('/api/reports/comparison').query({ q: 'RGY-1-500' })).body.rows.find((r: any) => r.variantId === variantId);
    expect(row.ownUnitPrice).toBe('1000'); expect(row.offers[0].unitPrice).toBe('800'); expect(row.offers[0].eligible).toBe(true);
    expect(row.stats.min).toBe('800'); expect(row.position.key).toBe('most_expensive'); expect(row.position.diffAbs).toBe('200'); expect(row.position.diffPct).toBe('25');
  });

  it('uyuşmazlık görünen eşleşmeyi gerekçesiz onaylamak engellenir', async () => {
    const r = await post(editor, `/api/variants/${variantId}/urls`, { url: `${base}/kuzu-kiyma`, title: 'Kuzu Köfte Donuk 400 g', expectedQty: 400, expectedUnit: 'g' });
    expect(r.body.mismatches.length).toBeGreaterThan(0);
    expect((await post(approver, `/api/links/${r.body.linkId}/status`, { status: 'approved' })).status).toBe(400);
    await post(editor, `/api/links/${r.body.linkId}/status`, { status: 'rejected', note: 'farklı ürün' });
    await patch(editor, `/api/urls/${r.body.trackedUrlId}`, { active: false });
  });

  it('planlı tarama: manuel URL zamanı gelince yeniden kontrol edilir (tek seferlik değil)', async () => {
    const db = getPool(); const before = Number((await db.query('SELECT count(*) n FROM scrape_runs WHERE tracked_url_id=$1', [trackedId])).rows[0].n);
    pages.set('/dana-kiyma-400', { html: page('336.00', 'Dana Kıyma 400 g') });
    await db.query('UPDATE tracked_urls SET next_check_at = now() - interval \'1 minute\' WHERE id=$1', [trackedId]);
    const due = await claimDue(db); expect(due.map((d) => d.id)).toContain(trackedId);
    expect((await claimDue(db)).map((d) => d.id)).not.toContain(trackedId); // kira: çift kuyruklama yok
    const res = await runCheck(db, trackedId, { trigger: 'scheduled', skipRateWait: true });
    expect(res.status).toBe('ok');
    expect(Number((await db.query('SELECT count(*) n FROM scrape_runs WHERE tracked_url_id=$1', [trackedId])).rows[0].n)).toBe(before + 1);
    expect(Number((await db.query(`SELECT count(*) n FROM scrape_runs WHERE tracked_url_id=$1 AND trigger='scheduled'`, [trackedId])).rows[0].n)).toBe(1);
  });

  it('URL değişince eski fiyat geçmişi silinmez; her gözlem hangi URL/tarama/tarihten geldiğini gösterir', async () => {
    const db = getPool(); pages.set('/dana-kiyma-400-yeni', { html: page('340.00', 'Dana Kıyma 400 g') });
    const r = await patch(editor, `/api/urls/${trackedId}`, { url: `${base}/dana-kiyma-400-yeni` }); expect(r.status).toBe(200); const newId = r.body.trackedUrlId; expect(newId).not.toBe(trackedId);
    const old = (await db.query('SELECT * FROM tracked_urls WHERE id=$1', [trackedId])).rows[0]; expect(old.active).toBe(false); expect(old.replaced_by).toBe(newId);
    await post(editor, `/api/urls/${newId}/check-now`);
    const h = (await editor.get(`/api/urls/${newId}/history`)).body;
    const urls = new Set(h.observations.map((o: any) => o.url)); expect(urls).toEqual(new Set([url1(), `${base}/dana-kiyma-400-yeni`]));
    for (const o of h.observations) { expect(o.scrape_run_id).toBeTruthy(); expect(o.observed_at).toBeTruthy(); }
    trackedId = newId;
  });

  it('rakip sayfa bozulunca hata ve son başarılı kontrol görünür; eski fiyat yeni gözlem gibi sunulmaz', async () => {
    const db = getPool(); const orgId = (await db.query('SELECT org_id FROM users LIMIT 1')).rows[0].org_id;
    const obsBefore = Number((await db.query('SELECT count(*) n FROM price_observations WHERE tracked_url_id=$1', [trackedId])).rows[0].n);
    pages.set('/dana-kiyma-400-yeni', { html: '<h1>Bakımdayız</h1>' });
    const r = await post(editor, `/api/urls/${trackedId}/check-now`);
    expect(r.body.status).toBe('error'); expect(r.body.error).toMatch(/yapısı değişmiş|bulunamadı/);
    const t = (await db.query('SELECT * FROM tracked_urls WHERE id=$1', [trackedId])).rows[0];
    expect(t.last_status).toBe('error'); expect(t.last_success_at).toBeTruthy(); expect(t.last_error).toBeTruthy(); expect(t.consecutive_failures).toBe(1);
    expect(Number((await db.query('SELECT count(*) n FROM price_observations WHERE tracked_url_id=$1', [trackedId])).rows[0].n)).toBe(obsBefore); // yeni gözlem yok
    const wl = await worklist(db, orgId); expect(wl.failedScrapes.some((f: any) => f.id === trackedId)).toBe(true);
    expect((await editor.get('/api/alerts')).body.some((a: any) => a.type === 'scrape_failing' && a.ref_id === trackedId)).toBe(true);
    // 3 gün sonra o eski veri güncel sayılmaz
    const later = await comparison(db, orgId, { variantId, asOf: new Date(Date.now() + 3 * 86400_000) });
    expect(later.rows[0].offers[0].excluded).toBe('stale');
    pages.set('/dana-kiyma-400-yeni', { html: page('340.00', 'Dana Kıyma 400 g') });
    expect((await post(editor, `/api/urls/${trackedId}/check-now`)).body.status).toBe('ok');
    expect((await editor.get('/api/alerts')).body.some((a: any) => a.type === 'scrape_failing' && a.ref_id === trackedId)).toBe(false);
  });

  it('gramajı belirsiz teklif en ucuz sıralamasına girmez, silinmez, inceleme listesinde görünür; onaylı düzeltme ile girer', async () => {
    const db = getPool(); const orgId = (await db.query('SELECT org_id FROM users LIMIT 1')).rows[0].org_id;
    pages.set('/gramajsiz', { html: page('100.00', 'Dana Kıyma') });
    const r = await post(admin, `/api/variants/${variantId}/urls`, { url: `${base}/gramajsiz`, title: 'Dana Kıyma' }); expect(r.body.linkStatus).toBe('approved');
    const c = await post(approver, `/api/urls/${r.body.trackedUrlId}/check-now`); expect(c.body.status).toBe('review'); expect(c.body.reasons.map((x: any) => x.code)).toContain('qty_unknown');
    let rep = await comparison(db, orgId, { variantId }); const o = rep.rows[0].offers.find((x) => x.linkId === r.body.linkId)!; expect(o.eligible).toBe(false); expect(o.excluded).toBe('qty_unknown'); expect(rep.rows[0].stats.min).toBe('850');
    expect((await db.query('SELECT count(*) n FROM price_observations WHERE tracked_url_id=$1', [r.body.trackedUrlId])).rows[0].n).toBe('1');
    expect((await worklist(db, orgId)).qtyDoubts.some((q: any) => q.tracked_url_id === r.body.trackedUrlId)).toBe(true);
    // editör gramaj düzeltmesi önerir → onay bekler (henüz uygulanmaz); onay yetkilisi onaylayınca sonraki taramada uygulanır
    const ov = await post(editor, `/api/urls/${r.body.trackedUrlId}/qty-override`, { packQty: 250, packUnit: 'g', reason: 'Ürün sayfasında gramaj yazmıyor, paket üzerinden doğrulandı' });
    expect(ov.body.status).toBe('pending');
    await post(approver, `/api/urls/${r.body.trackedUrlId}/check-now`); rep = await comparison(db, orgId, { variantId }); expect(rep.rows[0].offers.find((x) => x.linkId === r.body.linkId)!.eligible).toBe(false);
    expect((await post(editor, `/api/qty-overrides/${ov.body.id}/approve`)).status).toBe(403);
    expect((await post(approver, `/api/qty-overrides/${ov.body.id}/approve`)).status).toBe(201);
    const c2 = await post(approver, `/api/urls/${r.body.trackedUrlId}/check-now`); expect(c2.body.status).toBe('ok'); expect(c2.body.unitPrice.value).toBe('400'); // 250 g, 100 TL
    rep = await comparison(db, orgId, { variantId }); expect(rep.rows[0].stats.min).toBe('400'); expect(rep.rows[0].position.key).toBe('most_expensive');
    await patch(editor, `/api/urls/${r.body.trackedUrlId}`, { active: false });
  });

  it('sayfadaki gramaj kayıtlı eşleşmeyle çelişirse sessizce kabul edilmez; fiyat sıçraması incelemeye düşer', async () => {
    const db = getPool();
    pages.set('/dana-kiyma-400-yeni', { html: page('340.00', 'Dana Kıyma 800 g') });
    const c = await post(editor, `/api/urls/${trackedId}/check-now`); expect(c.body.status).toBe('review'); expect(c.body.reasons.map((x: any) => x.code)).toContain('qty_conflict');
    pages.set('/dana-kiyma-400-yeni', { html: page('1200.00', 'Dana Kıyma 400 g') });
    const j = await post(editor, `/api/urls/${trackedId}/check-now`); expect(j.body.reasons.map((x: any) => x.code)).toContain('price_jump');
    pages.set('/dana-kiyma-400-yeni', { html: page('340.00', 'Dana Kıyma 400 g') });
    expect((await post(editor, `/api/urls/${trackedId}/check-now`)).body.status).toBe('ok');
    void db;
  });

  it('aynı fiyat sıçraması her taramada yeni uyarı üretmez; uyarı ürün adı ve rakip adresiyle gelir', async () => {
    const db = getPool(); const orgId = (await db.query('SELECT org_id FROM users LIMIT 1')).rows[0].org_id;
    const t0 = new Date();
    const open = async () => (await db.query(`SELECT a.* FROM alerts a JOIN price_observations o ON o.id=a.ref_id WHERE a.type='price_jump' AND a.status='open' AND o.tracked_url_id=$1`, [trackedId])).rows;
    pages.set('/dana-kiyma-400-yeni', { html: page('1200.00', 'Dana Kıyma 400 g') });
    for (let i = 0; i < 3; i++) await post(editor, `/api/urls/${trackedId}/check-now`);
    expect(await open()).toHaveLength(1);
    // fiyat çifti değişirse aynı satır güncellenir, yeni satır eklenmez
    pages.set('/dana-kiyma-400-yeni', { html: page('1300.00', 'Dana Kıyma 400 g') });
    await post(editor, `/api/urls/${trackedId}/check-now`);
    const rows = await open(); expect(rows).toHaveLength(1); expect(rows[0].message).toMatch(/3250/);
    const w = (await editor.get('/api/worklist')).body; const a = w.alerts.find((x: any) => x.id === rows[0].id);
    expect(a.productId).toBeTruthy(); expect(a.productName).toBeTruthy(); expect(a.externalUrl).toContain('/dana-kiyma-400-yeni'); expect(a.externalKind).toBe('competitor');
    expect(a.jump.to).toBe(3250); expect(a.jump.perKg).toBe(true);
    // ürüne bağlanamayan uyarıda neden yazılır
    const src = (await db.query('SELECT id FROM sources LIMIT 1')).rows[0].id;
    await db.query(`INSERT INTO alerts(org_id,type,ref_type,ref_id,message) VALUES ($1,'stale_source','source',$2,'x') ON CONFLICT DO NOTHING`, [orgId, src]);
    const w2 = (await editor.get('/api/worklist')).body; const s2 = w2.alerts.find((x: any) => x.type === 'stale_source');
    expect(s2.productId).toBeNull(); expect(s2.unlinkedReason).toBeTruthy();
    pages.set('/dana-kiyma-400-yeni', { html: page('340.00', 'Dana Kıyma 400 g') });
    await post(editor, `/api/urls/${trackedId}/check-now`);
    await db.query(`UPDATE alerts SET status='resolved' WHERE type='price_jump'`);
    await db.query(`DELETE FROM price_observations WHERE tracked_url_id=$1 AND observed_at >= $2 AND quality='review'`, [trackedId, t0]); // sonraki testlerin sayımını bozmasın
  });
});

describe('Raporlar: tarihsel doğruluk, kargo, Excel, satış', () => {
  it('haftalık rapor: gözlem tarihine göre o anda geçerli fiyatı kullanır, bugünkü fiyatı geçmişe uygulamaz', async () => {
    const db = getPool(); const orgId = (await db.query('SELECT org_id FROM users LIMIT 1')).rows[0].org_id;
    const p = (await post(editor, '/api/products', { code: 'H-1', name: 'Haftalık Test Biftek', variants: [{ sku: 'H-1-K', packQty: 1, packUnit: 'kg', price: 1000 }] })).body.id;
    const v = (await editor.get(`/api/products/${p}`)).body.variants[0].variant.id;
    pages.set('/haftalik', { html: page('900.00', 'Haftalık Test Biftek 1 kg') });
    const r = await post(admin, `/api/variants/${v}/urls`, { url: `${base}/haftalik`, title: 'Haftalık Test Biftek 1 kg' });
    const cp = (await db.query('SELECT competitor_product_id FROM tracked_urls WHERE id=$1', [r.body.trackedUrlId])).rows[0].competitor_product_id;
    const ins = (days: number, price: number) => db.query(`INSERT INTO price_observations(org_id,tracked_url_id,competitor_product_id,url,observed_at,sale_price,pack_qty,pack_unit,base_qty,base_unit,unit_price,in_stock,quality) VALUES ($1,$2,$3,$4, now() - ($5 || ' days')::interval,$6,1,'kg',1000,'g',$6,true,'ok')`, [orgId, r.body.trackedUrlId, cp, `${base}/haftalik`, String(days), price]);
    await ins(10, 1100); await ins(6, 1000); await ins(2, 900);
    await db.query(`UPDATE sources SET stale_after_hours=24*30`);
    const now = new Date(); const w = await periodChange(db, orgId, { variantId: v }, new Date(now.getTime() - 7 * 86400_000), now);
    const ch = w.rows[0].changes[0]; expect(ch.startUnitPrice).toBe('1100'); expect(ch.endUnitPrice).toBe('900'); expect(ch.changePct).toBe('-18.2');
    const asOfOld = await comparison(db, orgId, { variantId: v, asOf: new Date(now.getTime() - 8 * 86400_000) });
    expect(asOfOld.rows[0].offers[0].unitPrice).toBe('1100'); // bugünkü 900 geçmişe uygulanmadı
    const xl = await editor.get('/api/reports/weekly').query({ variantId: v, format: 'xlsx' }).buffer().parse((res: any, cb: any) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
    expect(xl.headers['content-type']).toContain('spreadsheetml'); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(xl.body); expect(wb.worksheets[0].rowCount).toBeGreaterThan(3);
  });

  it('kargo dahil karşılaştırma raporda açıkça belirtilir', async () => {
    const db = getPool(); const orgId = (await db.query('SELECT org_id FROM users LIMIT 1')).rows[0].org_id;
    const a = (await viewer.get('/api/reports/comparison').query({ includeShipping: '1' })).body; expect(a.meta.shippingIncluded).toBe(true);
    expect((await viewer.get('/api/reports/comparison')).body.meta.shippingIncluded).toBe(false);
    void db; void orgId;
  });

  it('satış performansı: satış verisi yokken uydurma sayı üretilmez', async () => {
    const r = (await viewer.get('/api/reports/sales-performance')).body; expect(r.available).toBe(false); expect(r.message).toMatch(/entegrasyon/);
  });

  it('panel ve günlük çalışma listesi çalışır', async () => {
    const d = (await viewer.get('/api/dashboard')).body; expect(d.totals.products).toBeGreaterThan(0); expect(d.distribution).toBeTruthy();
    const w = (await editor.get('/api/worklist')).body; expect(Array.isArray(w.pendingLinks)).toBe(true);
    const u = (await editor.get('/api/unmatched')).body; expect(Array.isArray(u.variants)).toBe(true);
  });
});

describe('Katalog içe aktarma', () => {
  it('satır bazında hata raporu üretir; geçerli satırlar yüklenir; fiyat geçmişi tutulur', async () => {
    const csv = 'kod;ad;kategori;marka;sku;paket_miktari;birim;fiyat_try\nIMP-1;İçe Aktarılan Biftek;Dana;Ragyu;IMP-1-A;500;g;1.250,50\nIMP-2;;Dana;Ragyu;IMP-2-A;500;g;100\nIMP-3;Hatalı Birim;Dana;Ragyu;IMP-3-A;500;xyz;100\nIMP-4;Gramajsız;Dana;Ragyu;IMP-4-A;;;100\n';
    const r = await editor.post('/api/catalog/import').set(H).attach('file', Buffer.from(csv), 'katalog.csv');
    expect(r.status).toBe(201); expect(r.body.total).toBe(4); expect(r.body.ok).toBe(1); expect(r.body.errors.map((e: any) => e.row)).toEqual([3, 4, 5]);
    const e = await editor.get(`/api/catalog/import/${r.body.id}/errors.csv`); expect(e.text).toContain('Ürün adı boş');
    const v = (await getPool().query(`SELECT price FROM product_variants WHERE sku='IMP-1-A'`)).rows[0]; expect(v.price).toBe('1250.5000');
    expect((await viewer.post('/api/catalog/import').set(H).attach('file', Buffer.from(csv), 'k.csv')).status).toBe(403);
    expect((await viewer.get('/api/catalog/template.xlsx')).status).toBe(200);
  });
});

describe('Toplu rakip URL içe aktarma (PriceRest CSV)', () => {
  it('ürün koduyla eşler, kendi siteyi atlar, onaysız ve pasif ekler; hata ve tekrarları raporlar; kaynak bazında etkinleştirilir', async () => {
    const db = getPool();
    const csv = 'ID,Product Code,Product Name,Seller Name,Seller URL\n' +
      'x,IMP-1-A,İçe Aktarılan Biftek,ragyu.com.tr,https://www.ragyu.com.tr/ice-aktarilan-biftek\n' +
      'x,IMP-1-A,İçe Aktarılan Biftek,www.etineniyisi.com,https://www.etineniyisi.com/ice-aktarilan-biftek\n' +
      'x,IMP-1-A,İçe Aktarılan Biftek,macrocenter.com.tr,https://www.macrocenter.com.tr/biftek-p-1\n' +
      'x,IMP-1-A,İçe Aktarılan Biftek,macrocenter.com.tr,https://www.macrocenter.com.tr/biftek-p-2\n' +
      'x,YOK-123,Olmayan,etineniyisi.com,https://www.etineniyisi.com/x\n' +
      'x,IMP-1-A,Biftek,x,http://127.0.0.1/gizli\n';
    const r = await editor.post('/api/catalog/import-urls').set(H).attach('file', Buffer.from(csv), 'urller.csv');
    expect(r.status).toBe(201); expect(r.body.created).toBe(3);
    expect(r.body.skipped[0].message).toMatch(/kendi sitesi/);
    expect(r.body.errors.map((e: any) => e.row).sort()).toEqual([6, 7]);
    const again = await editor.post('/api/catalog/import-urls').set(H).attach('file', Buffer.from(csv), 'urller.csv');
    expect(again.body.created).toBe(0); expect(again.body.skipped.length).toBe(4);
    const rows = (await db.query(`SELECT l.status, t.active, s.domain FROM tracked_urls t JOIN product_links l ON l.competitor_product_id=t.competitor_product_id JOIN sources s ON s.id=t.source_id WHERE t.url LIKE '%ice-aktarilan%' OR t.url LIKE '%biftek-p-%'`)).rows;
    expect(rows).toHaveLength(3); expect(rows.every((x: any) => x.status === 'review' && x.active === false)).toBe(true);
    expect(rows.map((x: any) => x.domain).sort()).toEqual(['etineniyisi.com', 'macrocenter.com.tr', 'macrocenter.com.tr']);
    // Alan adı bilinen kaynaklar otomatik olarak kendi adaptörüyle oluşur
    const ad = (await db.query(`SELECT domain, adapter_key FROM sources WHERE domain IN ('etineniyisi.com','macrocenter.com.tr') ORDER BY domain`)).rows;
    expect(ad.map((x: any) => x.adapter_key)).toEqual(['etineniyisi', 'macrocenter']);
    // Genel adaptörde kalmış kaynağa toplu atama (yalnız yönetici)
    await db.query(`UPDATE sources SET adapter_key='generic-html' WHERE domain='etineniyisi.com'`);
    expect((await editor.post('/api/sources/assign-adapters').set(H)).status).toBe(403);
    expect((await post(admin, '/api/sources/assign-adapters')).body.changed).toEqual([{ domain: 'etineniyisi.com', adapter: 'etineniyisi' }]);
    expect((await viewer.post('/api/catalog/import-urls').set(H).attach('file', Buffer.from(csv), 'u.csv')).status).toBe(403);
    expect((await viewer.post('/api/sources/' + (await db.query(`SELECT id FROM sources WHERE domain='etineniyisi.com'`)).rows[0].id + '/activate-urls').set(H)).status).toBe(403);
    const sid = (await db.query(`SELECT id FROM sources WHERE domain='macrocenter.com.tr'`)).rows[0].id;
    expect((await post(admin, `/api/sources/${sid}/activate-urls`)).body.activated).toBe(2);
    const t = (await db.query(`SELECT count(*) n FROM tracked_urls WHERE source_id=$1 AND active AND next_check_at > now()`, [sid])).rows[0].n; expect(t).toBe('2'); // kademelendirilmiş
  });
  it('PriceRest öneri dosyası: önerildi olarak alınır, güvenilmez puan yeniden hesaplanır, çakışanlar tekilleştirilir', async () => {
    const db = getPool();
    const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('s');
    ws.addRow(['Product Code', 'SKU', 'Product Name', 'Suggestion Website', 'Suggestion Name', 'Matching Score', 'Suggestion URL']);
    ws.addRow([null, 'IMP-1-A', 'İçe Aktarılan Biftek', 'etineniyisi.com', 'Marine Kuzu Kıyma Şiş', 100, 'https://www.etineniyisi.com/kuzu-kiyma-sis']); // alakasız ama "100" puanlı
    ws.addRow([null, 'IMP-1-A', 'İçe Aktarılan Biftek', 'tazedirekt.com', 'İçe Aktarılan Biftek 500 g', 100, 'https://www.tazedirekt.com/ice-aktarilan-biftek-500-g']);
    ws.addRow([null, 'IMP-1-A', 'İçe Aktarılan Biftek', 'etineniyisi.com', 'İçe Aktarılan Biftek', 100, 'https://etineniyisi.com/ice-aktarilan-biftek/']); // CSV ile çakışır (www/sondaki / farkı)
    ws.addRow([null, 'YOK-9', 'x', 'a.com', 'x y z', 100, 'https://a.com/x']);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const r = await editor.post('/api/catalog/import-suggestions').set(H).attach('file', buf, 'oneriler.xlsx');
    expect(r.status).toBe(201); expect(r.body.created).toBe(1); expect(r.body.belowThreshold).toBe(1); expect(r.body.duplicates).toBe(1); expect(r.body.errors).toHaveLength(1);
    const l = (await db.query(`SELECT l.status, l.origin, t.active FROM product_links l JOIN tracked_urls t ON t.competitor_product_id=l.competitor_product_id WHERE t.url LIKE '%tazedirekt.com/ice-aktarilan%'`)).rows[0];
    expect(l).toEqual({ status: 'suggested', origin: 'auto', active: false });
    expect((await viewer.post('/api/catalog/import-suggestions').set(H).attach('file', buf, 'o.xlsx')).status).toBe(403);
  });
  it('ürün kodu iş anahtarıdır: büyük/küçük harf ve baştaki/sondaki boşluk aynı kodu verir', async () => {
    expect((await post(editor, '/api/products', { code: '  imp-1  ', name: 'Tekrar', variants: [{ sku: 'T-1', packQty: 1, packUnit: 'kg' }] })).status).toBe(409);
    const r = await post(editor, '/api/products', { code: '  PRE2023-77  ', name: ' Boşluklu Ad ', variants: [{ sku: ' PRE2023-77 ', packQty: 1, packUnit: 'kg' }] });
    expect(r.status).toBe(201);
    const p = (await getPool().query(`SELECT code, name FROM products WHERE id=$1`, [r.body.id])).rows[0]; expect(p).toEqual({ code: 'PRE2023-77', name: 'Boşluklu Ad' });
  });
});

describe('Denetim kayıtları', () => {
  it('onay, URL ekleme/değiştirme, gramaj düzeltmesi, kullanıcı ve rol değişiklikleri kim/ne zaman ile kaydedilir', async () => {
    const list = (await admin.get('/api/audit').query({ limit: 500 })).body;
    const actions = new Set(list.map((a: any) => a.action));
    for (const a of ['setup.first_admin', 'user.created', 'user.password_reset', 'user.deactivated', 'url.added', 'url.changed', 'link.approved', 'qty_override.created', 'qty_override.approved', 'url.check_now', 'product.created', 'catalog.imported']) expect(actions.has(a), a).toBe(true);
    const appr = list.find((a: any) => a.action === 'link.approved'); expect(appr.actor_name).toContain('onay1'); expect(appr.at).toBeTruthy();
    const me = (await admin.get('/api/users')).body.users.find((u: any) => u.username === 'izleyici1');
    await patch(admin, `/api/users/${me.id}`, { role: 'editor' }); await patch(admin, `/api/users/${me.id}`, { role: 'viewer' });
    const l2 = (await admin.get('/api/audit').query({ action: 'user.role_changed' })).body; expect(l2[0].details).toMatchObject({ from: 'editor', to: 'viewer' });
    expect((await approver.get('/api/audit')).status).toBe(403); expect((await editor.get('/api/audit')).status).toBe(403); expect((await approver.get('/api/audit/meta')).status).toBe(403);
  });

  it('İşlem kaydı sekmesi: yalnızca yönetici; kişi, konu, tarih ve arama süzgeci; girişin hatalısı ve çıkış da kaydedilir', async () => {
    const bad = await agent().post('/api/auth/login').set(H).send({ username: 'onay1', password: 'yanlis-parola-1' }); expect(bad.status).toBe(401);
    const tmp = await login('onay1', 'Yeni-Parola-onay19'); await post(tmp.a, '/api/auth/logout');
    const all = (await admin.get('/api/audit').query({ limit: 500 })).body; const acts = new Set(all.map((a: any) => a.action));
    expect(acts.has('auth.login_failed')).toBe(true); expect(acts.has('auth.logout')).toBe(true);
    const meta = (await admin.get('/api/audit/meta')).body; expect(meta.total).toBeGreaterThan(5); expect(meta.actors.some((n: string) => n.includes('onay1'))).toBe(true); expect(meta.actions).toContain('auth.login_failed');
    const byActor = (await admin.get('/api/audit').query({ actorExact: meta.actors.find((n: string) => n.includes('onay1')), limit: 500 })).body;
    expect(byActor.length).toBeGreaterThan(0); expect(byActor.every((a: any) => a.actor_name.includes('onay1'))).toBe(true);
    const users = (await admin.get('/api/audit').query({ category: 'user', limit: 500 })).body; expect(users.length).toBeGreaterThan(0); expect(users.every((a: any) => a.action.startsWith('user.'))).toBe(true);
    const today = new Date().toISOString().slice(0, 10);
    expect((await admin.get('/api/audit/meta').query({ from: today, to: today })).body.total).toBeGreaterThan(5);
    expect((await admin.get('/api/audit/meta').query({ from: '2000-01-01', to: '2000-01-02' })).body.total).toBe(0);
    expect((await admin.get('/api/audit').query({ q: 'onay1', limit: 500 })).body.length).toBeGreaterThan(0);
    const csv = await admin.get('/api/export/audit').query({ format: 'csv', category: 'auth' }); expect(csv.status).toBe(200); expect(csv.text).toContain('auth.');
  });

  it('oturum çıkışı oturumu kapatır; sağlık kontrolü açık', async () => {
    const x = await login('izleyici1', 'Yeni-Parola-izleyici19'); expect((await post(x.a, '/api/auth/logout')).status).toBe(201);
    expect((await x.a.get('/api/auth/me')).status).toBe(401);
    expect((await request(app.getHttpServer()).get('/api/health')).body.status).toBe('ok');
  });

  it('çok kiracılı ayrım: başka şirketin verisi API tarafından görülmez', async () => {
    const db = getPool(); const o2 = (await db.query(`INSERT INTO organizations(name,slug) VALUES ('Diğer Şirket','diger') RETURNING id`)).rows[0].id;
    const p2 = (await db.query(`INSERT INTO products(org_id,code,name) VALUES ($1,'D-1','Diğer Ürün') RETURNING id`, [o2])).rows[0].id;
    expect((await editor.get(`/api/products/${p2}`)).status).toBe(404);
    expect((await editor.get('/api/products').query({ pageSize: 200 })).body.rows.some((r: any) => r.productId === p2)).toBe(false);
    expect((await patch(editor, `/api/products/${p2}`, { name: 'ele geçirildi' })).status).toBe(404);
  });
});

describe('Gerçek site adaptörleri uçtan uca (kayıtlı sayfalarla; canlı ağ yok)', () => {
  const fx = (n: string) => require('node:fs').readFileSync(require('node:path').join(__dirname, 'fixtures', `${n}.htm`), 'utf8');
  const bodies: Record<string, string> = { 'etineniyisi.com': fx('etineniyisi'), 'amasyaeturunleri.com.tr': fx('amasya'), 'macrocenter.com.tr': fx('macrocenter') };
  let failing = false;
  const fetcher = async (url: string) => {
    const host = new URL(url).hostname.replace(/^(www|market)\./, '');
    if (failing) return { status: 503, body: 'bakımda', finalUrl: url, contentType: 'text/html' };
    return { status: 200, body: bodies[host] ?? '', finalUrl: url, contentType: 'text/html' };
  };

  it('CSV ile gelen URL’ler kendi adaptörleriyle kaynak olur; planlı taramada gözlemler doğru TL/kg ile yazılır', async () => {
    const db = getPool(); const orgId = (await db.query('SELECT org_id FROM users LIMIT 1')).rows[0].org_id;
    const pr = await post(editor, '/api/products', { code: 'E2E-1', name: 'Kuzu Test Ürünü', variants: [{ sku: 'E2E-1', packQty: 1, packUnit: 'kg', price: 2000 }] }); expect(pr.status).toBe(201);
    const vId = (await db.query(`SELECT id FROM product_variants WHERE sku='E2E-1'`)).rows[0].id;
    const csv = 'ID,Product Code,Product Name,Seller Name,Seller URL\n' +
      'x,E2E-1,T,etineniyisi.com,https://www.etineniyisi.com/marine-kuzu-kusleme-sis\n' +
      'x,E2E-1,T,amasya,https://market.amasyaeturunleri.com.tr/urun/dana-straganof-500g/\n' +
      'x,E2E-1,T,macrocenter.com.tr,https://www.macrocenter.com.tr/kuzu-but-kemiksiz-trakya-kivircik-kg-p-16e5e62\n';
    expect((await editor.post('/api/catalog/import-urls').set(H).attach('file', Buffer.from(csv), 'u.csv')).body.created).toBe(3);
    const keys = (await db.query(`SELECT domain, adapter_key FROM sources WHERE domain IN ('etineniyisi.com','market.amasyaeturunleri.com.tr','macrocenter.com.tr') ORDER BY domain`)).rows;
    expect(Object.fromEntries(keys.map((k: any) => [k.domain, k.adapter_key]))).toEqual({ 'etineniyisi.com': 'etineniyisi', 'market.amasyaeturunleri.com.tr': 'amasya', 'macrocenter.com.tr': 'macrocenter' });
    // eşleşmeleri onayla, kaynakları etkinleştir, hepsini vadesi gelmiş yap
    for (const l of (await db.query(`SELECT l.id FROM product_links l JOIN tracked_urls t ON t.competitor_product_id=l.competitor_product_id JOIN sources s ON s.id=t.source_id WHERE s.domain IN ('etineniyisi.com','market.amasyaeturunleri.com.tr') AND t.url LIKE '%kusleme-sis%' OR t.url LIKE '%straganof%' OR t.url LIKE '%kivircik%'`)).rows) await post(approver, `/api/links/${l.id}/status`, { status: 'approved' });
    for (const s of (await db.query(`SELECT id FROM sources WHERE domain IN ('etineniyisi.com','market.amasyaeturunleri.com.tr','macrocenter.com.tr')`)).rows) await post(admin, `/api/sources/${s.id}/activate-urls`);
    await db.query(`UPDATE tracked_urls SET next_check_at=now() - interval '1 minute' WHERE url LIKE '%kusleme-sis%' OR url LIKE '%straganof%' OR url LIKE '%kivircik%'`);
    const due = (await claimDue(db, 100)).map((d) => d.id);
    const mine = (await db.query(`SELECT id, url FROM tracked_urls WHERE url LIKE '%kusleme-sis%' OR url LIKE '%straganof%' OR url LIKE '%kivircik%'`)).rows;
    for (const m of mine) expect(due).toContain(m.id);
    const res: Record<string, any> = {};
    for (const m of mine) res[new URL(m.url).hostname] = await runCheck(db, m.id, { trigger: 'scheduled', fetcher, skipRateWait: true });
    expect(res['www.etineniyisi.com'].status).toBe('ok'); expect(res['www.etineniyisi.com'].unitPrice.value).toBe('2762.5'); // 1.105 TL / 400 g
    expect(res['market.amasyaeturunleri.com.tr'].status).toBe('ok'); expect(res['market.amasyaeturunleri.com.tr'].unitPrice.value).toBe('1298'); // 649 TL / 500 g
    expect(res['www.macrocenter.com.tr'].status).toBe('ok'); expect(res['www.macrocenter.com.tr'].unitPrice.value).toBe('2069.95'); // kg ürünü
    const rep = await comparison(db, orgId, { variantId: vId });
    expect(rep.rows[0].offers.filter((o) => o.eligible)).toHaveLength(3);
    expect(rep.rows[0].stats.min).toBe('1298');
  });

  it('site hata verince son başarılı veri korunur, hata görünür, deneme aralığı uzar; kaynak bayatlayınca uyarı çıkar', async () => {
    const db = getPool(); failing = true;
    const t = (await db.query(`SELECT id FROM tracked_urls WHERE url LIKE '%straganof%'`)).rows[0];
    const before = (await db.query('SELECT count(*) n FROM price_observations WHERE tracked_url_id=$1', [t.id])).rows[0].n;
    const r = await runCheck(db, t.id, { trigger: 'scheduled', fetcher, skipRateWait: true });
    expect(r.status).toBe('error'); expect(r.error).toMatch(/503|HTTP/);
    const row = (await db.query('SELECT last_status, consecutive_failures, last_success_at, next_check_at FROM tracked_urls WHERE id=$1', [t.id])).rows[0];
    expect(row.last_status).toBe('error'); expect(row.consecutive_failures).toBe(1); expect(row.last_success_at).not.toBeNull(); expect(new Date(row.next_check_at).getTime()).toBeGreaterThan(Date.now());
    expect((await db.query('SELECT count(*) n FROM price_observations WHERE tracked_url_id=$1', [t.id])).rows[0].n).toBe(before); // hata yeni fiyat gibi yazılmaz
    await db.query(`UPDATE sources SET last_success_at = now() - interval '5 days', stale_after_hours = 24 WHERE domain='market.amasyaeturunleri.com.tr'`);
    await refreshStaleAlerts(db);
    const a = (await db.query(`SELECT count(*) n FROM alerts a JOIN sources s ON s.id=a.ref_id WHERE a.type='stale_source' AND s.domain='market.amasyaeturunleri.com.tr' AND a.status='open'`)).rows[0].n;
    expect(Number(a)).toBeGreaterThan(0); failing = false;
  });
});

describe('Site hata davranışı', () => {
  it('404 açıklayıcı mesaj verir; 508/429 kaynağın diğer yakın kontrollerini erteler (siteyi zorlamaz)', async () => {
    const db = getPool();
    const rows = (await db.query(`SELECT t.id, t.source_id FROM tracked_urls t WHERE t.active AND t.url LIKE '%straganof%' OR t.url LIKE '%kivircik%' OR t.url LIKE '%kusleme-sis%'`)).rows;
    const am = (await db.query(`SELECT t.id, t.source_id FROM tracked_urls t JOIN sources s ON s.id=t.source_id WHERE s.domain='market.amasyaeturunleri.com.tr' LIMIT 1`)).rows[0];
    expect(rows.length).toBeGreaterThan(0);
    const mk = (status: number) => async (u: string) => ({ status, body: '', finalUrl: u, contentType: 'text/html' });
    const r404 = await runCheck(db, am.id, { trigger: 'manual', fetcher: mk(404), skipRateWait: true });
    expect(r404.status).toBe('error'); expect(r404.error).toMatch(/404.*bulunamadı/);
    await db.query(`UPDATE tracked_urls SET next_check_at = now() WHERE source_id=$1 AND id<>$2`, [am.source_id, am.id]);
    const r508 = await runCheck(db, am.id, { trigger: 'manual', fetcher: mk(508), skipRateWait: true });
    expect(r508.error).toMatch(/508.*yavaşlatıldı/);
    const sib = (await db.query(`SELECT count(*) n FROM tracked_urls WHERE source_id=$1 AND id<>$2 AND active AND next_check_at <= now() + interval '5 minutes'`, [am.source_id, am.id])).rows[0].n;
    expect(sib).toBe('0'); // kardeş URL'ler ertelendi
  });
});

describe('404 veren ürünleri pasife alma', () => {
  const nf = async (u: string) => ({ status: 404, body: '', finalUrl: u, contentType: 'text/html' });
  const pick = async (n: number) => (await getPool().query(`SELECT t.id FROM tracked_urls t WHERE t.active AND t.replaced_by IS NULL ORDER BY t.created_at LIMIT $1`, [n])).rows.map((r: any) => r.id as string);

  it('tek 404 pasife almaz; ayarlanan gün boyunca art arda 404 alınca otomatik pasife alır, uyarıları kapatır ve taranmaz', async () => {
    const db = getPool(); const [id] = await pick(1);
    expect((await admin.get('/api/settings/auto-passive')).body).toEqual({ enabled: true, days: 3 });
    await runCheck(db, id, { trigger: 'manual', fetcher: nf, skipRateWait: true });
    await runCheck(db, id, { trigger: 'manual', fetcher: nf, skipRateWait: true });
    let t = (await db.query('SELECT active, not_found_count FROM tracked_urls WHERE id=$1', [id])).rows[0];
    expect(t.active).toBe(true); expect(t.not_found_count).toBe(2); // henüz 3 gün dolmadı
    await db.query(`UPDATE tracked_urls SET not_found_since = now() - interval '4 days' WHERE id=$1`, [id]);
    const r = await runCheck(db, id, { trigger: 'scheduled', fetcher: nf, skipRateWait: true });
    expect(r.error).toMatch(/otomatik pasife alındı/);
    t = (await db.query('SELECT active, deactivated_reason FROM tracked_urls WHERE id=$1', [id])).rows[0];
    expect(t.active).toBe(false); expect(t.deactivated_reason).toBe('auto_404');
    expect((await db.query(`SELECT count(*)::int n FROM alerts WHERE ref_id=$1 AND status='open'`, [id])).rows[0].n).toBe(0);
    const wl = await worklist(db, (await db.query('SELECT org_id FROM tracked_urls WHERE id=$1', [id])).rows[0].org_id);
    expect(wl.failedScrapes.some((f: any) => f.id === id)).toBe(false);
    expect((await admin.get('/api/failing-urls')).body.items.some((f: any) => f.id === id)).toBe(false);
    expect((await admin.get('/api/passive-urls')).body.some((f: any) => f.id === id && f.deactivated_reason === 'auto_404')).toBe(true);
    const skipped = await runCheck(db, id, { trigger: 'scheduled', fetcher: nf, skipRateWait: true });
    expect(skipped.error).toMatch(/pasif/);
    expect((await db.query(`SELECT count(*)::int n FROM tracked_urls WHERE id=$1 AND not_found_count=3`, [id])).rows[0].n).toBe(1); // pasifken yeni deneme sayılmadı
    // kaynaktaki "pasif URL'leri etkinleştir" otomatik pasife alınanı geri açmaz
    const src = (await db.query('SELECT source_id FROM tracked_urls WHERE id=$1', [id])).rows[0].source_id;
    await post(admin, `/api/sources/${src}/activate-urls`);
    expect((await db.query('SELECT active FROM tracked_urls WHERE id=$1', [id])).rows[0].active).toBe(false);
  });

  it('toplu pasife alma ve geri açma; ayar kapatılırsa otomatik pasife alma olmaz', async () => {
    const db = getPool(); const ids = await pick(2);
    const off = await post(admin, '/api/urls/bulk-active', { ids, active: false }); expect(off.status).toBe(201); expect(off.body.changed).toBe(2);
    const pv = (await admin.get('/api/passive-urls')).body.filter((f: any) => ids.includes(f.id)); expect(pv.length).toBe(2); expect(pv[0].deactivated_reason).toBe('manual');
    const on = await post(admin, '/api/urls/bulk-active', { ids, active: true }); expect(on.body.changed).toBe(2);
    expect((await db.query('SELECT count(*)::int n FROM tracked_urls WHERE id = ANY($1) AND active AND deactivated_reason IS NULL', [ids])).rows[0].n).toBe(2);
    expect((await admin.put('/api/settings/auto-passive').set(H).send({ enabled: false, days: 5 })).body).toEqual({ enabled: false, days: 5 });
    await db.query(`UPDATE tracked_urls SET not_found_count=5, not_found_since = now() - interval '10 days' WHERE id=$1`, [ids[0]]);
    await runCheck(db, ids[0], { trigger: 'manual', fetcher: nf, skipRateWait: true });
    expect((await db.query('SELECT active FROM tracked_urls WHERE id=$1', [ids[0]])).rows[0].active).toBe(true);
    await admin.put('/api/settings/auto-passive').set(H).send({ enabled: true, days: 3 });
  });
});

describe('Kaynak kontrol aralığı düzenleme', () => {
  it('yetkili kullanıcı aralığı değiştirir; geçersiz değer Türkçe hata verir; denetim ve sonraki kontrol zamanı güncellenir', async () => {
    const db = getPool(); const org = (await db.query(`SELECT id FROM organizations ORDER BY created_at LIMIT 1`)).rows[0].id;
    const sid = (await db.query(`INSERT INTO sources(org_id,name,domain,check_interval_minutes) VALUES ($1,'Aralık Test','aralik-test.example',360) RETURNING id`, [org])).rows[0].id;
    const cp = (await db.query(`INSERT INTO competitor_products(org_id,source_id,title,url) VALUES ($1,$2,'x','https://aralik-test.example/a') RETURNING id`, [org, sid])).rows[0].id;
    const tid = (await db.query(`INSERT INTO tracked_urls(org_id,source_id,competitor_product_id,url,origin,active,last_success_at,next_check_at) VALUES ($1,$2,$3,'https://aralik-test.example/a','manual',true, now() - interval '10 minutes', now() + interval '350 minutes') RETURNING id`, [org, sid, cp])).rows[0].id;
    const viewer2 = (await login('izleyici1', 'Yeni-Parola-izleyici19')).a;
    for (const [ad, who] of [[approver, 'approver'], [viewer2, 'viewer']] as const) {
      expect((await patch(ad, `/api/sources/${sid}`, { checkIntervalMinutes: 60 })).status, who).toBe(403);
      expect((await patch(ad, `/api/sources/${sid}`, { name: 'Yetkisiz' })).status, who).toBe(403);
    }
    // editör doğrudan değiştiremez: değişiklik sistem yöneticisi onayına gider, kaynak değişmez
    const er = await patch(editor, `/api/sources/${sid}`, { checkIntervalMinutes: 60 }); expect(er.body.pendingApproval).toBe(true);
    expect((await db.query(`SELECT check_interval_minutes FROM sources WHERE id=$1`, [sid])).rows[0].check_interval_minutes).toBe(360);
    for (const [ad, who] of [[editor, 'editor'], [approver, 'approver'], [viewer, 'viewer']] as const) expect(can(({ editor: 'editor', approver: 'approver', viewer: 'viewer' } as const)[who], 'source:interval'), who).toBe(false);
    expect(can('admin', 'source:interval')).toBe(true);
    const bad = await patch(admin, `/api/sources/${sid}`, { checkIntervalMinutes: 3 });
    expect(bad.status).toBe(400); expect(bad.body.message).toMatch(/en az 5 dakika/);
    expect((await patch(admin, `/api/sources/${sid}`, { checkIntervalMinutes: 20000 })).body.message).toMatch(/en fazla/);
    expect((await patch(admin, `/api/sources/${sid}`, { checkIntervalMinutes: 7.5 })).body.message).toMatch(/tam sayı/);
    expect((await db.query(`SELECT check_interval_minutes FROM sources WHERE id=$1`, [sid])).rows[0].check_interval_minutes).toBe(360);
    expect((await patch(admin, `/api/sources/${sid}`, { checkIntervalMinutes: 30 })).status).toBe(200);
    expect((await db.query(`SELECT check_interval_minutes FROM sources WHERE id=$1`, [sid])).rows[0].check_interval_minutes).toBe(30);
    const mins = (await db.query(`SELECT extract(epoch FROM (next_check_at - now()))/60 AS m FROM tracked_urls WHERE id=$1`, [tid])).rows[0].m;
    expect(Number(mins)).toBeGreaterThan(18); expect(Number(mins)).toBeLessThan(21);
    const au = (await admin.get('/api/audit').query({ action: 'source.updated' })).body.find((a: any) => a.entity_id === sid);
    expect(au.details).toMatchObject({ checkIntervalFrom: 360, checkIntervalTo: 30 });
    expect((await admin.get('/api/sources')).body.sources.find((s: any) => s.id === sid).check_interval_minutes).toBe(30);
  });
});

describe('Fiyat değişikliği tespit edilen siteler (tarama bazlı)', () => {
  it('yalnızca güvenilir gözlemler arasındaki TL/kg farkı değişiklik sayılır; hata, inceleme ve gramajsız gözlem sahte değişiklik üretmez; eski kartlar yerinde kalır', async () => {
    const db = getPool();
    const p = (await post(editor, '/api/products', { code: 'PC-1', name: 'Değişim Test Biftek', variants: [{ sku: 'PC-1-K', packQty: 1, packUnit: 'kg', price: 1000 }] })).body.id;
    const v = (await editor.get(`/api/products/${p}`)).body.variants[0].variant.id;
    pages.set('/pc1', { html: page('100.00', 'Değişim Test Biftek 1 kg') });
    const r = await post(admin, `/api/variants/${v}/urls`, { url: `${base}/pc1`, title: 'Değişim Test Biftek 1 kg' }); const tid: string = r.body.trackedUrlId;
    const check = async () => (await post(admin, `/api/urls/${tid}/check-now`)).body;
    const mine = async (hours?: number) => { const rs = await admin.get('/api/price-changes').query(hours ? { hours } : {}); const b = rs.body;  return { b, c: b.sources.flatMap((s: any) => s.changes).filter((c: any) => c.trackedUrlId === tid) }; };

    expect((await check()).status).toBe('ok');                       // ilk gözlem: karşılaştıracak önceki yok
    expect((await mine()).c).toHaveLength(0);
    pages.set('/pc1', { html: page('110.00', 'Değişim Test Biftek 1 kg') }); expect((await check()).status).toBe('ok');
    let m = await mine(); expect(m.c).toHaveLength(1);
    expect(m.c[0]).toMatchObject({ oldUnitPrice: '100', newUnitPrice: '110', direction: 'up', changePct: '10', per: 'kg' });
    await check();                                                    // aynı fiyat: değişiklik yok
    expect((await mine()).c).toHaveLength(1);
    pages.set('/pc1', { html: page('99.00', 'Değişim Test Biftek 1 kg') }); await check();
    m = await mine(); expect(m.c).toHaveLength(2); expect(m.c[0]).toMatchObject({ oldUnitPrice: '110', newUnitPrice: '99', direction: 'down' });

    // başarısız tarama: gözlem yok, değişiklik yok
    pages.set('/pc1', { html: '<h1>Bakımdayız</h1>' }); expect((await check()).status).toBe('error');
    expect((await mine()).c).toHaveLength(2);
    // gramajı belirsiz gözlem (review, unit_price yok) değişiklik üretmez
    pages.set('/pc1', { html: page('50.00', 'Değişim Test Biftek') }); await db.query(`UPDATE competitor_products SET attrs = attrs - 'pack_qty' - 'pack_unit' WHERE id=(SELECT competitor_product_id FROM tracked_urls WHERE id=$1)`, [tid]);
    await check(); expect((await mine()).c).toHaveLength(2);
    // büyük sıçrama incelemeye düşer: değişiklik sayılmaz ama "inceleme bekleyen" olarak görünür; kabul edilince değişikliğe döner
    pages.set('/pc1', { html: page('500.00', 'Değişim Test Biftek 1 kg') }); const j = await check(); expect(j.reasons.map((x: any) => x.code)).toContain('price_jump');
    m = await mine(); expect(m.c).toHaveLength(2);
    const srcName = (await db.query(`SELECT s.name FROM tracked_urls t JOIN sources s ON s.id=t.source_id WHERE t.id=$1`, [tid])).rows[0].name;
    const row = m.b.sources.find((s: any) => s.name === srcName); expect(row.pendingReview).toBeGreaterThan(0);
    const alert = (await admin.get('/api/alerts')).body.find((a: any) => a.type === 'price_jump' && a.message.includes('500'));
    expect((await post(admin, `/api/alerts/${alert.id}/resolve`, { acceptObservation: true })).status).toBe(201);
    m = await mine(); expect(m.c).toHaveLength(3); expect(m.c[0]).toMatchObject({ newUnitPrice: '500', direction: 'up' });

    // kaynak özeti, tarama geçmişi, pencere seçimi
    const s = m.b.sources.find((x: any) => x.name === srcName);
    expect(s.up).toBeGreaterThanOrEqual(2); expect(s.down).toBeGreaterThanOrEqual(1); expect(s.failed).toBeGreaterThanOrEqual(1); expect(s.lastScanAt).toBeTruthy();
    expect(m.b.scans.some((x: any) => x.sourceName === srcName && x.changed >= 3)).toBe(true);
    expect(m.b.window.hours).toBe(168);
    await db.query(`UPDATE price_observations SET observed_at = now() - interval '3 days' WHERE tracked_url_id=$1 AND unit_price IN (100, 110)`, [tid]);
    expect((await mine(24)).c.length).toBeLessThan(3);
    expect((await mine(999)).b.window.hours).toBe(168);              // geçersiz pencere varsayılana düşer

    // mevcut kartlar bozulmadı
    const d = (await admin.get('/api/dashboard')).body; expect(Array.isArray(d.priceMovers)).toBe(true);
    expect(Array.isArray((await admin.get('/api/worklist')).body.bigChanges)).toBe(true);
    expect((await agent().get('/api/price-changes')).status).toBe(401);
  });

  it('gramaj düzeltmesinden doğan birim fiyat farkı (paket fiyatı aynı) fiyat değişikliği sayılmaz', async () => {
    const db = getPool(); const orgId = (await db.query('SELECT org_id FROM users LIMIT 1')).rows[0].org_id;
    const u = (await db.query(`SELECT t.id, t.source_id, t.competitor_product_id FROM tracked_urls t LIMIT 1`)).rows[0];
    const ins = (mins: number, qty: number, up: number) => db.query(`INSERT INTO price_observations(org_id,tracked_url_id,competitor_product_id,url,observed_at,sale_price,pack_qty,pack_unit,base_qty,base_unit,unit_price,in_stock,quality) VALUES ($1,$2,$3,'x', now() - ($4 || ' minutes')::interval,100,$5,'g',$5,'g',$6,true,'ok')`, [orgId, u.id, u.competitor_product_id, String(mins), qty, up]);
    const before = (await priceChanges(db, orgId, { windowHours: 24 })).totals.changed;
    await ins(20, 500, 200); await ins(10, 250, 400);
    expect((await priceChanges(db, orgId, { windowHours: 24 })).totals.changed).toBe(before);
  });
});

describe('Ürün düzenleme paneli (kalem simgesi)', () => {
  let pid: string; let v500: string; let v1000: string; let editor: any; let viewer: any;
  const fresh = async (username: string, role: string) => {
    const r = await post(admin, '/api/users', { username, displayName: username, role }); const pw = 'Panel-Parola-12x';
    const x = await login(username, r.body.temporaryPassword); await post(x.a, '/api/auth/password', { currentPassword: r.body.temporaryPassword, newPassword: pw }); return (await login(username, pw)).a;
  };
  it('katalog:write yetkisi olmayan rol paneli ve kaydı kullanamaz', async () => {
    editor = await fresh('panel-editor', 'editor'); viewer = await fresh('panel-izleyici', 'viewer');
    const r = await post(editor, '/api/products', { code: 'EDIT-1', name: 'Dana Antrikot', category: 'Dana', brand: 'Ragyu', variants: [{ sku: 'EDIT-1-A', packQty: 1, packUnit: 'kg', price: 2700 }, { sku: 'EDIT-1-B', packQty: 1, packUnit: 'kg', price: 1400 }] });
    pid = r.body.id;
    expect((await viewer.get(`/api/products/${pid}/edit`)).status).toBe(403);
    expect((await patch(viewer, `/api/products/${pid}`, { name: 'Hack' })).status).toBe(403);
    const d = (await editor.get(`/api/products/${pid}/edit`)).body; expect(d.variants).toHaveLength(2);
    v500 = d.variants.find((v: any) => v.sku === 'EDIT-1-A').id; v1000 = d.variants.find((v: any) => v.sku === 'EDIT-1-B').id;
  });

  it('gramaj düzeltilince TL/kg yeniden hesaplanır; değişiklikler denetim kaydına yazılır', async () => {
    const before = (await editor.get('/api/reports/comparison').query({ q: 'EDIT-1-B' })).body.rows.find((x: any) => x.variantId === v500 || x.variantId === v1000);
    expect(Number(before.ownUnitPrice)).toBe(1400);
    const r = await patch(editor, `/api/products/${pid}`, { name: 'Dana Antrikot Dry Aged', variants: [{ id: v1000, packQty: '500', packUnit: 'g' }] });
    expect(r.status).toBe(200); expect(r.body.changed).toEqual(expect.arrayContaining(['urun.name', 'varyant.EDIT-1-B.pack_qty', 'varyant.EDIT-1-B.pack_unit']));
    const after = (await editor.get('/api/reports/comparison').query({ q: 'EDIT-1-B' })).body.rows.find((x: any) => x.variantId === v1000);
    expect(Number(after.ownUnitPrice)).toBe(2800); expect(after.name).toBe('Dana Antrikot Dry Aged');
    const log = (await admin.get('/api/audit').query({ action: 'product.updated' })).body;
    expect(JSON.stringify(log)).toContain('varyant.EDIT-1-B.pack_qty');
  });

  it('SKU, barkod, fiyat güncellenir; boş kategori/marka alanı temizler; fiyat geçmişi tutulur', async () => {
    const r = await patch(editor, `/api/products/${pid}`, { category: '', brand: null, variants: [{ id: v500, sku: 'EDIT-1-X', barcode: '869000000001', price: '2850,5' }] });
    expect(r.status).toBe(200);
    const d = (await editor.get(`/api/products/${pid}/edit`)).body;
    expect(d.product.category).toBeNull(); expect(d.product.brand).toBeNull();
    const v = d.variants.find((x: any) => x.id === v500); expect(v.sku).toBe('EDIT-1-X'); expect(v.barcode).toBe('869000000001'); expect(Number(v.price)).toBeCloseTo(2850.5);
    expect((await getPool().query('SELECT count(*)::int AS n FROM own_price_history WHERE variant_id=$1', [v500])).rows[0].n).toBe(2);
  });

  it('doğrulama hataları Türkçe ve hiçbir şey kaydedilmez (atomik)', async () => {
    const bad = await patch(editor, `/api/products/${pid}`, { name: 'Yeni Ad', variants: [{ id: v500, packQty: 0, packUnit: 'g' }] });
    expect(bad.status).toBe(400); expect(bad.body.message).toContain('Paket miktarı sıfırdan büyük olmalı');
    expect((await patch(editor, `/api/products/${pid}`, { name: '   ' })).body.message).toContain('Ürün adı boş olamaz');
    expect((await patch(editor, `/api/products/${pid}`, { imageUrl: 'javascript:alert(1)' })).status).toBe(400);
    expect((await patch(editor, `/api/products/${pid}`, { variants: [{ id: v500, packUnit: 'litre' }] })).body.message).toContain('Birim');
    const dup = await patch(editor, `/api/products/${pid}`, { name: 'Yeni Ad', variants: [{ id: v1000, sku: 'edit-1-x' }] });
    expect(dup.status).toBe(409); expect(dup.body.message).toContain('SKU');
    expect((await patch(editor, `/api/products/${pid}`, { variants: [{ id: '00000000-0000-0000-0000-000000000000', packQty: 1 }] })).status).toBe(404);
    expect((await editor.get(`/api/products/${pid}/edit`)).body.product.name).toBe('Dana Antrikot Dry Aged');
  });

  it('görsel adresi kaydedilir; ürün listesi (imageUrl) ve ürün detayı (image_url) ekranda göstermek için döner; boş değer görseli kaldırır', async () => {
    const url = 'https://www.ragyu.example/gorsel/antrikot.jpg';
    expect((await patch(editor, `/api/products/${pid}`, { imageUrl: url })).status).toBe(200);
    expect((await editor.get(`/api/products/${pid}`)).body.product.image_url).toBe(url);
    const list = (await editor.get('/api/products').query({ q: 'Antrikot', stock: 'all', pageSize: 100 })).body;
    const row = list.rows.find((r: any) => r.productId === pid); expect(row.imageUrl).toBe(url);
    expect((await patch(editor, `/api/products/${pid}`, { imageUrl: 'ftp://x.example/a.jpg' })).status).toBe(400);
    expect((await patch(editor, `/api/products/${pid}`, { imageUrl: '' })).status).toBe(200);
    expect((await editor.get(`/api/products/${pid}`)).body.product.image_url).toBeNull();
  });

  it('birim türü değişince uyarı döner', async () => {
    const r = await patch(editor, `/api/products/${pid}`, { variants: [{ id: v1000, packQty: 2, packUnit: 'adet' }] });
    expect(r.status).toBe(200); expect(r.body.warnings[0]).toContain('birim türü değişti');
  });

  it('toplu düzenleme: önizleme hiçbir şeyi değiştirmez; onayla uygulanır, her kayıt için denetim yazılır; yetkisiz rol reddedilir', async () => {
    const mk = async (code: string) => { const r = await post(editor, '/api/products', { code, name: 'Toplu ' + code, category: 'Dana', variants: [{ sku: code + '-1', packQty: 1, packUnit: 'kg', price: 100 }] }); return (await editor.get(`/api/products/${r.body.id}/edit`)).body.variants[0].id as string; };
    const ids = [await mk('BLK-1'), await mk('BLK-2')];
    expect((await post(viewer, '/api/products/bulk-edit', { variantIds: ids, changes: { active: false } })).status).toBe(403);
    const prev = await post(editor, '/api/products/bulk-edit', { variantIds: ids, dryRun: true, changes: { packQty: '500', packUnit: 'g', category: 'Kuzu' } });
    expect(prev.status).toBe(201); expect(prev.body).toMatchObject({ applied: false, selectedVariants: 2, productsChanged: 2, variantsChanged: 2 });
    expect(Number((await getPool().query('SELECT pack_qty FROM product_variants WHERE id=$1', [ids[0]])).rows[0].pack_qty)).toBe(1);
    expect((await post(editor, '/api/products/bulk-edit', { variantIds: ids, changes: {} })).body.message).toContain('değişiklik');
    expect((await post(editor, '/api/products/bulk-edit', { variantIds: ids, changes: { packQty: '500' } })).body.message).toContain('birlikte');
    expect((await post(editor, '/api/products/bulk-edit', { variantIds: [], changes: { active: false } })).body.message).toContain('en az bir ürün');
    const r = await post(editor, '/api/products/bulk-edit', { variantIds: ids, changes: { packQty: '500', packUnit: 'g', category: 'Kuzu' } });
    expect(r.body).toMatchObject({ applied: true, productsChanged: 2, variantsChanged: 2 });
    const rows = (await getPool().query('SELECT v.pack_qty, v.pack_unit, p.category FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.id = ANY($1)', [ids])).rows;
    expect(rows.every((x: any) => Number(x.pack_qty) === 500 && x.pack_unit === 'g' && x.category === 'Kuzu')).toBe(true);
    const audit = JSON.stringify((await admin.get('/api/audit').query({ action: 'variant.updated' })).body); expect(audit).toContain(ids[0]); expect(audit).toContain(ids[1]);
    expect((await post(editor, '/api/products/bulk-edit', { variantIds: ['00000000-0000-0000-0000-000000000000'], changes: { active: false } })).status).toBe(404);
  });

  it('gramaj önerisi yalnızca öneridir: panel verisi öneri verir ama hiçbir şey otomatik yazılmaz; şüpheli gramaj filtresi çalışır', async () => {
    const r = await post(editor, '/api/products', { code: 'SUS-1', name: 'Dana Kıyma 500 g', variants: [{ sku: 'SUS-1-1', packQty: 1, packUnit: 'kg', price: 300 }] });
    const d = (await editor.get(`/api/products/${r.body.id}/edit`)).body;
    expect(d.variants[0].pack).toEqual({ suggestion: { qty: '500', unit: 'g' }, issue: 'name_mismatch' });
    expect(Number(d.variants[0].pack_qty)).toBe(1); expect(d.variants[0].pack_unit).toBe('kg');
    const l = (await editor.get('/api/products').query({ q: 'SUS-1', packIssue: '1' })).body;
    expect(l.rows).toHaveLength(1); expect(l.rows[0]).toMatchObject({ packIssue: 'name_mismatch', packSuggestion: { qty: '500', unit: 'g' } });
    expect((await editor.get('/api/products').query({ q: 'SUS-1', packIssue: '1', stock: 'all' })).body.packIssueCount).toBeGreaterThan(0);
  });

  it('düzenleme geçmişi: kim, ne zaman, neyi değiştirdi; yetkisiz rol göremez', async () => {
    const h = (await editor.get(`/api/products/${pid}/history`)).body.rows;
    expect(h.length).toBeGreaterThan(0); expect(h[0]).toHaveProperty('actor'); expect(JSON.stringify(h)).toContain('pack_qty');
    expect((await viewer.get(`/api/products/${pid}/history`)).status).toBe(403);
    expect((await editor.get('/api/products/00000000-0000-0000-0000-000000000000/history')).status).toBe(404);
  });

  it('Excel/CSV gramaj yükleme: önizleme değiştirmez, hata varsa uygulanmaz, onayla uygulanır ve denetlenir', async () => {
    const mkv = async (code: string) => { const r = await post(editor, '/api/products', { code, name: 'Yükle ' + code, variants: [{ sku: code, packQty: 1, packUnit: 'kg', price: 100 }] }); return (await editor.get(`/api/products/${r.body.id}/edit`)).body.variants[0].id as string; };
    const a = await mkv('PCK-1'); const b = await mkv('PCK-2');
    const up = (agent: any, csv: string, apply = false) => agent.post('/api/catalog/pack-import' + (apply ? '?apply=1' : '')).set(H).attach('file', Buffer.from(csv), 'gramaj.csv');
    const good = 'sku;paket_miktari;birim\nPCK-1;500;g\nPCK-2;1,5;kg\n';
    expect((await up(viewer, good)).status).toBe(403);
    const prev = await up(editor, good); expect(prev.status).toBe(201);
    expect(prev.body).toMatchObject({ applied: false, total: 2, willChange: 2, same: 0, errors: 0 });
    expect(Number((await getPool().query('SELECT pack_qty FROM product_variants WHERE id=$1', [a])).rows[0].pack_qty)).toBe(1);
    const bad = 'sku;paket_miktari;birim\nPCK-1;500;g\nYOK-9;1;kg\nPCK-2;-3;kg\n';
    const pv = await up(editor, bad); expect(pv.body.errors).toBe(2);
    const refused = await up(editor, bad, true); expect(refused.status).toBe(400); expect(refused.body.message).toContain('hata');
    expect(Number((await getPool().query('SELECT pack_qty FROM product_variants WHERE id=$1', [a])).rows[0].pack_qty)).toBe(1);
    const ok = await up(editor, good, true); expect(ok.body).toMatchObject({ applied: true, willChange: 2 });
    expect(Number((await getPool().query('SELECT pack_qty FROM product_variants WHERE id=$1', [a])).rows[0].pack_qty)).toBe(500);
    expect((await getPool().query('SELECT pack_unit FROM product_variants WHERE id=$1', [a])).rows[0].pack_unit).toBe('g');
    expect(JSON.stringify((await admin.get('/api/audit').query({ action: 'variant.updated' })).body)).toContain(a);
    expect(b).toBeTruthy();
  });

  it('site adları: kaydedilir, uyuşmazlık/öneri hesabına girer; URL’den türetilen rakip başlık ilk taramada sayfadaki gerçek başlıkla değişir', async () => {
    const real = 'Antrikot Dry Aged Prime Plus, BMS 3-4, Grade Quality A3 (450-500 Gr)';
    const r = await post(editor, '/api/products', { code: 'SN-1', name: 'Özel Seri Antrikot', brand: 'Ragyu', variants: [{ sku: 'SN-1-A', packQty: 500, packUnit: 'g', price: 900 }] });
    expect(r.status).toBe(201); const pid2 = r.body.id;
    const e = await patch(editor, `/api/products/${pid2}`, { siteNames: [`  ${real} `, real.toLowerCase(), '', 'Dry Aged Antrikot'] });
    expect(e.status).toBe(200); expect(e.body.changed).toContain('urun.site_names');
    expect((await editor.get(`/api/products/${pid2}/edit`)).body.product.site_names).toEqual([real, 'Dry Aged Antrikot']);
    expect((await patch(editor, `/api/products/${pid2}`, { siteNames: new Array(21).fill('x') })).status).toBe(400);
    expect((await patch(viewer, `/api/products/${pid2}`, { siteNames: ['x'] })).status).toBe(403);
    const vid = (await editor.get(`/api/products/${pid2}/edit`)).body.variants[0].id;
    pages.set('/ozel-seri-antrikot-500gr', { html: page('450.00', real) });
    const u = await post(editor, `/api/variants/${vid}/urls`, { url: `${base}/ozel-seri-antrikot-500gr` });
    expect(u.status).toBe(201);
    const db = getPool();
    expect((await db.query('SELECT title FROM competitor_products WHERE id=(SELECT competitor_product_id FROM tracked_urls WHERE id=$1)', [u.body.trackedUrlId])).rows[0].title).toBe('ozel seri antrikot 500gr');
    const c = await post(editor, `/api/urls/${u.body.trackedUrlId}/check-now`); expect(c.body.status).toBe('ok');
    expect((await db.query('SELECT title FROM competitor_products WHERE id=(SELECT competitor_product_id FROM tracked_urls WHERE id=$1)', [u.body.trackedUrlId])).rows[0].title).toBe(real);
  });
  it('site adları otomatik: yalnız onaylı eşleşmede taramadaki başlık eklenir; elle girilenler korunur, silinen geri gelmez', async () => {
    const r = await post(editor, '/api/products', { code: 'SN-2', name: 'Oto Ad Antrikot', variants: [{ sku: 'SN-2-A', packQty: 500, packUnit: 'g', price: 900 }] });
    const pid3 = r.body.id; const vid = (await editor.get(`/api/products/${pid3}/edit`)).body.variants[0].id;
    await patch(editor, `/api/products/${pid3}`, { siteNames: ['Elle Girilen Ad'] });
    const t1 = 'Antrikot Otomatik Ad Prime 500 Gr', t2 = 'Antrikot Ikinci Ad 500 Gr';
    pages.set('/oto-ad', { html: page('450.00', t1) });
    const u = await post(editor, `/api/variants/${vid}/urls`, { url: `${base}/oto-ad` });
    const db = getPool(); const names = async () => (await db.query('SELECT site_names, auto_site_names FROM products WHERE id=$1', [pid3])).rows[0];
    // editör onaylayamaz: eşleşme "review" → ad eklenmez
    await post(editor, `/api/urls/${u.body.trackedUrlId}/check-now`);
    expect((await names()).site_names).toEqual(['Elle Girilen Ad']);
    // yönetici onaylar → sonraki taramada eklenir
    expect((await post(admin, `/api/links/${u.body.linkId}/status`, { status: 'approved', note: 'ok' })).status).toBeLessThan(300);
    await post(editor, `/api/urls/${u.body.trackedUrlId}/check-now`); await post(editor, `/api/urls/${u.body.trackedUrlId}/check-now`);
    expect(await names()).toEqual({ site_names: ['Elle Girilen Ad', t1], auto_site_names: [t1] });
    // başlık değişince eski kalır, yeni eklenir
    pages.set('/oto-ad', { html: page('450.00', t2) });
    await post(editor, `/api/urls/${u.body.trackedUrlId}/check-now`);
    expect((await names()).site_names).toEqual(['Elle Girilen Ad', t1, t2]);
    // kullanıcı otomatik adı silerse geri gelmez
    await patch(editor, `/api/products/${pid3}`, { siteNames: ['Elle Girilen Ad', t2] });
    await post(editor, `/api/urls/${u.body.trackedUrlId}/check-now`);
    pages.set('/oto-ad', { html: page('450.00', t1) }); await post(editor, `/api/urls/${u.body.trackedUrlId}/check-now`);
    expect(await names()).toEqual({ site_names: ['Elle Girilen Ad', t2], auto_site_names: [t2] });
  });
  it('toplu onay + eşleşmeyi değiştir: uyuşmazlıklılar atlanır, taşıma onaylı kalır, otomatik ad eski üründen geri alınır', async () => {
    const mk = async (code: string, name: string) => { const r = await post(editor, '/api/products', { code, name, variants: [{ sku: `${code}-A`, packQty: 500, packUnit: 'g', price: 900 }] }); return { pid: r.body.id as string, vid: (await editor.get(`/api/products/${r.body.id}/edit`)).body.variants[0].id as string }; };
    const A = await mk('TB-1', 'Toplu Onay Kiyma'); const B = await mk('TB-2', 'Toplu Onay Dogru Kiyma');
    const title = 'Toplu Onay Kiyma Rakip Adi 500 Gr';
    pages.set('/toplu-1', { html: page('300.00', title) });
    const u = await post(editor, `/api/variants/${A.vid}/urls`, { url: `${base}/toplu-1` });
    await post(editor, `/api/urls/${u.body.trackedUrlId}/check-now`);
    const db = getPool(); const names = async (pid: string) => (await db.query('SELECT site_names, auto_site_names FROM products WHERE id=$1', [pid])).rows[0];
    // editör kendi eklediği eşleşmeyi toplu onayla onaylayamaz
    { const ba = await post(editor, '/api/links/bulk-approve', { ids: [u.body.linkId] }); expect(ba.status).toBe(201); expect(ba.body.approved).toBe(0); }   // editör kendi eklediğini toplu onaylayamaz (atlanır)
    // uyuşmazlık uyarılı kayıt toplu onayda atlanır
    await db.query(`UPDATE product_links SET mismatches='[{"field":"Tür","ours":"a","theirs":"b","severity":"high"}]' WHERE id=$1`, [u.body.linkId]);
    const sk = await post(approver, '/api/links/bulk-approve', { ids: [u.body.linkId] });
    expect(sk.body).toMatchObject({ approved: 0, skippedMismatch: 1 });
    await db.query(`UPDATE product_links SET mismatches='[]' WHERE id=$1`, [u.body.linkId]);
    const ok = await post(approver, '/api/links/bulk-approve', { ids: [u.body.linkId] });
    expect(ok.body).toMatchObject({ approved: 1, skippedMismatch: 0 });
    expect((await db.query(`SELECT count(*)::int n FROM audit_log WHERE entity_id=$1 AND action='link.approved'`, [u.body.linkId])).rows[0].n).toBe(1);
    await post(editor, `/api/urls/${u.body.trackedUrlId}/check-now`); await post(editor, `/api/urls/${u.body.trackedUrlId}/check-now`);
    expect((await names(A.pid)).auto_site_names).toContain(title);
    // yanlış eşleşme: editör taşır → onay yetkisi yok, incelemeye düşer; eski üründen otomatik ad geri alınır
    const mv = await post(editor, `/api/links/${u.body.linkId}/reassign`, { variantId: B.vid });
    expect(mv.body.status).toBe('review');
    expect((await names(A.pid)).site_names).not.toContain(title);
    // yönetici onaylıyı taşırsa onaylı kalır ve yeni ürün adı öğrenir
    await post(admin, `/api/links/${u.body.linkId}/status`, { status: 'approved' });
    const mv2 = await post(admin, `/api/links/${u.body.linkId}/reassign`, { variantId: A.vid });
    expect(mv2.body.status).toBe('approved');
    await post(editor, `/api/urls/${u.body.trackedUrlId}/check-now`);
    expect((await names(A.pid)).auto_site_names).toContain(title);
    const mv3 = await post(admin, `/api/links/${u.body.linkId}/reassign`, { variantId: B.vid });
    expect(mv3.body.status).toBe('approved');
    await post(editor, `/api/urls/${u.body.trackedUrlId}/check-now`);
    expect((await names(A.pid)).site_names).not.toContain(title);
    expect((await names(B.pid)).auto_site_names).toContain(title);
    // geçersiz kılma da adı geri alır
    await post(admin, `/api/links/${u.body.linkId}/status`, { status: 'invalidated', note: 'x' });
    expect((await names(B.pid)).site_names).not.toContain(title);
  });
});

describe('Ragyu fiyatı kendi sitesinden (ragyu.com.tr URL’leri)', () => {
  const ragyuPage = (price: string, title: string, qty = '') => page(price, title, qty ? `<span class="pSatisBirimi">${qty}</span>` : '');
  let vid: string; let pid: string; let ownId: string; let oldOwn: string | undefined;
  const fx = (html: string, status = 200) => async () => ({ status, body: html, finalUrl: '', contentType: 'text/html' });
  beforeAll(() => { oldOwn = process.env.OWN_DOMAINS; process.env.OWN_DOMAINS = 'localhost,ragyu.com.tr'; });
  afterAll(() => { if (oldOwn === undefined) delete process.env.OWN_DOMAINS; else process.env.OWN_DOMAINS = oldOwn; });

  it('CSV’den ürün koduyla eşler; rakip satırları atlar; tekrar yüklemede çoğaltmaz', async () => {
    const r = await post(editor, '/api/products', { code: 'OWN-1', name: 'Kuzu Küşleme', brand: 'Ragyu', variants: [{ sku: 'OWN-1-1KG', packQty: 1, packUnit: 'kg', price: 2750 }] });
    pid = r.body.id; vid = (await editor.get(`/api/products/${pid}`)).body.variants[0].variant.id;
    pages.set('/kuzu-kusleme', { html: ragyuPage('3100,00', 'Kuzu Küşleme') });
    const csv = `ID,Product Code,Product Name,Seller Name,Seller URL\nx,OWN-1,Kuzu,localhost,${base}/kuzu-kusleme\nx,OWN-1,Kuzu,tazedirekt.com,https://www.tazedirekt.com/x\nx,YOK-9,Y,localhost,${base}/y\n`;
    const a = await editor.post('/api/catalog/import-own-urls').set(H).attach('file', Buffer.from(csv), 'u.csv');
    expect(a.status).toBe(201); expect(a.body.created).toBe(1); expect(a.body.skipped).toHaveLength(1); expect(a.body.errors).toHaveLength(1);
    const b = await editor.post('/api/catalog/import-own-urls').set(H).attach('file', Buffer.from(csv), 'u.csv');
    expect(b.body.created).toBe(0);
    ownId = (await editor.get(`/api/products/${pid}`)).body.variants[0].ownUrls[0].id;
    // henüz okunmadı: katalog fiyatı geçerli, uyarı var
    const row = (await editor.get('/api/reports/comparison').query({ q: 'OWN-1' })).body.rows.find((x: any) => x.variantId === vid);
    expect(Number(row.ownPrice)).toBe(2750); expect(row.ownPriceWarning).toMatch(/henüz okunmadı/);
  });

  it('site fiyatı katalog fiyatının yerine geçer; geçmiş korunur; kg bazı ve katalog yeniden yüklemesi ezmez', async () => {
    const r = await post(editor, `/api/own-urls/${ownId}/check-now`);
    expect(r.status, JSON.stringify(r.body)).toBeLessThan(300); expect(r.body.status).toBe('ok'); expect(r.body.priceChanged).toBe(true);
    const row = (await editor.get('/api/reports/comparison').query({ q: 'OWN-1' })).body.rows.find((x: any) => x.variantId === vid);
    expect(Number(row.ownPrice)).toBe(3100); expect(Number(row.ownUnitPrice)).toBe(3100); expect(row.ownPriceSource).toBe('url'); expect(row.ownPriceWarning).toBeNull();
    const d = (await editor.get(`/api/products/${pid}`)).body.variants[0];
    expect(d.ownHistory.map((h: any) => Number(h.price))).toEqual([3100, 2750]);
    // eski katalog dosyasını yeniden yüklemek site fiyatını eski değere çevirmez
    await editor.post('/api/catalog/import').set(H).attach('file', Buffer.from('kod;ad;sku;paket_miktari;birim;fiyat_try\nOWN-1;Kuzu Küşleme;OWN-1-1KG;1;kg;2750\n'), 'k.csv');
    expect(Number((await editor.get(`/api/products/${pid}`)).body.variants[0].variant.price)).toBe(3100);
  });

  it('sayfa gramajı farklıysa varyant paketine ölçeklenir; çoklu adreste en düşük kullanılır', async () => {
    const { runOwnCheck } = await import('@ragyu/core');
    const db = getPool();
    const second = await post(editor, `/api/variants/${vid}/own-urls`, { url: `${base}/kuzu-kusleme-500` });
    expect(second.status).toBeLessThan(300);
    expect((await post(editor, `/api/variants/${vid}/own-urls`, { url: `${base}/kuzu-kusleme-500` })).status).toBe(409);
    const r = await runOwnCheck(db, second.body.id, { fetcher: fx(ragyuPage('1.500,00', 'Kuzu Küşleme 500 g', '500 gr')) });
    expect(r.status).toBe('ok'); expect(r.variantPrice).toBe('3000');          // 1500 TL / 500 g → 3000 TL/kg
    expect(Number((await editor.get(`/api/products/${pid}`)).body.variants[0].variant.price)).toBe(3000); // en düşük
  });

  it('okunamazsa eski fiyat kalır ve uyarı görünür; sıçrama onaya düşer ve onaylanınca uygulanır', async () => {
    const { runOwnCheck } = await import('@ragyu/core'); const db = getPool();
    const get = async () => (await editor.get(`/api/products/${pid}`)).body.variants[0];
    const bad = await runOwnCheck(db, ownId, { fetcher: fx('<html>fiyat yok</html>') });
    expect(bad.status).toBe('error'); expect(Number((await get()).variant.price)).toBe(3000);   // 3100 adresi okunamıyor, diğer adres 3000 veriyor
    const e500 = await runOwnCheck(db, ownId, { fetcher: fx('hata', 503) }); expect(e500.status).toBe('error');
    const row = (await editor.get('/api/reports/comparison').query({ q: 'OWN-1' })).body.rows.find((x: any) => x.variantId === vid);
    expect(row.ownPriceWarning).toMatch(/okunamadı/);
    const jump = await runOwnCheck(db, ownId, { fetcher: fx(ragyuPage('9000,00', 'Kuzu Küşleme')) });
    expect(jump.status).toBe('review'); expect(Number((await get()).variant.price)).toBe(3000);
    expect((await post((await login('izleyici1', 'Yeni-Parola-izleyici19')).a, `/api/own-urls/${ownId}/accept`)).status).toBe(403);
    expect((await post(approver, `/api/own-urls/${ownId}/accept`)).status).toBeLessThan(300);
    expect((await get()).ownUrls.find((o: any) => o.id === ownId).last_price).toBe('9000.0000');
    expect(Number((await get()).variant.price)).toBe(3000);   // diğer adres hâlâ daha düşük
    await patch(editor, `/api/own-urls/${ownId}`, { active: false });
    expect((await get()).ownUrls.find((o: any) => o.id === ownId).active).toBe(false);
  });

  it('worker sırası: zamanı gelen adresleri seçer', async () => {
    const { claimDueOwn } = await import('@ragyu/core'); const db = getPool();
    await db.query('UPDATE own_urls SET next_check_at=now() - interval \'1 minute\' WHERE active');
    expect((await claimDueOwn(db, 10)).length).toBeGreaterThan(0);
    expect(await claimDueOwn(db, 10)).toHaveLength(0);
  });

  it('toplu "şimdi oku": yalnızca yönetici; çift basılınca ikinci iş çıkmaz; ilerleme ve sonuç özeti', async () => {
    const { claimDueOwn, runOwnCheck } = await import('@ragyu/core'); const db = getPool();
    await db.query(`UPDATE own_urls SET next_check_at=now() + interval '2 hours'`);   // sıra boş: hiçbiri zamanı gelmiş değil
    expect((await post((await login('izleyici1', 'Yeni-Parola-izleyici19')).a, '/api/own-urls/check-all')).status).toBe(403);
    const a = await post(admin, '/api/own-urls/check-all');
    expect(a.status, JSON.stringify(a.body)).toBeLessThan(300); expect(a.body.started).toBe(true);
    expect(a.body.status).toMatchObject({ status: 'running', total: 1, done: 0, pending: 1 });
    const b = await post(admin, '/api/own-urls/check-all');                           // çift tıklama
    expect(b.body.started).toBe(false); expect(b.body.status.runId).toBe(a.body.status.runId);
    expect((await db.query('SELECT count(*)::int AS n FROM own_bulk_runs')).rows[0].n).toBe(1);
    const due = await claimDueOwn(db, 50); expect(due).toHaveLength(1);              // hepsi hemen zamanı gelmiş olarak sıraya girdi
    const mid = (await editor.get('/api/own-urls/check-all/status')).body.run; expect(mid.status).toBe('running');
    const r = await runOwnCheck(db, due[0].id, { fetcher: fx('hata', 503) }); expect(r.status).toBe('error');
    const done = (await editor.get('/api/own-urls/check-all/status')).body.run;
    expect(done).toMatchObject({ status: 'done', total: 1, done: 1, ok: 0, error: 1, pending: 0 }); expect(done.problems).toHaveLength(1);
    const c = await post(admin, '/api/own-urls/check-all');                           // bitince yeni toplu okuma başlatılabilir
    expect(c.body.started).toBe(true); expect(c.body.status.runId).not.toBe(a.body.status.runId);
  });

  it('editör: yeni kaynak ve ayar değişikliği yönetici onayına gider; günlük 3 toplu okuma sınırından sonra istek onaya düşer; başka birinin eşleşmesini onaylayabilir', async () => {
    const db = getPool();
    const c = await post(editor, '/api/sources', { name: 'Onaylı Kaynak', domain: 'onayli-kaynak.test' });
    expect(c.status, JSON.stringify(c.body)).toBeLessThan(300); expect(c.body.pendingApproval).toBe(true);
    expect((await db.query(`SELECT 1 FROM sources WHERE domain='onayli-kaynak.test'`)).rowCount).toBe(0);
    expect((await post(editor, `/api/approvals/${c.body.requestId}/approve`)).status).toBe(403);          // editör kendi isteğini onaylayamaz
    expect((await (await login('izleyici1', 'Yeni-Parola-izleyici19')).a.get('/api/approvals')).body.rows).toHaveLength(0);
    expect((await editor.get('/api/approvals')).body.rows.some((r: any) => r.id === c.body.requestId)).toBe(true);
    const ok = await post(admin, `/api/approvals/${c.body.requestId}/approve`); expect(ok.status, JSON.stringify(ok.body)).toBeLessThan(300);
    const sid = (await db.query(`SELECT id FROM sources WHERE domain='onayli-kaynak.test'`)).rows[0].id;
    expect((await post(admin, `/api/approvals/${c.body.requestId}/approve`)).status).toBe(404);          // ikinci karar yok
    const u = await patch(editor, `/api/sources/${sid}`, { name: 'Yeni Ad', checkIntervalMinutes: 120 }); expect(u.body.pendingApproval).toBe(true);
    expect((await db.query('SELECT name FROM sources WHERE id=$1', [sid])).rows[0].name).toBe('Onaylı Kaynak');
    const rej = await post(admin, `/api/approvals/${u.body.requestId}/reject`, { note: 'gerek yok' }); expect(rej.status).toBe(201);
    expect((await db.query('SELECT name FROM sources WHERE id=$1', [sid])).rows[0].name).toBe('Onaylı Kaynak');
    const u2 = await patch(editor, `/api/sources/${sid}`, { name: 'Yeni Ad', checkIntervalMinutes: 120 });
    await post(admin, `/api/approvals/${u2.body.requestId}/approve`);
    expect((await db.query('SELECT name, check_interval_minutes AS m FROM sources WHERE id=$1', [sid])).rows[0]).toEqual({ name: 'Yeni Ad', m: 120 });
    // günlük sınır: bugün 3 başlatma yapılmış sayılır → 4.sü onaya düşer
    const eid = (await db.query(`SELECT id FROM users WHERE username='editor1'`)).rows[0].id;
    await db.query(`DELETE FROM own_bulk_runs`); await db.query(`UPDATE own_urls SET next_check_at=now() + interval '2 hours'`);
    for (let i = 0; i < 3; i++) await db.query(`INSERT INTO audit_log(org_id,actor_id,actor_name,action) SELECT org_id,$1,'editor1','own_url.check_all' FROM users WHERE id=$1`, [eid]);
    const lim = await post(editor, '/api/own-urls/check-all'); expect(lim.body).toMatchObject({ pendingApproval: true, limitReached: true, started: false });
    expect((await db.query('SELECT count(*)::int AS n FROM own_bulk_runs')).rows[0].n).toBe(0);
    const run = await post(admin, `/api/approvals/${lim.body.requestId}/approve`); expect(run.body.result.started).toBe(true);
    expect((await db.query('SELECT count(*)::int AS n FROM own_bulk_runs')).rows[0].n).toBe(1);
    // başkasının (yönetici) eklediği eşleşmeyi editör onaylayabilir
    const cp = (await db.query(`SELECT c.id FROM competitor_products c WHERE NOT EXISTS (SELECT 1 FROM product_links l WHERE l.competitor_product_id=c.id AND l.variant_id=$1) LIMIT 1`, [variantId])).rows[0];
    if (cp) {
      const l = await post(admin, '/api/links', { variantId, competitorProductId: cp.id }); expect(l.status).toBe(201);
      expect((await post(editor, `/api/links/${l.body.id}/status`, { status: 'approved', note: 'kontrol edildi' })).status).toBe(201);
    }
  });
});

describe('Genel özet raporu', () => {
  it('oturumlu okur; envanter, 7 günlük hareket ve veri sağlığı sayaçları gelir; Excel yok, PDF izinli listede', async () => {
    const v = (await login('yonetici', 'Guclu-Parola-12')).a;
    const r = await v.get('/api/reports/overview'); expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.inventory.products).toBe(r.body.rows.length);
    expect(r.body.movers).toMatchObject({ windowDays: 7 }); expect(Array.isArray(r.body.movers.sources)).toBe(true);
    expect(r.body.movers.changed).toBe(r.body.movers.up + r.body.movers.down);
    expect(Object.keys(r.body.health)).toEqual(expect.arrayContaining(['pendingLinks', 'failedUrls', 'ownFailed', 'ownReview', 'staleSources', 'approxProducts', 'noOfferProducts']));
    expect(r.body.health.noOfferProducts).toBe(r.body.rows.filter((x: any) => x.position.key === 'none').length);
    // konsolide bölümler: beş raporun verisi aynı yanıtta; satıcı seçilmezse en çok eşleşmesi olan rakip kullanılır
    expect(Object.keys(r.body)).toEqual(expect.arrayContaining(['cheapest', 'sellers', 'summary', 'weekly']));
    expect(r.body.cheapest.rows).toHaveLength(r.body.rows.length); expect(r.body.summary.total).toBe(r.body.rows.length);
    expect(r.body.sellerDefaulted).toBe(true); expect(r.body.weekly.meta.from).toBeTruthy();
    if (r.body.summary.sources.length) {
      expect(r.body.sellers).toHaveLength(1); expect(r.body.sellers[0].sourceId).toBe(r.body.summary.sources[0].sourceId);
      const ids = r.body.summary.sources.map((x: any) => x.sourceId);
      const r2 = await v.get('/api/reports/overview').query({ sellerSourceIds: ids.join(',') }); expect(r2.body.sellerDefaulted).toBe(false);
      expect(r2.body.sellers.map((x: any) => x.sourceId)).toEqual(ids);
      const last = ids[ids.length - 1]; const r3 = await v.get('/api/reports/overview').query({ sellerSourceIds: `${last},yok-boyle-bir-id` });
      expect(r3.body.sellers.map((x: any) => x.sourceId)).toEqual([last]); expect(r3.body.sellerDefaulted).toBe(false);
    }
    const r4 = await v.get('/api/reports/overview').query({ sellerSourceIds: 'yok-boyle-bir-id' }); expect(r4.body.sellerDefaulted).toBe(true);
    expect((await v.get('/api/reports/overview').query({ from: 'gecersiz' })).status).toBe(400);
    expect((await v.get('/api/reports/overview').query({ format: 'xlsx' })).status).toBe(400);
    expect((await agent().get('/api/reports/overview')).status).toBe(401);
  });
});

describe('Isı haritası, kategori raporu ve CSV/Excel dışa aktarma', () => {
  const bin = (res: any, cb: any) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); };
  const vids: Record<string, string> = {}; let A: any; let E: any; let AP: any; let V: any; // önceki testler oturumları kapatmış olabilir: bu blok kendi oturumlarını açar
  it('hazırlık: yeni oturumlar', async () => {
    A = (await login('yonetici', 'Guclu-Parola-12')).a;
    const mkUser = async (username: string, role: string) => { const r = await post(A, '/api/users', { username, displayName: username, role }); expect(r.status).toBe(201); const x = await login(username, r.body.temporaryPassword); expect((await post(x.a, '/api/auth/password', { currentPassword: r.body.temporaryPassword, newPassword: 'Yeni-Parola-' + username + '7' })).status).toBe(201); return (await login(username, 'Yeni-Parola-' + username + '7')).a; };
    E = await mkUser('isi-editor', 'editor'); AP = await mkUser('isi-onay', 'approver'); V = await mkUser('isi-izleyici', 'viewer');
  });

  it('hazırlık: iki ürün rakip teklifiyle (biri pahalı, biri ucuz), üçüncüsü tekliften yoksun; formül başlıklı ürün', async () => {
    const mk = async (code: string, name: string, price: number, rival: string | null, rivalPrice = '1000.00') => {
      const r = await post(E, '/api/products', { code, name, category: 'ISI-KAT', variants: [{ sku: code, packQty: 1, packUnit: 'kg', price }] }); expect(r.status).toBe(201);
      const v = (await E.get(`/api/products/${r.body.id}`)).body.variants[0].variant.id; vids[code] = v;
      if (rival) { pages.set(`/${rival}`, { html: page(rivalPrice, `Rakip ${rival} 1 kg`) }); const u = await post(E, `/api/variants/${v}/urls`, { url: `${base}/${rival}`, title: `Rakip ${rival} 1 kg` }); expect(u.status).toBe(201);
        expect((await post(E, `/api/urls/${u.body.trackedUrlId}/check-now`)).body.status).toBe('ok'); expect((await post(AP, `/api/links/${u.body.linkId}/status`, { status: 'approved', note: 'Isı haritası testi' })).status).toBe(201); }
    };
    await mk('ISI-1', 'Isı Ürünü Pahalı', 1100, 'isi-a'); await mk('ISI-2', 'Isı Ürünü Ucuz', 800, 'isi-b'); await mk('ISI-3', '=SUM(1+1)', 500, null);
  });

  it('ısı haritası: fark = (Ragyu − rakip) ÷ rakip; teklifsiz ürün haritaya girmez; kaynak ortalaması hesaplanır', async () => {
    const r = (await V.get('/api/reports/heatmap').query({ category: 'ISI-KAT' })).body;
    expect(r.total).toBe(3); expect(r.skipped).toBe(1); expect(r.rows).toHaveLength(2); expect(r.sources).toHaveLength(1);
    const sid = r.sources[0].sourceId; const by = (c: string) => r.rows.find((x: any) => x.code === c);
    expect(by('ISI-1').cells[sid]).toEqual({ unitPrice: '1000', diffPct: '10' }); expect(by('ISI-2').cells[sid]).toEqual({ unitPrice: '1000', diffPct: '-20' });
    expect(r.sources[0]).toMatchObject({ n: 2, avgDiffPct: '-5', ragyuPricier: 1, ragyuCheaper: 1 });
    expect(r.rows.map((x: any) => x.code)).toEqual(['ISI-1', 'ISI-2']); // en pahalı üstte
    expect((await agent().get('/api/reports/heatmap')).status).toBe(401);
  });

  it('kategori raporu: ürün bazlı farkların ortalaması, dağılım ve rakip bazında fark; kıyassız ürün ortalamaya girmez', async () => {
    const r = (await V.get('/api/reports/categories').query({ category: 'ISI-KAT' })).body;
    expect(r.categories).toHaveLength(1);
    expect(r.categories[0]).toMatchObject({ name: 'ISI-KAT', products: 3, compared: 2, pricier: 1, cheaper: 1, none: 1, avgDiffPct: '-5', avgDiffMinPct: '-5' });
    expect(r.categories[0].sources[0]).toMatchObject({ n: 2, avgDiffPct: '-5' });
    expect(r.overall).toMatchObject({ products: 3, compared: 2 });
    const all = (await V.get('/api/reports/categories')).body; expect(all.categories.some((c: any) => c.name === 'ISI-KAT')).toBe(true);
  });

  it('Excel ve CSV: ısı haritası ve kategori raporu indirilir; CSV Türkçe Excel için ; ayırıcılı ve formül enjeksiyonuna karşı korumalı', async () => {
    for (const name of ['heatmap', 'categories', 'comparison']) {
      const xl = await V.get(`/api/reports/${name}`).query({ category: 'ISI-KAT', format: 'xlsx' }).buffer().parse(bin);
      expect(xl.status, name).toBe(200); expect(xl.headers['content-type']).toContain('spreadsheetml'); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(xl.body); expect(wb.worksheets[0].rowCount).toBeGreaterThan(4);
    }
    const csv = await V.get('/api/reports/comparison').query({ category: 'ISI-KAT', format: 'csv' }).buffer().parse(bin);
    expect(csv.headers['content-type']).toContain('text/csv'); expect(csv.headers['content-disposition']).toContain('.csv');
    const text = (csv.body as Buffer).toString('utf8'); expect(text.charCodeAt(0)).toBe(0xfeff); expect(text).toContain('Ürün kodu;Ürün;Kategori');
    expect(text).toContain("'=SUM(1+1)"); expect(text).not.toMatch(/;=SUM/);
    const hm = ((await V.get('/api/reports/heatmap').query({ category: 'ISI-KAT', format: 'csv' }).buffer().parse(bin)).body as Buffer).toString('utf8');
    expect(hm).toMatch(/ISI-1;Isı Ürünü Pahalı;ISI-KAT;1 kg;1100;1000;10\r?\n/); expect(hm).toMatch(/ISI-2;Isı Ürünü Ucuz;ISI-KAT;1 kg;800;1000;-20\r?\n/);
    expect((await V.get('/api/reports/overview').query({ format: 'csv' })).status).toBe(400);
  });

  it('diğer tablolar: eşleşmeler, kaynaklar, günlük liste, fiyat değişimleri Excel/CSV; denetim yalnızca yetkiliye; bilinmeyen tablo 404; indirme denetime yazılır', async () => {
    for (const [t, q] of [['links', { tab: 'done' }], ['links', { tab: 'pending' }], ['unmatched-ragyu', {}], ['unmatched-rakip', {}], ['sources', {}], ['failing-urls', {}], ['passive-urls', {}], ['worklist', {}], ['price-changes', { hours: '720' }]] as const) {
      const csv = await V.get(`/api/export/${t}`).query({ ...q, format: 'csv' }).buffer().parse(bin); expect(csv.status, t).toBe(200); expect((csv.body as Buffer).toString('utf8').charCodeAt(0)).toBe(0xfeff);
      const xl = await V.get(`/api/export/${t}`).query(q).buffer().parse(bin); expect(xl.status, t).toBe(200); expect(xl.headers['content-type']).toContain('spreadsheetml');
    }
    const done = ((await V.get('/api/export/links').query({ tab: 'done', format: 'csv' }).buffer().parse(bin)).body as Buffer).toString('utf8'); expect(done).toContain('Ragyu ürünü;'); expect(done).toContain('Onaylandı');
    expect((await V.get('/api/export/audit')).status).toBe(403); expect((await V.get('/api/export/yok-boyle')).status).toBe(404); expect((await agent().get('/api/export/sources')).status).toBe(401);
    expect((await A.get('/api/export/audit').query({ format: 'csv' })).status).toBe(200);
    expect(Number((await getPool().query(`SELECT count(*) n FROM audit_log WHERE action='table.exported'`)).rows[0].n)).toBeGreaterThan(5);
  });
});

describe('Not, etiket ve yeni ürün keşfi', () => {
  let A: any; let E: any; let E2: any; let V: any; let pid: string; let sid: string;
  it('hazırlık: oturumlar, ürün ve kaynak', async () => {
    A = (await login('yonetici', 'Guclu-Parola-12')).a;
    const mk = async (username: string, role: string) => { const r = await post(A, '/api/users', { username, displayName: username, role }); expect(r.status).toBe(201); const x = await login(username, r.body.temporaryPassword); await post(x.a, '/api/auth/password', { currentPassword: r.body.temporaryPassword, newPassword: 'Yeni-Parola-' + username + '7' }); return (await login(username, 'Yeni-Parola-' + username + '7')).a; };
    E = await mk('not-editor', 'editor'); E2 = await mk('not-editor2', 'editor'); V = await mk('not-izleyici', 'viewer');
    const pr = await post(E, '/api/products', { code: 'NOT-1', name: 'Not Deneme Ürünü', category: 'NOT-KAT', variants: [{ sku: 'NOT-1', packQty: 1, packUnit: 'kg', price: 100 }] }); expect(pr.status).toBe(201); pid = pr.body.id;
    sid = (await E.get('/api/sources')).body.sources[0].id;
  });

  it('etiket: ekle, büyük/küçük harf tekilleştirilir, listede ve filtrede görünür; kaldırılınca etiket temizlenir; yetki ve doğrulama', async () => {
    expect((await E.put(`/api/annotations/product/${pid}/tags`).set(H).send({ tags: ['Önemli', 'önemli', 'Kampanya'] })).body.tags).toEqual(['Önemli', 'Kampanya']);
    expect((await E.put(`/api/annotations/source/${sid}/tags`).set(H).send({ tags: ['Pahalı rakip'] })).status).toBe(200);
    const list = (await V.get('/api/products').query({ tag: 'önemli', pageSize: 200 })).body; expect(list.rows.map((r: any) => r.code)).toEqual(['NOT-1']); expect(list.rows[0].tags).toEqual(['Kampanya', 'Önemli']);
    expect((await V.get('/api/products').query({ tag: 'olmayan' })).body.total).toBe(0);
    expect((await V.get('/api/sources')).body.sources.find((s: any) => s.id === sid).tags).toEqual(['Pahalı rakip']);
    const tags = (await V.get('/api/tags')).body; expect(tags.find((t: any) => t.name === 'Önemli')).toMatchObject({ product_count: 1, source_count: 0 });
    expect((await V.put(`/api/annotations/product/${pid}/tags`).set(H).send({ tags: ['x'] })).status).toBe(403);
    expect((await E.put(`/api/annotations/product/${pid}/tags`).set(H).send({ tags: Array.from({ length: 21 }, (_, i) => 't' + i) })).status).toBe(400);
    expect((await E.put(`/api/annotations/kedi/${pid}/tags`).set(H).send({ tags: [] })).status).toBe(404);
    await E.put(`/api/annotations/product/${pid}/tags`).set(H).send({ tags: [] });
    expect((await V.get('/api/tags')).body.find((t: any) => t.name === 'Önemli')).toBeUndefined();
  });

  it('not: yazma yetkisi, boş not reddi, yalnızca yazan veya yönetici siler; denetime yazılır', async () => {
    const n = await post(E, `/api/annotations/product/${pid}/notes`, { body: 'Rakip kampanya yapıyor.' }); expect(n.status).toBe(201);
    expect((await post(E, `/api/annotations/product/${pid}/notes`, { body: '   ' })).status).toBe(400);
    expect((await post(V, `/api/annotations/product/${pid}/notes`, { body: 'x' })).status).toBe(403);
    const got = (await V.get(`/api/annotations/product/${pid}`)).body; expect(got.notes).toHaveLength(1); expect(got.notes[0]).toMatchObject({ body: 'Rakip kampanya yapıyor.', created_by_name: 'not-editor', canDelete: false });
    expect((await V.get('/api/products').query({ q: 'NOT-1' })).body.rows[0].noteCount).toBe(1);
    expect((await E2.delete(`/api/notes/${n.body.id}`).set(H)).status).toBe(403);
    expect((await A.delete(`/api/notes/${n.body.id}`).set(H)).status).toBe(200);
    expect((await V.get(`/api/annotations/product/${pid}`)).body.notes).toHaveLength(0);
    expect(Number((await getPool().query(`SELECT count(*) n FROM audit_log WHERE action IN ('note.added','note.deleted','tags.set')`)).rows[0].n)).toBeGreaterThanOrEqual(4);
  });

  it('yeni ürün keşfi: bağlanmamış rakip ürünü öneriyle listelenir; yok say/geri al; eşleştirilince listeden kalkar; yetkiler', async () => {
    const cp = await post(E, '/api/competitor-products', { sourceId: sid, title: 'Not Deneme Ürünü 1 kg' }); expect(cp.status).toBe(201); const cid = cp.body.id;
    const d = (await V.get('/api/discovery')).body; const it1 = d.items.find((x: any) => x.id === cid);
    expect(it1).toBeTruthy(); expect(it1.isNew).toBe(true); expect(d.newCount).toBeGreaterThan(0); expect(it1.suggestions[0]).toMatchObject({ productName: 'Not Deneme Ürünü' }); expect(it1.suggestions[0].score).toBeGreaterThan(50);
    expect((await post(V, `/api/discovery/${cid}/dismiss`, {})).status).toBe(403);
    expect((await post(E, `/api/discovery/${cid}/dismiss`, {})).status).toBe(201);
    expect((await V.get('/api/discovery')).body.items.some((x: any) => x.id === cid)).toBe(false);
    expect((await V.get('/api/discovery').query({ dismissed: '1' })).body.items.find((x: any) => x.id === cid).dismissed).toBe(true);
    expect((await post(E, `/api/discovery/${cid}/dismiss`, { dismissed: false })).status).toBe(201);
    expect((await V.get('/api/discovery').query({ days: '7' })).body.items.some((x: any) => x.id === cid)).toBe(true);
    const v = (await E.get(`/api/products/${pid}`)).body.variants[0].variant.id;
    expect((await post(E, '/api/links', { variantId: v, competitorProductId: cid })).status).toBe(201);
    expect((await V.get('/api/discovery')).body.items.some((x: any) => x.id === cid)).toBe(false); // onay bekleyen eşleşme açıldı
    expect((await post(E, '/api/discovery/00000000-0000-0000-0000-000000000000/dismiss', {})).status).toBe(404);
    expect((await V.get('/api/export/discovery').query({ format: 'csv' })).status).toBe(200);
    expect((await agent().get('/api/discovery')).status).toBe(401);
  });
});
