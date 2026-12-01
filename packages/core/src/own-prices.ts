import type { Pool } from 'pg';
import Decimal from 'decimal.js';
import { safeFetch, FetchResult, UrlBlockedError, validateUrlSyntax, probeImage, ImageProbe } from './ssrf';
import { getAdapter, Extracted } from './extract';
import { adapterKeyForHost } from './adapters/sites';
import { pickRagyuVariant } from './adapters/ragyu';
import { toBase } from './units';
import { tx } from './db';

/**
 * Ragyu'nun KENDİ ürün sayfalarından güncel satış fiyatı okuma.
 * Katalog dosyasındaki fiyatlar eskiyebilir; sitedeki fiyat geçerli kabul edilir. Okuma başarısızsa ESKİ FİYAT KALIR,
 * adreste hata/uyarı durumu işaretlenir (arayüzde görünür). Fiyat geçmişi (own_price_history) her değişiklikte korunur.
 */
export type OwnFetcher = (url: string) => Promise<FetchResult>;
export interface OwnCheckOptions {
  fetcher?: OwnFetcher; userId?: string | null; now?: () => Date;
  /** true: ürünün dolu görseli de sayfadakiyle değiştirilir (varsayılan: yalnızca boş görseller doldurulur). */
  refreshImages?: boolean;
  /** Görsel adresi doğrulayıcı (testlerde ağsız çalışmak için). */
  imageProbe?: (url: string) => Promise<ImageProbe>;
}
export type OwnImageResult = 'added' | 'updated' | 'kept' | 'none' | 'invalid';
export interface OwnCheckResult {
  id: string; status: 'ok' | 'review' | 'error'; error?: string; message?: string; checkedAt: string;
  pagePrice?: string | null; variantPrice?: string | null; applied?: boolean; priceChanged?: boolean; httpStatus?: number; qtyNote?: string;
  /** Aralıklı gramaj: fiyat adet fiyatıdır, kg karşılığı orta değerden TAHMİN edildi. priceMin/priceMax aralığın uçlarına göre paket fiyatı. */
  qtyApprox?: boolean; priceMin?: string; priceMax?: string;
  /** Sayfadan görsel çekme sonucu: eklendi / güncellendi / mevcut görsel korundu / sayfada görsel yok / görsel geçersiz. */
  image?: OwnImageResult; imageNote?: string;
}

export const OWN_JUMP_THRESHOLD = () => new Decimal(process.env.OWN_PRICE_JUMP_THRESHOLD ?? '0.5');
export const OWN_CHECK_MINUTES = () => Number(process.env.OWN_CHECK_INTERVAL_MINUTES ?? 120);
export const ownDomains = () => (process.env.OWN_DOMAINS ?? 'ragyu.com.tr').split(',').map((d) => d.trim().toLowerCase()).filter(Boolean);
const round2 = (d: Decimal) => d.toDecimalPlaces(2);

async function alert(db: Pool, orgId: string, type: string, refId: string, message: string, severity = 'warning') {
  await db.query(
    `INSERT INTO alerts(org_id,type,severity,ref_type,ref_id,message) VALUES ($1,$2,$3,'own_url',$4,$5)
     ON CONFLICT (org_id,type,ref_id) WHERE status='open' DO UPDATE SET message=EXCLUDED.message`, [orgId, type, severity, refId, message]);
}
async function resolve(db: Pool, type: string, refId: string) {
  await db.query(`UPDATE alerts SET status='resolved', resolved_at=now() WHERE type=$1 AND ref_id=$2 AND status='open'`, [type, refId]);
}

/**
 * Sayfadan okunan görseli ürüne yazar. Kurallar: elle girilmiş/içe aktarılmış görsel EZİLMEZ (yalnızca boş görsel doldurulur),
 * `force` ile (yönetici "görselleri sayfadan yenile") dolu görsel de değişir. Adres önce doğrulanır (https, görsel içerik tipi, boyut).
 * Görsel hatası fiyat okumasını asla bozmaz. Görsel adresi olduğu gibi saklanır (arayüz dış adresten gösterir, sunucuya indirilmez).
 */
export async function syncOwnImage(db: Pool, o: { id: string; variant_id: string }, candidate: string | null | undefined, opts: { force?: boolean; probe?: (u: string) => Promise<ImageProbe> } = {}): Promise<{ result: OwnImageResult; note?: string }> {
  let out: { result: OwnImageResult; note?: string } = { result: 'none' };
  try {
    const url = (candidate ?? '').trim();
    if (!url) out = { result: 'none' };
    else if (url.length > 2000 || !/^https:\/\//i.test(url)) out = { result: 'invalid', note: 'Görsel adresi https değil ya da çok uzun.' };
    else {
      const p = (await db.query('SELECT p.id, p.image_url FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.id=$1', [o.variant_id])).rows[0];
      const cur = String(p?.image_url ?? '').trim();
      if (!p) out = { result: 'none' };
      else if (cur === url) out = { result: 'kept' };
      else if (cur && !opts.force) out = { result: 'kept' };
      else {
        const pr = await (opts.probe ?? ((u) => probeImage(u)))(url);
        if (!pr.ok) out = { result: 'invalid', note: pr.reason };
        else {
          await db.query('UPDATE products SET image_url=$2, updated_at=now() WHERE id=$1', [p.id, url]);
          out = { result: cur ? 'updated' : 'added' };
        }
      }
    }
  } catch (e: any) { out = { result: 'invalid', note: `Görsel işlenemedi: ${e.message ?? e}` }; }
  await db.query('UPDATE own_urls SET image_result=$2, image_note=$3 WHERE id=$1', [o.id, out.result, out.note ?? null]).catch(() => undefined);
  return out;
}

/** Sayfadaki fiyatı varyantın paketine çevirir: sayfa gramajı biliniyorsa kg/l bazında ölçeklenir, yoksa sayfa fiyatı o paketin fiyatı sayılır. */
export function toVariantPrice(pagePrice: Decimal.Value, page: { qty?: string | null; unit?: string | null }, variant: { qty: Decimal.Value; unit: string }): { price: Decimal; note: string | null } {
  const sale = new Decimal(pagePrice);
  const pb = page.qty && page.unit ? toBase(page.qty, page.unit) : null;
  const vb = toBase(variant.qty, variant.unit);
  if (!pb || !vb) return { price: round2(sale), note: pb ? null : 'sayfada gramaj yok; sayfa fiyatı paket fiyatı sayıldı' };
  if (pb.unit !== vb.unit) return { price: round2(sale), note: 'sayfa ve varyant birim türü farklı; sayfa fiyatı paket fiyatı sayıldı' };
  if (pb.qty.eq(vb.qty)) return { price: round2(sale), note: null };
  return { price: round2(sale.div(pb.qty).mul(vb.qty)), note: `sayfa ${page.qty} ${page.unit}; fiyat varyant gramajına (${variant.qty} ${variant.unit}) göre ölçeklendi` };
}

/** Varyantın geçerli fiyatını, başarılı okunan adreslerin en düşüğü olarak günceller (geçmiş korunur). */
export async function applyOwnPrice(db: Pool, variantId: string, ownUrlId?: string): Promise<{ price: string | null; changed: boolean }> {
  const v = (await db.query('SELECT org_id, price FROM product_variants WHERE id=$1', [variantId])).rows[0];
  const best = (await db.query(
    `SELECT id, last_price, qty_approx FROM own_urls WHERE variant_id=$1 AND active AND last_status='ok' AND last_price IS NOT NULL ORDER BY last_price, created_at LIMIT 1`, [variantId])).rows[0];
  if (!v || !best) return { price: v?.price ?? null, changed: false };
  const changed = v.price === null || !new Decimal(v.price).eq(best.last_price);
  await tx(db, async (c) => {
    await c.query(`UPDATE product_variants SET price=$2, price_source='url', price_approx=$4, price_checked_at=now(), updated_at=CASE WHEN $3 THEN now() ELSE updated_at END WHERE id=$1`, [variantId, new Decimal(best.last_price).toString(), changed, !!best.qty_approx]);
    if (changed) await c.query(`INSERT INTO own_price_history(org_id,variant_id,price,source,own_url_id) VALUES ($1,$2,$3,'url',$4)`, [v.org_id, variantId, new Decimal(best.last_price).toString(), ownUrlId ?? best.id]);
  });
  return { price: new Decimal(best.last_price).toString(), changed };
}

export async function runOwnCheck(db: Pool, ownUrlId: string, opts: OwnCheckOptions = {}): Promise<OwnCheckResult> {
  const now = opts.now ?? (() => new Date());
  const { rows } = await db.query(
    `SELECT o.*, v.pack_qty, v.pack_unit, v.price AS variant_price, v.sku FROM own_urls o JOIN product_variants v ON v.id=o.variant_id WHERE o.id=$1`, [ownUrlId]);
  if (!rows.length) throw new Error('Ragyu URL’si bulunamadı');
  const o = rows[0]; const at = now(); const interval = String(OWN_CHECK_MINUTES());
  await db.query('UPDATE own_urls SET last_attempt_at=now() WHERE id=$1', [o.id]);

  const fail = async (message: string, httpStatus?: number): Promise<OwnCheckResult> => {
    const failures = (o.consecutive_failures ?? 0) + 1;
    const backoff = Math.min(OWN_CHECK_MINUTES(), 15 * 2 ** Math.min(failures - 1, 6));
    await db.query(`UPDATE own_urls SET last_status='error', last_error=$2, consecutive_failures=$3, last_checked_at=now(), next_check_at=now() + ($4 || ' minutes')::interval WHERE id=$1`, [o.id, message, failures, String(backoff)]);
    await alert(db, o.org_id, 'own_price_failing', o.id, `Ragyu sitesinden fiyat okunamadı (${o.sku}): ${message} Eski fiyat korunuyor.`, failures >= 3 ? 'critical' : 'warning');
    return { id: o.id, status: 'error', error: message, checkedAt: at.toISOString(), httpStatus, applied: false };
  };

  let res: FetchResult;
  try { res = await (opts.fetcher ?? ((u) => safeFetch(u)))(o.url); }
  catch (e: any) { return fail(e instanceof UrlBlockedError ? `URL engellendi: ${e.message}` : `İstek başarısız: ${e.message ?? e}`); }
  if (res.status < 200 || res.status >= 300) {
    return fail(`Sunucu ${res.status} durum kodu döndürdü.${res.status === 404 || res.status === 410 ? ' Sayfa bulunamadı: ürün kaldırılmış veya adres değişmiş olabilir.' : ''}`, res.status);
  }
  let host = ''; try { host = new URL(o.url).hostname; } catch { /* yoksay */ }
  const adapter = getAdapter(adapterKeyForHost(host));
  let ex: Extracted;
  try { ex = adapter.extract(res.body, o.extraction ?? {}); } catch (e: any) { return fail(`Sayfa ayrıştırılamadı: ${e.message}`, res.status); }
  // Çok gramajlı sayfa (ör. 500 g / 1 kg, tek adres): ürünün paketine uyan gramajın fiyatı alınır; asla ilk görünen fiyat değil.
  let groupNote: string | null = null;
  if (ex.variants) {
    if (!ex.variants.length) return fail('Sayfada gramaj seçenekleri var ama hiçbirinde fiyat yok.', res.status);
    const pick = pickRagyuVariant(ex.variants, { qty: o.pack_qty, unit: o.pack_unit });
    if (!pick) return fail(`Gramaj seçeneklerinin hiçbiri ölçülemedi (${ex.variants.map((v) => v.name).join(', ')}); bu ürün için fiyat okunamıyor, eski fiyat korunuyor.`, res.status);
    ex = { ...ex, salePrice: pick.price, packQty: pick.qty, packUnit: pick.unit, inStock: pick.inStock, qtyApprox: pick.approx, qtyRange: pick.range };
    groupNote = `sayfadaki "${pick.name}" seçeneği okundu`;
  }
  const page = ex.salePrice ? new Decimal(ex.salePrice) : null;
  if (!page || page.lte(0)) return fail('Sayfada fiyat bulunamadı; sayfa yapısı değişmiş olabilir.', res.status);
  // Görsel: fiyat okuması başarılı olan sayfadan; toplu okumada "yenile" seçildiyse dolu görseller de değişir.
  const bulkRefresh = o.bulk_run_id ? !!(await db.query(`SELECT 1 FROM own_bulk_runs WHERE id=$1 AND status='running' AND refresh_images`, [o.bulk_run_id])).rows[0] : false;
  const img = await syncOwnImage(db, o, ex.imageUrl, { force: opts.refreshImages || bulkRefresh, probe: opts.imageProbe });
  const imgOut = { image: img.result, imageNote: img.note };
  if (ex.inStock === false) { /* stokta olmayan ürünün de fiyatı geçerli kalır; yalnızca bilgi olarak saklanır */ }

  const conv = toVariantPrice(page, { qty: ex.packQty, unit: ex.packUnit }, { qty: o.pack_qty, unit: o.pack_unit });
  if (groupNote) conv.note = conv.note ? `${groupNote}; ${conv.note}` : groupNote;
  const common = [o.id, ex.title, page.toString(), ex.packQty ?? null, ex.packUnit ?? null, ex.inStock];
  // Aralıklı gramaj ("450-650 gr", adet fiyatı): paket fiyatı aralığın iki ucundan da hesaplanır; asıl değer orta değerdir ve TAHMİNİ'dir.
  const approx = !!ex.qtyApprox && !!ex.qtyRange;
  let priceMin: Decimal | null = null, priceMax: Decimal | null = null;
  if (approx) {
    const unit = ex.packUnit!;
    priceMin = toVariantPrice(page, { qty: ex.qtyRange!.max, unit }, { qty: o.pack_qty, unit: o.pack_unit }).price;   // ağır adet → düşük kg fiyatı
    priceMax = toVariantPrice(page, { qty: ex.qtyRange!.min, unit }, { qty: o.pack_qty, unit: o.pack_unit }).price;
    conv.note = `aralıklı gramaj (${ex.qtyRange!.label}), fiyat bir adedin fiyatı: kg fiyatı orta değerden tahmin edildi (${priceMin}–${priceMax} TL/kg aralığı)${conv.note ? `; ${conv.note}` : ''}`;
  }
  const cur = o.variant_price ? new Decimal(o.variant_price) : null;
  // Sıçrama koruması: eşiği aşan değişiklik otomatik uygulanmaz, onay bekler. Aralıklı gramajda mevcut fiyat aralığın (±%15 pay) içindeyse
  // fark ağırlık belirsizliğidir, alarm sayılmaz; aralığın dışındaysa gerçek bir fark olabilir ve onaya düşer.
  const jump = approx
    ? !!cur && cur.gt(0) && (cur.lt(priceMin!.mul('0.85')) || cur.gt(priceMax!.mul('1.15')))
    : !!cur && cur.gt(0) && conv.price.minus(cur).abs().div(cur).gte(OWN_JUMP_THRESHOLD());
  const apx = [approx, priceMin?.toString() ?? null, priceMax?.toString() ?? null, approx ? ex.qtyRange!.label : null];
  if (jump && cur) {
    const msg = approx
      ? `Tahmini kg fiyatı (${conv.price} TL, aralık ${priceMin}–${priceMax}) mevcut fiyattan (${round2(cur)}) belirgin farklı: ${ex.qtyRange!.label} aralıklı gramaj, fiyat bir adedin fiyatı. Onaylanana kadar eski fiyat korunuyor.`
      : `Fiyat sıçraması: ${round2(cur)} → ${conv.price} TL (eşik %${OWN_JUMP_THRESHOLD().mul(100)}). Onaylanana kadar eski fiyat korunuyor.`;
    await db.query(
      `UPDATE own_urls SET page_title=$2, page_price=$3, page_qty=$4, page_unit=$5, in_stock=$6, last_status='review', last_error=$7, pending_price=$8, last_checked_at=now(),
              last_success_at=now(), consecutive_failures=0, next_check_at=now() + ($9 || ' minutes')::interval,
              qty_approx=$10, price_min=$11, price_max=$12, page_qty_label=$13 WHERE id=$1`, [...common, msg, conv.price.toString(), interval, ...apx]);
    await alert(db, o.org_id, 'own_price_jump', o.id, `Ragyu ${o.sku}: ${msg}`);
    await resolve(db, 'own_price_failing', o.id);
    return { id: o.id, status: 'review', message: msg, checkedAt: at.toISOString(), pagePrice: page.toString(), variantPrice: conv.price.toString(), applied: false, qtyNote: conv.note ?? undefined, httpStatus: res.status,
      qtyApprox: approx, priceMin: priceMin?.toString(), priceMax: priceMax?.toString(), ...imgOut };
  }
  await db.query(
    `UPDATE own_urls SET page_title=$2, page_price=$3, page_qty=$4, page_unit=$5, in_stock=$6, last_status='ok', last_error=NULL, pending_price=NULL, last_price=$7, last_checked_at=now(),
            last_success_at=now(), consecutive_failures=0, next_check_at=now() + ($8 || ' minutes')::interval,
            qty_approx=$9, price_min=$10, price_max=$11, page_qty_label=$12 WHERE id=$1`, [...common, conv.price.toString(), interval, ...apx]);
  await resolve(db, 'own_price_failing', o.id); await resolve(db, 'own_price_jump', o.id);
  const ap = await applyOwnPrice(db, o.variant_id, o.id);
  return { id: o.id, status: 'ok', checkedAt: at.toISOString(), pagePrice: page.toString(), variantPrice: conv.price.toString(), applied: true, priceChanged: ap.changed, qtyNote: conv.note ?? undefined, httpStatus: res.status,
    qtyApprox: approx, priceMin: priceMin?.toString(), priceMax: priceMax?.toString(), ...imgOut };
}

/** Sıçrama nedeniyle bekleyen fiyatı onaylar ve uygular. */
export async function acceptPendingOwnPrice(db: Pool, ownUrlId: string): Promise<{ price: string }> {
  const o = (await db.query('SELECT * FROM own_urls WHERE id=$1', [ownUrlId])).rows[0];
  if (!o || o.pending_price === null) throw new Error('Onay bekleyen fiyat yok.');
  await db.query(`UPDATE own_urls SET last_price=pending_price, pending_price=NULL, last_status='ok', last_error=NULL WHERE id=$1`, [ownUrlId]);
  await resolve(db, 'own_price_jump', ownUrlId);
  const ap = await applyOwnPrice(db, o.variant_id, ownUrlId);
  return { price: ap.price ?? String(o.pending_price) };
}

/** Zamanı gelen Ragyu adreslerini seçer ve kira koyar (çift işlemeyi önler). */
export async function claimDueOwn(db: Pool, limit = 20): Promise<{ id: string }[]> {
  const { rows } = await db.query(
    `UPDATE own_urls SET next_check_at = now() + interval '10 minutes'
      WHERE id IN (SELECT id FROM own_urls WHERE active AND next_check_at <= now() ORDER BY next_check_at LIMIT $1 FOR UPDATE SKIP LOCKED) RETURNING id`, [limit]);
  return rows;
}

export interface OwnUrlImportRow { code: string; url: string; sellerName?: string }
export interface OwnUrlImportResult { total: number; created: number; skipped: { row: number; message: string }[]; errors: { row: number; message: string }[] }

/**
 * Ürün kodu (SKU veya ürün kodu) ile eşleyip Ragyu adreslerini toplu ekler. Satıcı adı verilmişse ve Ragyu'nun kendi alan adlarından
 * biri değilse (rakip satırı) atlanır; böylece PriceRest "Tüm Satıcı URL'leri" dosyası olduğu gibi verilebilir.
 */
export async function importOwnUrls(db: Pool, orgId: string, rows: OwnUrlImportRow[], opts: { userId?: string | null } = {}): Promise<OwnUrlImportResult> {
  const own = ownDomains(); const out: OwnUrlImportResult = { total: rows.length, created: 0, skipped: [], errors: [] };
  const hostOk = (h: string) => own.some((d) => h === d || h.endsWith('.' + d));
  for (let i = 0; i < rows.length; i++) {
    const rowNo = i + 2; const r = rows[i];
    try {
      const code = r.code.trim(); const raw = r.url.trim();
      if (!code) throw new Error('Ürün kodu boş.'); if (!raw) throw new Error('URL boş.');
      const seller = (r.sellerName ?? '').trim().toLowerCase().replace(/^www\./, '');
      if (seller && !hostOk(seller)) { out.skipped.push({ row: rowNo, message: `Satıcı "${r.sellerName}" Ragyu değil; atlandı.` }); continue; }
      let url: URL; try { url = validateUrlSyntax(raw); } catch (e: any) { throw new Error(e.message); }
      const host = url.hostname.toLowerCase().replace(/^www\./, '');
      if (!hostOk(host)) { out.skipped.push({ row: rowNo, message: `${host} Ragyu'nun kendi alan adı değil (OWN_DOMAINS); atlandı.` }); continue; }
      const v = (await db.query(
        `SELECT v.id FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.org_id=$1 AND (lower(v.sku)=lower($2) OR lower(p.code)=lower($2))
          ORDER BY (lower(v.sku)=lower($2)) DESC, v.pack_qty`, [orgId, code])).rows;
      if (!v.length) throw new Error(`"${code}" kodlu ürün katalogda yok. Önce kataloğu içe aktarın.`);
      const variantId = v[0].id;   // ürün koduna birden fazla gramaj bağlıysa ilk (en küçük) varyanta; SKU verilirse tam eşleşir
      const ins = await db.query(
        `INSERT INTO own_urls(org_id,variant_id,url,created_by) VALUES ($1,$2,$3,$4) ON CONFLICT (variant_id, lower(url)) DO NOTHING RETURNING id`,
        [orgId, variantId, url.toString(), opts.userId ?? null]);
      if (!ins.rowCount) { out.skipped.push({ row: rowNo, message: 'Bu URL bu ürün için zaten kayıtlı.' }); continue; }
      out.created++;
    } catch (e: any) { out.errors.push({ row: rowNo, message: e.message }); }
  }
  return out;
}

/** Toplu okuma bu süreden uzun "çalışıyor" görünürse (işçi kapanmış olabilir) takılı sayılır ve bitirilir. */
const BULK_STALE_MINUTES = 60;
export interface OwnBulkStatus {
  runId: string; status: 'running' | 'done'; total: number; done: number; ok: number; review: number; error: number; pending: number; approx: number;
  /** Görseller: bu okumada eklenen / güncellenen / geçersiz bulunan / sayfada görseli olmayan adres sayısı. */
  images: { added: number; updated: number; kept: number; invalid: number; none: number; refresh: boolean };
  imageProblems: { id: string; sku: string; productId: string; productName: string; note: string | null }[];
  startedAt: string; finishedAt: string | null;
  /** Okuması başarılı ama gramajı aralıktan tahmin edilen ürünler (kg fiyatı tahminidir). */
  approxItems: { id: string; sku: string; productId: string; productName: string; label: string | null; priceMin: string | null; priceMax: string | null; price: string | null }[];
  problems: { id: string; sku: string; productId: string; productName: string; url: string; status: string; message: string | null }[];
}

/**
 * Tüm aktif Ragyu adreslerini şimdi okumaya sıraya koyar. Okumayı işçi yapar: tek tek, aralarında OWN_REQUEST_GAP_MS bekleyerek
 * (sunucuya yük bindirmez). Zaten çalışan bir toplu okuma varsa yenisini başlatmaz, onu döndürür.
 */
export async function startOwnBulkCheck(db: Pool, orgId: string, userId?: string | null, opts: { refreshImages?: boolean } = {}): Promise<{ started: boolean; status: OwnBulkStatus }> {
  await db.query(`UPDATE own_bulk_runs SET status='done', finished_at=now() WHERE org_id=$1 AND status='running' AND started_at < now() - ($2 || ' minutes')::interval`, [orgId, String(BULK_STALE_MINUTES)]);
  const cur = await ownBulkStatus(db, orgId);
  if (cur && cur.status === 'running') return { started: false, status: cur };
  const total = (await db.query('SELECT count(*)::int AS n FROM own_urls WHERE org_id=$1 AND active', [orgId])).rows[0].n as number;
  if (!total) throw new Error('Okunacak aktif Ragyu sayfası yok. Önce Ragyu ürün adreslerini içe aktarın.');
  let runId: string;
  try {
    runId = (await db.query('INSERT INTO own_bulk_runs(org_id,total,created_by,refresh_images) VALUES ($1,$2,$3,$4) RETURNING id', [orgId, total, userId ?? null, !!opts.refreshImages])).rows[0].id;
  } catch (e: any) {
    if (e.code === '23505') { const again = await ownBulkStatus(db, orgId); if (again) return { started: false, status: again }; }   // eşzamanlı ikinci tıklama
    throw e;
  }
  const upd = await db.query(`UPDATE own_urls SET bulk_run_id=$2, next_check_at=now() WHERE org_id=$1 AND active`, [orgId, runId]);
  await db.query('UPDATE own_bulk_runs SET total=$2 WHERE id=$1', [runId, upd.rowCount]);
  return { started: true, status: (await ownBulkStatus(db, orgId))! };
}

/** Son toplu okumanın ilerleme ve sonuç özeti (hiç yapılmamışsa null). Bittiğini fark ederse kaydı kapatır. */
export async function ownBulkStatus(db: Pool, orgId: string): Promise<OwnBulkStatus | null> {
  const run = (await db.query('SELECT * FROM own_bulk_runs WHERE org_id=$1 ORDER BY started_at DESC LIMIT 1', [orgId])).rows[0];
  if (!run) return null;
  const c = (await db.query(
    `SELECT count(*) FILTER (WHERE active AND last_checked_at >= $2)::int AS done,
            count(*) FILTER (WHERE active AND last_checked_at >= $2 AND last_status='ok')::int AS ok,
            count(*) FILTER (WHERE active AND last_checked_at >= $2 AND last_status='review')::int AS review,
            count(*) FILTER (WHERE active AND last_checked_at >= $2 AND last_status='ok' AND qty_approx)::int AS approx,
            count(*) FILTER (WHERE active AND last_checked_at >= $2 AND last_status='error')::int AS error,
            count(*) FILTER (WHERE active AND last_checked_at >= $2 AND image_result='added')::int AS img_added,
            count(*) FILTER (WHERE active AND last_checked_at >= $2 AND image_result='updated')::int AS img_updated,
            count(*) FILTER (WHERE active AND last_checked_at >= $2 AND image_result='invalid')::int AS img_invalid,
            count(*) FILTER (WHERE active AND last_checked_at >= $2 AND image_result='kept')::int AS img_kept,
            count(*) FILTER (WHERE active AND last_checked_at >= $2 AND image_result='none')::int AS img_none,
            count(*) FILTER (WHERE active AND (last_checked_at IS NULL OR last_checked_at < $2))::int AS pending
       FROM own_urls WHERE bulk_run_id=$1`, [run.id, run.started_at])).rows[0];
  let status: 'running' | 'done' = run.status; let finishedAt: Date | null = run.finished_at;
  if (status === 'running' && c.pending === 0) {
    finishedAt = (await db.query(`UPDATE own_bulk_runs SET status='done', finished_at=now() WHERE id=$1 AND status='running' RETURNING finished_at`, [run.id])).rows[0]?.finished_at ?? new Date();
    status = 'done';
  }
  const problems = (await db.query(
    `SELECT o.id, v.sku, p.id AS product_id, p.name AS product_name, o.url, o.last_status, o.last_error
       FROM own_urls o JOIN product_variants v ON v.id=o.variant_id JOIN products p ON p.id=v.product_id
      WHERE o.bulk_run_id=$1 AND o.active AND o.last_checked_at >= $2 AND o.last_status IN ('error','review') ORDER BY o.last_status, p.name LIMIT 100`, [run.id, run.started_at])).rows
    .map((r: any) => ({ id: r.id, sku: r.sku, productId: r.product_id, productName: r.product_name, url: r.url, status: r.last_status, message: r.last_error }));
  const approxItems = (await db.query(
    `SELECT o.id, v.sku, p.id AS product_id, p.name AS product_name, o.page_qty_label, o.price_min, o.price_max, o.last_price
       FROM own_urls o JOIN product_variants v ON v.id=o.variant_id JOIN products p ON p.id=v.product_id
      WHERE o.bulk_run_id=$1 AND o.active AND o.last_checked_at >= $2 AND o.last_status='ok' AND o.qty_approx ORDER BY p.name LIMIT 100`, [run.id, run.started_at])).rows
    .map((r: any) => ({ id: r.id, sku: r.sku, productId: r.product_id, productName: r.product_name, label: r.page_qty_label, priceMin: r.price_min, priceMax: r.price_max, price: r.last_price }));
  const imageProblems = (await db.query(
    `SELECT o.id, v.sku, p.id AS product_id, p.name AS product_name, o.image_note
       FROM own_urls o JOIN product_variants v ON v.id=o.variant_id JOIN products p ON p.id=v.product_id
      WHERE o.bulk_run_id=$1 AND o.active AND o.last_checked_at >= $2 AND o.image_result='invalid' ORDER BY p.name LIMIT 100`, [run.id, run.started_at])).rows
    .map((r: any) => ({ id: r.id, sku: r.sku, productId: r.product_id, productName: r.product_name, note: r.image_note }));
  return { runId: run.id, status, approxItems, images: { added: c.img_added, updated: c.img_updated, kept: c.img_kept, invalid: c.img_invalid, none: c.img_none, refresh: !!run.refresh_images }, imageProblems, total: run.total, done: c.done, ok: c.ok, review: c.review, approx: c.approx, error: c.error, pending: c.pending,
    startedAt: new Date(run.started_at).toISOString(), finishedAt: finishedAt ? new Date(finishedAt).toISOString() : null, problems };
}
