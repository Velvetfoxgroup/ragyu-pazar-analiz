import type { Pool } from 'pg';
import Decimal from 'decimal.js';

/**
 * Fiyat / stok / indirim olayları. Her yeni GÜVENİLİR (quality='ok') gözlem, aynı URL'nin bir önceki güvenilir gözlemiyle
 * karşılaştırılır; fark varsa `price_events` tablosuna ürün + rakip + zaman ile sorgulanabilir bir satır eklenir.
 * (migrations/010 içindeki geçmiş doldurma sorgusu da aynı kuralları uygular.)
 */
export type EventType = 'price_change' | 'stock_out' | 'stock_in' | 'discount_start' | 'discount_end' | 'discount_change';

export interface ObsLite {
  salePrice: string | null; unitPrice: string | null; listPrice: string | null; inStock: boolean | null; discountPct: string | null; campaign: string | null; observedAt: Date;
}
export interface EventDraft {
  type: EventType; isInitial: boolean; oldPrice: string | null; newPrice: string | null; oldUnitPrice: string | null; newUnitPrice: string | null;
  changePct: string | null; listPrice: string | null; discountPct: string | null; oldDiscountPct: string | null; campaign: string | null;
}

/** İndirim oranı (%): liste fiyatı satış fiyatından yüksekse (liste − satış) / liste × 100, aksi halde null. */
export function discountPct(list: Decimal.Value | null | undefined, sale: Decimal.Value | null | undefined): string | null {
  if (list === null || list === undefined || sale === null || sale === undefined || list === '' || sale === '') return null;
  const l = new Decimal(list), s = new Decimal(sale);
  if (!l.gt(0) || !s.gt(0) || !l.gt(s)) return null;
  return l.minus(s).div(l).mul(100).toDecimalPlaces(4).toString();
}

const d1 = (v: string | null) => (v === null ? null : new Decimal(v).toDecimalPlaces(1).toString());

export function deriveEvents(prev: ObsLite | null, cur: ObsLite): EventDraft[] {
  const base = { isInitial: !prev, oldPrice: null, newPrice: null, oldUnitPrice: null, newUnitPrice: null, changePct: null, listPrice: cur.listPrice, discountPct: cur.discountPct, oldDiscountPct: prev?.discountPct ?? null, campaign: cur.campaign };
  const out: EventDraft[] = [];
  if (prev && cur.salePrice && prev.salePrice && !new Decimal(cur.salePrice).eq(prev.salePrice)) {
    const o = new Decimal(prev.salePrice);
    out.push({ ...base, type: 'price_change', oldPrice: prev.salePrice, newPrice: cur.salePrice, oldUnitPrice: prev.unitPrice, newUnitPrice: cur.unitPrice,
      changePct: o.gt(0) ? new Decimal(cur.salePrice).minus(o).div(o).mul(100).toDecimalPlaces(4).toString() : null });
  }
  if (cur.inStock === false && (!prev || prev.inStock === true)) out.push({ ...base, type: 'stock_out' });
  if (cur.inStock === true && prev?.inStock === false) out.push({ ...base, type: 'stock_in' });
  if (cur.discountPct !== null && (!prev || prev.discountPct === null)) out.push({ ...base, type: 'discount_start' });
  if (cur.discountPct === null && prev?.discountPct != null) out.push({ ...base, type: 'discount_end' });
  if (cur.discountPct !== null && prev?.discountPct != null && d1(cur.discountPct) !== d1(prev.discountPct)) out.push({ ...base, type: 'discount_change' });
  return out;
}

const lite = (r: any): ObsLite => ({
  salePrice: r.sale_price === null ? null : String(r.sale_price), unitPrice: r.unit_price === null ? null : String(r.unit_price), listPrice: r.list_price === null ? null : String(r.list_price),
  inStock: r.in_stock, discountPct: r.discount_pct === null ? null : String(r.discount_pct), campaign: r.campaign, observedAt: new Date(r.observed_at),
});

/** Yeni kaydedilen gözlem için olayları yazar. Hata taramayı bozmaz (çağıran try/catch ile sarar). */
export async function recordEvents(db: Pool, observationId: string): Promise<EventDraft[]> {
  const cur = (await db.query('SELECT * FROM price_observations WHERE id=$1', [observationId])).rows[0];
  if (!cur || cur.quality !== 'ok') return [];
  const p = (await db.query(
    `SELECT * FROM price_observations WHERE tracked_url_id=$1 AND quality='ok' AND id<>$2 AND (observed_at, id) < ($3, $2) ORDER BY observed_at DESC, id DESC LIMIT 1`,
    [cur.tracked_url_id, cur.id, cur.observed_at])).rows[0];
  const evs = deriveEvents(p ? lite(p) : null, lite(cur));
  for (const e of evs) {
    await db.query(
      `INSERT INTO price_events(org_id,competitor_product_id,tracked_url_id,observation_id,event_type,occurred_at,prev_observed_at,is_initial,
          old_price,new_price,old_unit_price,new_unit_price,change_pct,list_price,discount_pct,old_discount_pct,campaign)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) ON CONFLICT (observation_id,event_type) DO NOTHING`,
      [cur.org_id, cur.competitor_product_id, cur.tracked_url_id, cur.id, e.type, cur.observed_at, p?.observed_at ?? null, e.isInitial,
        e.oldPrice, e.newPrice, e.oldUnitPrice, e.newUnitPrice, e.changePct, e.listPrice, e.discountPct, e.oldDiscountPct, e.campaign]);
  }
  return evs;
}

export interface EventRow { trackedUrlId: string; type: EventType; occurredAt: string; discountPct?: string | null; listPrice?: string | null; newPrice?: string | null; campaign?: string | null }
export interface Period { trackedUrlId: string; start: string; end: string | null; ongoing: boolean; maxDiscountPct?: string | null; discountPct?: string | null; listPrice?: string | null; salePrice?: string | null; campaign?: string | null }

/** Olaylardan dönemler: indirimli (kampanya) dönemler ve stokta olmayan dönemler. Bitiş olayı yoksa dönem sürüyor demektir. */
export function buildPeriods(events: EventRow[]): { campaigns: Period[]; stockouts: Period[] } {
  const byUrl = new Map<string, EventRow[]>();
  for (const e of events) (byUrl.get(e.trackedUrlId) ?? byUrl.set(e.trackedUrlId, []).get(e.trackedUrlId)!).push(e);
  const campaigns: Period[] = []; const stockouts: Period[] = [];
  for (const list of byUrl.values()) {
    list.sort((a, b) => new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime());
    let camp: Period | null = null; let out: Period | null = null;
    for (const e of list) {
      if (e.type === 'discount_start') { if (camp) campaigns.push({ ...camp, ongoing: false }); camp = { trackedUrlId: e.trackedUrlId, start: e.occurredAt, end: null, ongoing: true, discountPct: e.discountPct ?? null, maxDiscountPct: e.discountPct ?? null, listPrice: e.listPrice ?? null, salePrice: e.newPrice ?? null, campaign: e.campaign ?? null }; }
      else if (e.type === 'discount_change' && camp) { camp.discountPct = e.discountPct ?? camp.discountPct; if (e.discountPct && (!camp.maxDiscountPct || new Decimal(e.discountPct).gt(camp.maxDiscountPct))) camp.maxDiscountPct = e.discountPct; camp.listPrice = e.listPrice ?? camp.listPrice; }
      else if (e.type === 'discount_end' && camp) { campaigns.push({ ...camp, end: e.occurredAt, ongoing: false }); camp = null; }
      else if (e.type === 'stock_out') { if (out) stockouts.push({ ...out, ongoing: false }); out = { trackedUrlId: e.trackedUrlId, start: e.occurredAt, end: null, ongoing: true }; }
      else if (e.type === 'stock_in' && out) { stockouts.push({ ...out, end: e.occurredAt, ongoing: false }); out = null; }
    }
    if (camp) campaigns.push(camp); if (out) stockouts.push(out);
  }
  const byStart = (a: Period, b: Period) => new Date(b.start).getTime() - new Date(a.start).getTime();
  return { campaigns: campaigns.sort(byStart), stockouts: stockouts.sort(byStart) };
}
