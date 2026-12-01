import type { Pool } from 'pg';
import Decimal from 'decimal.js';
import { safeFetch, FetchResult, UrlBlockedError, validateUrlSyntax } from './ssrf';
import { getAdapter, Extracted } from './extract';
import { adapterKeyForHost } from './adapters/sites';
import { toBase } from './units';
import { tx } from './db';

/**
 * Ragyu'nun KENDİ ürün sayfalarından güncel satış fiyatı okuma.
 * Katalog dosyasındaki fiyatlar eskiyebilir; sitedeki fiyat geçerli kabul edilir. Okuma başarısızsa ESKİ FİYAT KALIR,
 * adreste hata/uyarı durumu işaretlenir (arayüzde görünür). Fiyat geçmişi (own_price_history) her değişiklikte korunur.
 */
export type OwnFetcher = (url: string) => Promise<FetchResult>;
export interface OwnCheckOptions { fetcher?: OwnFetcher; userId?: string | null; now?: () => Date }
export interface OwnCheckResult {
  id: string; status: 'ok' | 'review' | 'error'; error?: string; message?: string; checkedAt: string;
  pagePrice?: string | null; variantPrice?: string | null; applied?: boolean; priceChanged?: boolean; httpStatus?: number; qtyNote?: string;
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
    `SELECT id, last_price FROM own_urls WHERE variant_id=$1 AND active AND last_status='ok' AND last_price IS NOT NULL ORDER BY last_price, created_at LIMIT 1`, [variantId])).rows[0];
  if (!v || !best) return { price: v?.price ?? null, changed: false };
  const changed = v.price === null || !new Decimal(v.price).eq(best.last_price);
  await tx(db, async (c) => {
    await c.query(`UPDATE product_variants SET price=$2, price_source='url', price_checked_at=now(), updated_at=CASE WHEN $3 THEN now() ELSE updated_at END WHERE id=$1`, [variantId, new Decimal(best.last_price).toString(), changed]);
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
    await db.query(`UPDATE own_urls SET last_status='error', last_error=$2, consecutive_failures=$3, next_check_at=now() + ($4 || ' minutes')::interval WHERE id=$1`, [o.id, message, failures, String(backoff)]);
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
  const page = ex.salePrice ? new Decimal(ex.salePrice) : null;
  if (!page || page.lte(0)) return fail('Sayfada fiyat bulunamadı; sayfa yapısı değişmiş olabilir.', res.status);
  if (ex.inStock === false) { /* stokta olmayan ürünün de fiyatı geçerli kalır; yalnızca bilgi olarak saklanır */ }

  const conv = toVariantPrice(page, { qty: ex.packQty, unit: ex.packUnit }, { qty: o.pack_qty, unit: o.pack_unit });
  const common = [o.id, ex.title, page.toString(), ex.packQty ?? null, ex.packUnit ?? null, ex.inStock];
  // Sıçrama koruması: mevcut fiyata göre eşiği aşan değişiklik otomatik uygulanmaz, onay bekler.
  const cur = o.variant_price ? new Decimal(o.variant_price) : null;
  if (cur && cur.gt(0) && conv.price.minus(cur).abs().div(cur).gt(OWN_JUMP_THRESHOLD())) {
    const msg = `Fiyat sıçraması: ${round2(cur)} → ${conv.price} TL (eşik %${OWN_JUMP_THRESHOLD().mul(100)}). Onaylanana kadar eski fiyat korunuyor.`;
    await db.query(
      `UPDATE own_urls SET page_title=$2, page_price=$3, page_qty=$4, page_unit=$5, in_stock=$6, last_status='review', last_error=$7, pending_price=$8,
              last_success_at=now(), consecutive_failures=0, next_check_at=now() + ($9 || ' minutes')::interval WHERE id=$1`, [...common, msg, conv.price.toString(), interval]);
    await alert(db, o.org_id, 'own_price_jump', o.id, `Ragyu ${o.sku}: ${msg}`);
    await resolve(db, 'own_price_failing', o.id);
    return { id: o.id, status: 'review', message: msg, checkedAt: at.toISOString(), pagePrice: page.toString(), variantPrice: conv.price.toString(), applied: false, qtyNote: conv.note ?? undefined, httpStatus: res.status };
  }
  await db.query(
    `UPDATE own_urls SET page_title=$2, page_price=$3, page_qty=$4, page_unit=$5, in_stock=$6, last_status='ok', last_error=NULL, pending_price=NULL, last_price=$7,
            last_success_at=now(), consecutive_failures=0, next_check_at=now() + ($8 || ' minutes')::interval WHERE id=$1`, [...common, conv.price.toString(), interval]);
  await resolve(db, 'own_price_failing', o.id); await resolve(db, 'own_price_jump', o.id);
  const ap = await applyOwnPrice(db, o.variant_id, o.id);
  return { id: o.id, status: 'ok', checkedAt: at.toISOString(), pagePrice: page.toString(), variantPrice: conv.price.toString(), applied: true, priceChanged: ap.changed, qtyNote: conv.note ?? undefined, httpStatus: res.status };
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
