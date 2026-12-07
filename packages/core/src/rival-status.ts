import * as cheerio from 'cheerio';
import type { Pool } from 'pg';
import Decimal from 'decimal.js';
import { comparison } from './reports';
import { fold } from './campaigns';

/**
 * Rakip durumu (pazarlama): kargo/sepet koşulları, stokta kalmayan rakip ürünler, yeni rakip ürün bildirimi.
 * Kargo koşulu yalnızca rakibin ana sayfasındaki yazıdan okunur ("1.500 TL ve üzeri ücretsiz kargo"); yazı görselin içindeyse okunamaz.
 */
const NUM = '(\\d{1,3}(?:[.]\\d{3})+|\\d{2,5})(?:,\\d{1,2})?';
const toNum = (s: string) => Number(s.replace(/\./g, ''));
const FREE = '(?:ucretsiz|bedava)\\s*(?:kargo|teslimat)';

export interface ShippingTerms { freeOver: number | null; minBasket: number | null; snippet: string | null }
/** Saf: sayfa yazısından ücretsiz kargo eşiği ve minimum sepet tutarını çıkarır. */
export function parseShipping(text: string): ShippingTerms {
  const f = fold(text).replace(/₺/g, ' tl ').replace(/\s+/g, ' ');
  let freeOver: number | null = null; let minBasket: number | null = null; let snippet: string | null = null;
  const a = f.match(new RegExp(`${NUM}\\s*tl\\s*(?:ve\\s*)?(?:uzeri|ustu|uzerindeki|ve uzeri|ve ustu|ve yukari|ve ustundeki)[^.!?|]{0,50}?${FREE}`));
  const b = f.match(new RegExp(`${FREE}[^.!?|]{0,50}?${NUM}\\s*tl\\s*(?:ve\\s*)?(?:uzeri|ustu|uzerindeki|ve uzeri|ve ustu|ve yukari|alisveris|siparis)`));
  const m = a ?? b;
  if (m) { freeOver = toNum(m[1]); snippet = m[0].slice(0, 120); }
  const c = f.match(new RegExp(`(?:minimum|asgari|en az)\\s*(?:sepet|siparis|alisveris)\\s*(?:tutari)?\\s*:?\\s*${NUM}\\s*tl`)) ?? f.match(new RegExp(`${NUM}\\s*tl\\s*(?:minimum|asgari)\\s*(?:sepet|siparis)`));
  if (c) { minBasket = toNum(c[1]); snippet = snippet ?? c[0].slice(0, 120); }
  if (freeOver !== null && (freeOver < 50 || freeOver > 50000)) freeOver = null;
  if (minBasket !== null && (minBasket < 20 || minBasket > 50000)) minBasket = null;
  return { freeOver, minBasket, snippet: freeOver === null && minBasket === null ? null : snippet };
}
export function pageText(html: string): string { const $ = cheerio.load(html); $('script,style,noscript,template').remove(); return $('body').text(); }

/** Okunan koşulu kaydeder; değişen alanlar geçmişe yazılır. Hiçbir şey bulunamazsa mevcut kayıt silinmez (yalnız "son kontrol" güncellenir). */
export async function saveShipping(db: Pool, orgId: string, sourceId: string, t: ShippingTerms): Promise<{ changed: string[] }> {
  const cur = (await db.query('SELECT * FROM source_shipping WHERE source_id=$1', [sourceId])).rows[0];
  const found = t.freeOver !== null || t.minBasket !== null;
  if (!found) { if (cur) await db.query('UPDATE source_shipping SET checked_at=now() WHERE source_id=$1', [sourceId]); return { changed: [] }; }
  const changed: string[] = [];
  if (!cur) {
    await db.query(`INSERT INTO source_shipping(source_id,org_id,free_over,min_basket,snippet,found_at) VALUES ($1,$2,$3,$4,$5,now())`, [sourceId, orgId, t.freeOver, t.minBasket, t.snippet]);
    return { changed };   // ilk okuma değişiklik sayılmaz
  }
  for (const [field, col, nv] of [['free_over', 'free_over', t.freeOver], ['min_basket', 'min_basket', t.minBasket]] as const) {
    const ov = cur[col] === null ? null : Number(cur[col]);
    if (nv !== null && ov !== nv) { changed.push(field); await db.query(`INSERT INTO shipping_changes(org_id,source_id,field,old_value,new_value) VALUES ($1,$2,$3,$4,$5)`, [orgId, sourceId, field, ov, nv]); }
  }
  await db.query(`UPDATE source_shipping SET free_over=COALESCE($2,free_over), min_basket=COALESCE($3,min_basket), snippet=$4, checked_at=now(), found_at=now(), changed_at=CASE WHEN $5 THEN now() ELSE changed_at END WHERE source_id=$1`,
    [sourceId, t.freeOver, t.minBasket, t.snippet, changed.length > 0]);
  return { changed };
}

export async function shippingOverview(db: Pool, orgId: string) {
  const rows = (await db.query(
    `SELECT s.id, s.name, ss.free_over, ss.min_basket, ss.snippet, ss.changed_at, ss.checked_at, ss.found_at, ss.first_seen_at FROM sources s LEFT JOIN source_shipping ss ON ss.source_id=s.id WHERE s.org_id=$1 AND s.active ORDER BY s.name`, [orgId])).rows;
  const changes = (await db.query(
    `SELECT c.id, c.field, c.old_value, c.new_value, c.changed_at, s.name AS source_name FROM shipping_changes c JOIN sources s ON s.id=c.source_id WHERE c.org_id=$1 ORDER BY c.changed_at DESC LIMIT 50`, [orgId])).rows;
  const num = (v: any) => (v === null || v === undefined ? null : Number(v));
  return {
    sources: rows.map((r) => ({ sourceId: r.id, name: r.name, freeOver: num(r.free_over), minBasket: num(r.min_basket), snippet: r.snippet, checkedAt: r.checked_at, foundAt: r.found_at, changedAt: r.free_over !== null || r.min_basket !== null ? r.changed_at : null, known: r.free_over !== null || r.min_basket !== null })),
    changes: changes.map((c) => ({ id: c.id, sourceName: c.source_name, field: c.field as 'free_over' | 'min_basket', oldValue: num(c.old_value), newValue: num(c.new_value), changedAt: c.changed_at })),
  };
}

export interface StockOut {
  variantId: string; productName: string; code: string; sku: string; ownPrice: string | null; ownUnit: string | null;
  out: { sourceName: string; title: string; since: string | null }[]; inStockCount: number; level: 'all' | 'some'; minInStockUnit: string | null; vsInStockPct: string | null; hint: string;
}
/** Rakibin stoğu tükenen (onaylı eşleşmiş, güncel veri) ürünler: "öne çıkma" fırsatı. En çok rakibi stoksuz olan ürün üstte. */
export async function stockOutOpportunities(db: Pool, orgId: string): Promise<{ rows: StockOut[]; summary: { products: number; allOut: number } }> {
  const comp = await comparison(db, orgId, { stock: 'all' });
  const sinceRows = (await db.query(
    `SELECT DISTINCT ON (e.competitor_product_id) e.competitor_product_id AS cp, e.occurred_at FROM price_events e WHERE e.org_id=$1 AND e.event_type='stock_out' ORDER BY e.competitor_product_id, e.occurred_at DESC`, [orgId])).rows;
  const since = new Map(sinceRows.map((r: any) => [r.cp, new Date(r.occurred_at).toISOString()]));
  const rows: StockOut[] = [];
  for (const v of comp.rows) {
    const live = v.offers.filter((o) => o.eligible);
    const out = live.filter((o) => o.inStock === false); if (!out.length) continue;
    const inn = live.filter((o) => o.inStock !== false && o.unitPrice);
    const minIn = inn.length ? inn.reduce((m, o) => (Number(o.unitPrice) < Number(m) ? o.unitPrice! : m), inn[0].unitPrice!) : null;
    const vs = minIn && v.ownUnitPrice ? new Decimal(v.ownUnitPrice).minus(minIn).div(minIn).mul(100).toDecimalPlaces(1).toString() : null;
    const all = inn.length === 0; const names = out.map((o) => o.sourceName).join(', ');
    const hint = all ? `Eşleşmiş hiçbir rakipte stok yok (${names}). Ürünü öne çıkarın; fiyatı düşürmeye gerek olmayabilir.`
      : `${names} stokta yok. ${vs !== null ? (Number(vs) <= 0 ? `Stoktaki rakiplerden %${Math.abs(Number(vs))} ucuzsunuz; ürünü öne çıkarın.` : `Stoktaki en ucuz rakipten %${vs} pahalısınız; öne çıkarmadan önce fiyatı gözden geçirin.`) : 'Ürünü öne çıkarabilirsiniz.'}`;
    rows.push({ variantId: v.variantId, productName: v.name, code: v.code, sku: v.sku, ownPrice: v.ownPrice, ownUnit: v.ownUnitPrice,
      out: out.map((o) => ({ sourceName: o.sourceName, title: o.title, since: since.get(o.competitorProductId) ?? null })), inStockCount: inn.length, level: all ? 'all' : 'some', minInStockUnit: minIn, vsInStockPct: vs, hint });
  }
  rows.sort((a, b) => (a.level === b.level ? b.out.length - a.out.length : a.level === 'all' ? -1 : 1));
  return { rows, summary: { products: rows.length, allOut: rows.filter((r) => r.level === 'all').length } };
}

/**
 * Yeni rakip ürün bildirimi: sisteme girmiş, hiçbir Ragyu ürününe bağlanmamış ve keşif listesinden kaldırılmamış yeni rakip ürünler için
 * bir bildirim açar. Dosyayla toplu içe aktarılanlar (yüzlerce satır) bildirim üretmez. Sistem rakip sitelerin ürün listesini kendiliğinden
 * taramadığı için bildirim, ürün sisteme girdiği anda doğar (elle ekleme / ileride otomatik keşif).
 */
export async function generateNewProductNotices(db: Pool): Promise<number> {
  const r = await db.query(
    `INSERT INTO marketing_notices(org_id, kind, source_id, ref_id, title, created_at)
     SELECT cp.org_id, 'new_product', cp.source_id, cp.id, cp.title, cp.created_at FROM competitor_products cp
      WHERE cp.created_at > now() - interval '14 days' AND cp.discovered_by IN ('auto','manual') AND cp.discovery_dismissed_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM product_links l WHERE l.competitor_product_id=cp.id AND l.status IN ('approved','review','suggested'))
     ON CONFLICT (kind, ref_id) DO NOTHING`);
  return r.rowCount ?? 0;
}
export async function newProductNotices(db: Pool, orgId: string, all = false) {
  await generateNewProductNotices(db);
  const rows = (await db.query(
    `SELECT n.id, n.title, n.created_at, n.read_at, n.ref_id, s.name AS source_name, cp.url,
            (EXISTS (SELECT 1 FROM product_links l WHERE l.competitor_product_id=n.ref_id AND l.status IN ('approved','review','suggested')) OR cp.discovery_dismissed_at IS NOT NULL) AS handled
       FROM marketing_notices n JOIN sources s ON s.id=n.source_id JOIN competitor_products cp ON cp.id=n.ref_id
      WHERE n.org_id=$1 AND n.kind='new_product' ${all ? '' : 'AND n.read_at IS NULL'} ORDER BY n.created_at DESC LIMIT 100`, [orgId])).rows;
  return { unread: Number((await db.query(`SELECT count(*) n FROM marketing_notices WHERE org_id=$1 AND read_at IS NULL`, [orgId])).rows[0].n),
    rows: rows.map((r: any) => ({ id: r.id, title: r.title, sourceName: r.source_name, url: r.url, createdAt: r.created_at, readAt: r.read_at, handled: r.handled })) };
}
