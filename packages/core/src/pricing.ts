import type { Pool } from 'pg';
import Decimal from 'decimal.js';
import { toBase, parsePrice } from './units';
import { comparison, ReportFilters } from './reports';

/**
 * Fiyat önerisi ve marj. Öneri = rakip ortalaması (TL/kg) × (1 + hedef farkı %) × paketin kg değeri;
 * sonra alt sınırlar (maliyet / istenen en düşük marj / kullanıcı alt limiti) ve üst limit uygulanır.
 * Marj = (satış fiyatı − maliyet) / satış fiyatı. Ragyu fiyatı otomatik değiştirilmez.
 */
export interface PricingInput {
  ownPrice: string | null; packKg: string | null; avgUnit: string | null; minUnit: string | null; count: number;
  cost: string | null; minMarginPct: string | null; minPrice: string | null; maxPrice: string | null; offsetPct: string | null;
}
export type SuggestionStatus = 'ok' | 'no_own' | 'no_competitor' | 'no_pack';
export type LimitReason = 'margin_floor' | 'cost_floor' | 'min_price' | 'max_price' | 'limits_conflict' | null;
export interface Suggestion {
  status: SuggestionStatus; suggestedPrice: string | null; rawPrice: string | null; changePct: string | null; action: 'raise' | 'lower' | 'keep' | null;
  limitReason: LimitReason; lowestPrice: string | null; currentMarginPct: string | null; suggestedMarginPct: string | null; confidence: 'high' | 'medium' | 'low' | null;
}
const D = (v: string | null | undefined) => (v === null || v === undefined || v === '' ? null : new Decimal(v));
const r2 = (d: Decimal) => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
export const marginPct = (price: Decimal.Value | null, cost: Decimal.Value | null): string | null => {
  if (price === null || cost === null) return null; const p = new Decimal(price); if (!p.gt(0)) return null;
  return p.minus(cost).div(p).mul(100).toDecimalPlaces(1).toString();
};

export function suggest(i: PricingInput): Suggestion {
  const none = (status: SuggestionStatus): Suggestion => ({ status, suggestedPrice: null, rawPrice: null, changePct: null, action: null, limitReason: null, lowestPrice: null, currentMarginPct: null, suggestedMarginPct: null, confidence: null });
  const own = D(i.ownPrice), kg = D(i.packKg), avg = D(i.avgUnit), cost = D(i.cost);
  // En düşük fiyat: istenen marjı sağlayan fiyat (marj girilmemişse maliyetin kendisi); maliyet yoksa bilinmez.
  const mm = D(i.minMarginPct);
  const marginFloor = cost ? (mm && mm.lt(100) ? cost.div(new Decimal(1).minus(mm.div(100))) : cost) : null;
  const lowest = marginFloor ? Decimal.max(marginFloor, D(i.minPrice) ?? 0) : D(i.minPrice);
  const base = { ...none('ok'), lowestPrice: lowest ? r2(lowest).toString() : null, currentMarginPct: own && cost ? marginPct(own, cost) : null };
  if (!own || !own.gt(0)) return { ...base, status: 'no_own' };
  if (!kg || !kg.gt(0)) return { ...base, status: 'no_pack' };
  if (!avg || i.count < 1) return { ...base, status: 'no_competitor' };
  const raw = avg.mul(new Decimal(1).plus((D(i.offsetPct) ?? new Decimal(0)).div(100))).mul(kg);
  let price = raw; let reason: LimitReason = null;
  const floors: [Decimal | null, LimitReason][] = [[marginFloor, mm ? 'margin_floor' : 'cost_floor'], [D(i.minPrice), 'min_price']];
  for (const [f, why] of floors) if (f && price.lt(f)) { price = f; reason = why; }
  const max = D(i.maxPrice);
  if (max && price.gt(max)) { if (lowest && max.lt(lowest)) reason = 'limits_conflict'; else { price = max; reason = 'max_price'; } }
  price = r2(price);
  const change = price.minus(own).div(own).mul(100);
  return {
    status: 'ok', suggestedPrice: price.toString(), rawPrice: r2(raw).toString(), changePct: change.toDecimalPlaces(1).toString(), action: change.abs().lt(1) ? 'keep' : change.gt(0) ? 'raise' : 'lower',
    limitReason: reason, lowestPrice: base.lowestPrice, currentMarginPct: base.currentMarginPct, suggestedMarginPct: cost ? marginPct(price, cost) : null,
    confidence: i.count >= 3 ? 'high' : i.count === 2 ? 'medium' : 'low',
  };
}

export interface PricingSettings { cost: string | null; minMarginPct: string | null; minPrice: string | null; maxPrice: string | null; offsetPct: string }
export interface PricingRow {
  variantId: string; productId: string; code: string; sku: string; name: string; category: string | null; packQty: string; packUnit: string; per: 'kg' | 'l' | null;
  ownPrice: string | null; ownUnitPrice: string | null; competitorCount: number; avgUnit: string | null; minUnit: string | null; settings: PricingSettings; suggestion: Suggestion;
}
export interface PricingReport { meta: { formula: string; note: string }; rows: PricingRow[]; summary: { total: number; withSuggestion: number; raise: number; lower: number; keep: number; noCost: number } }

export async function pricingReport(db: Pool, orgId: string, f: ReportFilters = {}): Promise<PricingReport> {
  const c = await comparison(db, orgId, f);
  const set = new Map((await db.query('SELECT * FROM variant_pricing WHERE org_id=$1', [orgId])).rows.map((r) => [r.variant_id, r]));
  const rows: PricingRow[] = c.rows.map((x) => {
    const p = set.get(x.variantId); const b = toBase(x.packQty, x.packUnit);
    const settings: PricingSettings = { cost: p?.cost ?? null, minMarginPct: p?.min_margin_pct ?? null, minPrice: p?.min_price ?? null, maxPrice: p?.max_price ?? null, offsetPct: p?.target_offset_pct ?? '0' };
    const s = suggest({ ownPrice: x.ownPrice, packKg: b ? new Decimal(b.qty).div(1000).toString() : null, avgUnit: x.stats.avg, minUnit: x.stats.min, count: x.stats.count, cost: settings.cost, minMarginPct: settings.minMarginPct, minPrice: settings.minPrice, maxPrice: settings.maxPrice, offsetPct: settings.offsetPct });
    return { variantId: x.variantId, productId: x.productId, code: x.code, sku: x.sku, name: x.name, category: x.category, packQty: x.packQty, packUnit: x.packUnit, per: x.per, ownPrice: x.ownPrice, ownUnitPrice: x.ownUnitPrice,
      competitorCount: x.stats.count, avgUnit: x.stats.avg, minUnit: x.stats.min, settings, suggestion: s };
  });
  const ok = rows.filter((r) => r.suggestion.status === 'ok');
  return {
    meta: { formula: 'Önerilen fiyat = rakip ortalaması (TL/kg) × (1 + hedef farkı %) × paket kg. Sonra alt sınır (maliyet ve istenen en düşük marj, alt limit) ve üst limit uygulanır. Marj = (fiyat − maliyet) / fiyat.', note: 'Bu bir öneridir; Ragyu fiyatı otomatik değiştirilmez.' },
    rows, summary: { total: rows.length, withSuggestion: ok.length, raise: ok.filter((r) => r.suggestion.action === 'raise').length, lower: ok.filter((r) => r.suggestion.action === 'lower').length, keep: ok.filter((r) => r.suggestion.action === 'keep').length, noCost: rows.filter((r) => r.settings.cost === null).length },
  };
}

/** “SKU;maliyet” satırlarından toplu maliyet: türkçe ondalık virgülü kabul edilir. Dönüş: işlenecekler ve hatalı satırlar. */
export function parseCostLines(lines: { sku: string; cost: string }[]) {
  const ok: { sku: string; cost: string }[] = []; const bad: { line: number; sku: string; reason: string }[] = [];
  lines.forEach((l, i) => { const c = parsePrice(l.cost); if (!l.sku?.trim()) bad.push({ line: i + 1, sku: '', reason: 'SKU boş.' }); else if (!c || c.lt(0)) bad.push({ line: i + 1, sku: l.sku, reason: `Maliyet okunamadı: “${l.cost}”` }); else ok.push({ sku: l.sku.trim(), cost: c.toString() }); });
  return { ok, bad };
}
