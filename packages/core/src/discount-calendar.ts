import type { Pool } from 'pg';
import Decimal from 'decimal.js';
import { comparison } from './reports';
import { pricingReport, marginPct } from './pricing';
import { SeasonEvent, eventsForYear } from './season';

/**
 * Rakip indirim takvimi ve kampanya fırsat önerisi (pazarlama; yalnız MARKETING yetkisi).
 * "İndirim hamlesi" = rakip ürününde yeni başlayan indirim (liste fiyatı üstü çizili) YA DA fiyatın en az %5 düşmesi.
 * Sitenin ilk gözlemindeki hazır indirim hamle sayılmaz (ne zaman başladığı bilinmez). Hamleler `price_events` tablosundan gelir;
 * veri biriktikçe desenler netleşir: bir-iki haftalık veriyle hafta günü/bayram örüntüsü güvenilmez, ekranda da bu söylenir.
 */
export const MIN_DROP_PCT = 5;
export const TR_UTC_OFFSET_H = 3;
export const WEEKDAYS = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'] as const;

export interface Move {
  id: string; at: string; sourceId: string; sourceName: string; competitorProductId: string; trackedUrlId: string; title: string;
  kind: 'indirim' | 'fiyat_dusus'; depthPct: number; oldPrice: string | null; newPrice: string | null; newUnitPrice: string | null;
}

export async function discountMoves(db: Pool, orgId: string, since: Date, minDrop = MIN_DROP_PCT): Promise<Move[]> {
  const rows = (await db.query(
    `SELECT e.id, e.occurred_at, e.event_type, e.discount_pct, e.change_pct, e.old_price, e.new_price, e.list_price, e.new_unit_price, e.competitor_product_id, e.tracked_url_id,
            cp.title, s.id AS source_id, s.name AS source_name,
            (SELECT o.sale_price FROM price_observations o WHERE o.id=e.observation_id) AS obs_sale
       FROM price_events e JOIN competitor_products cp ON cp.id=e.competitor_product_id JOIN sources s ON s.id=cp.source_id
      WHERE e.org_id=$1 AND e.occurred_at >= $2 AND NOT e.is_initial
        AND (e.event_type='discount_start' OR (e.event_type='price_change' AND e.change_pct <= -$3::numeric
             AND NOT EXISTS (SELECT 1 FROM price_events d WHERE d.observation_id=e.observation_id AND d.event_type='discount_start')))
      ORDER BY e.occurred_at DESC`, [orgId, since.toISOString(), minDrop])).rows;
  return rows.map((r: any) => ({
    id: r.id, at: new Date(r.occurred_at).toISOString(), sourceId: r.source_id, sourceName: r.source_name, competitorProductId: r.competitor_product_id, trackedUrlId: r.tracked_url_id, title: r.title,
    kind: r.event_type === 'discount_start' ? 'indirim' : 'fiyat_dusus', depthPct: Number(new Decimal(r.event_type === 'discount_start' ? r.discount_pct : new Decimal(r.change_pct).neg()).toDecimalPlaces(1)),
    oldPrice: r.event_type === 'price_change' ? (r.old_price === null ? null : String(r.old_price)) : (r.list_price === null ? null : String(r.list_price)),
    newPrice: r.new_price === null ? (r.obs_sale === null ? null : String(r.obs_sale)) : String(r.new_price), newUnitPrice: r.new_unit_price === null ? null : String(r.new_unit_price) }));
}

/** Türkiye saatine göre hafta günü: 0 = Pazartesi … 6 = Pazar. */
export const weekdayTR = (iso: string) => (new Date(new Date(iso).getTime() + TR_UTC_OFFSET_H * 3600_000).getUTCDay() + 6) % 7;
const dayKey = (iso: string) => new Date(new Date(iso).getTime() + TR_UTC_OFFSET_H * 3600_000).toISOString().slice(0, 10);
const r1 = (n: number) => Math.round(n * 10) / 10;

export interface SourceCalendar { sourceId: string; name: string; moves: number; products: number; avgDepthPct: number | null; byWeekday: number[]; busiestDay: string | null; lastMoveAt: string | null }
export interface CalendarResult {
  total: number; weekdays: number[]; weekendSharePct: number | null; busiestDay: string | null; sources: SourceCalendar[];
  daily: { date: string; moves: number }[];
}
/** Saf: hamlelerden hafta günü dağılımı, rakip bazında özet ve günlük sayı. */
export function buildCalendar(moves: Move[]): CalendarResult {
  const weekdays = [0, 0, 0, 0, 0, 0, 0]; const bySrc = new Map<string, Move[]>(); const daily = new Map<string, number>();
  for (const m of moves) { weekdays[weekdayTR(m.at)]++; (bySrc.get(m.sourceId) ?? bySrc.set(m.sourceId, []).get(m.sourceId)!).push(m); const k = dayKey(m.at); daily.set(k, (daily.get(k) ?? 0) + 1); }
  const top = (a: number[]) => { const mx = Math.max(...a); return mx > 0 ? WEEKDAYS[a.indexOf(mx)] : null; };
  const sources = [...bySrc.values()].map((l) => {
    const wd = [0, 0, 0, 0, 0, 0, 0]; for (const m of l) wd[weekdayTR(m.at)]++;
    return { sourceId: l[0].sourceId, name: l[0].sourceName, moves: l.length, products: new Set(l.map((m) => m.competitorProductId)).size, avgDepthPct: l.length ? r1(l.reduce((a, m) => a + m.depthPct, 0) / l.length) : null,
      byWeekday: wd, busiestDay: top(wd), lastMoveAt: l.map((m) => m.at).sort().pop() ?? null };
  }).sort((a, b) => b.moves - a.moves);
  const total = moves.length;
  return { total, weekdays, weekendSharePct: total ? r1(((weekdays[5] + weekdays[6]) / total) * 100) : null, busiestDay: top(weekdays), sources,
    daily: [...daily.entries()].map(([date, n]) => ({ date, moves: n })).sort((a, b) => a.date.localeCompare(b.date)) };
}

export interface SeasonPattern { id: string; label: string; start: string; end: string; windowStart: string; days: number; moves: number; perDay: number; normalPerDay: number | null; ratio: number | null }
/** Saf: özel gün pencerelerindeki günlük hamle sayısını diğer günlerle kıyaslar. Verinin başladığı günden önceki günler sayılmaz. */
export function seasonPatterns(moves: Move[], events: SeasonEvent[], dataFrom: string, today: string): { patterns: SeasonPattern[]; normalPerDay: number | null; dataDays: number } {
  const dayMs = 86400_000; const d = (s: string) => new Date(s + 'T00:00:00Z').getTime();
  const dataDays = Math.max(0, Math.round((d(today) - d(dataFrom)) / dayMs) + 1);
  const inRange = events.filter((e) => e.windowStart <= today && e.end >= dataFrom).map((e) => { const a = e.windowStart < dataFrom ? dataFrom : e.windowStart; const b = e.end > today ? today : e.end; return { e, a, b, days: Math.round((d(b) - d(a)) / dayMs) + 1 }; });
  const inWin = (k: string) => inRange.some((x) => k >= x.a && k <= x.b);
  const normalMoves = moves.filter((m) => !inWin(dayKey(m.at))).length;
  let allDays = dataDays; for (const x of inRange) allDays -= x.days;
  const normalPerDay = allDays > 0 ? normalMoves / allDays : null;
  const patterns = inRange.map(({ e, a, b, days }) => {
    const n = moves.filter((m) => { const k = dayKey(m.at); return k >= a && k <= b; }).length; const per = n / days;
    return { id: e.id, label: e.label, start: e.start, end: e.end, windowStart: a, days, moves: n, perDay: r1(per), normalPerDay: normalPerDay === null ? null : r1(normalPerDay), ratio: normalPerDay && normalPerDay > 0 ? r1(per / normalPerDay) : null };
  });
  return { patterns, normalPerDay: normalPerDay === null ? null : r1(normalPerDay), dataDays };
}

export async function discountCalendar(db: Pool, orgId: string, days = 90, now = new Date()) {
  const win = [30, 90, 180].includes(days) ? days : 90;
  const since = new Date(now.getTime() - win * 86400_000);
  const moves = await discountMoves(db, orgId, since);
  const first = (await db.query(`SELECT min(observed_at) AS a FROM price_observations WHERE org_id=$1 AND quality='ok'`, [orgId])).rows[0].a;
  const dataSince = first ? new Date(first) : null;
  const from = dataSince && dataSince > since ? dataSince : since;
  const today = dayKey(now.toISOString()); const dataFrom = dayKey(from.toISOString());
  const y = now.getUTCFullYear(); const events = [y - 1, y].flatMap(eventsForYear);
  const cal = buildCalendar(moves); const season = seasonPatterns(moves, events, dataFrom, today);
  const dataDays = season.dataDays;
  return { windowDays: win, dataDays, dataSince: dataSince?.toISOString() ?? null,
    reliable: dataDays >= 28 ? 'good' : dataDays >= 14 ? 'fair' : 'low' as 'good' | 'fair' | 'low',
    ...cal, season: season.patterns, normalPerDay: season.normalPerDay, recent: moves.slice(0, 60) };
}

export interface Opportunity {
  variantId: string; productName: string; code: string; sku: string; sourceName: string; rivalTitle: string; kind: Move['kind']; rivalDepthPct: number; movedAt: string;
  rivalUnit: string; rivalPackPrice: string; ownPrice: string; ownUnit: string; gapPct: string; status: 'behind' | 'ahead';
  counterPrice: string | null; counterDiscountPct: string | null; lowestPrice: string | null; marginAtCounter: string | null; limited: boolean; note: string;
}
const r2 = (x: Decimal) => x.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

/**
 * Rakibin son günlerde indirim yaptığı ve hâlâ sürdürdüğü ürünlerde Ragyu fiyatının durumu ve karşı kampanya önerisi.
 * Karşı fiyat = rakibin TL/kg'ına eşitleme; maliyet/marj alt sınırı tanımlıysa onun altına inilmez (öneri sınırlı kalır). Fiyat otomatik değişmez.
 */
export async function campaignOpportunities(db: Pool, orgId: string, days = 7, now = new Date()): Promise<{ days: number; rows: Opportunity[]; summary: { behind: number; ahead: number; moves: number } }> {
  const d = [3, 7, 14, 30].includes(days) ? days : 7;
  const moves = await discountMoves(db, orgId, new Date(now.getTime() - d * 86400_000));
  const comp = await comparison(db, orgId, { stock: 'all' });
  const pr = new Map((await pricingReport(db, orgId, { stock: 'all' })).rows.map((r) => [r.variantId, r]));
  const byCp = new Map<string, Move>();   // ürün başına en yeni hamle (liste yeniden eskiye sıralı; eskiden yeniye yazarak en yeni kalır)
  for (const m of [...moves].reverse()) byCp.set(m.competitorProductId, m);
  const out: Opportunity[] = [];
  for (const v of comp.rows) {
    if (!v.ownPrice || !v.ownUnitPrice) continue;
    for (const o of v.offers) {
      const m = byCp.get(o.competitorProductId); if (!m || !o.eligible || o.inStock === false || !o.unitPrice || !o.salePrice) continue;
      // Hâlâ sürüyor mu: indirim hâlâ görünüyor ya da fiyat hamledeki seviyede.
      const stillDisc = o.listPrice !== null && new Decimal(o.listPrice).gt(o.salePrice);
      const stillLow = m.newPrice !== null && new Decimal(o.salePrice).lte(new Decimal(m.newPrice).mul('1.001'));
      if (!(m.kind === 'indirim' ? stillDisc || stillLow : stillLow)) continue;
      const own = new Decimal(v.ownPrice), ownU = new Decimal(v.ownUnitPrice), rivalU = new Decimal(o.unitPrice);
      const packKg = own.div(ownU); const rivalPack = r2(rivalU.mul(packKg));
      const gap = ownU.minus(rivalU).div(rivalU).mul(100);
      const p = pr.get(v.variantId); const lowest = p?.suggestion.lowestPrice ? new Decimal(p.suggestion.lowestPrice) : null; const cost = p?.settings.cost ?? null;
      let status: Opportunity['status'] = 'behind'; let counter: Decimal | null = null; let limited = false; let note: string;
      if (ownU.lte(rivalU)) { status = 'ahead'; note = `${m.sourceName} %${m.depthPct} indirim yaptı ama fiyatın hâlâ ondan düşük ya da eşit. Bunu kampanya mesajında öne çıkarabilirsin.`; }
      else {
        counter = rivalPack; if (lowest && counter.lt(lowest)) { counter = lowest; limited = true; }
        if (counter.gte(own)) { counter = null; note = `${m.sourceName} indirim yaptı; ama maliyet/marj alt sınırın (${lowest ? r2(lowest).toString() : '—'} TL) şu anki fiyatının altına inmeye izin vermiyor. Fiyat yerine hediye/paket gibi bir kampanya düşünebilirsin.`; limited = true; }
        else note = limited
          ? `${m.sourceName} %${m.depthPct} indirim yaptı. Fiyatı eşitlemek marj alt sınırının altına düşürür; en fazla ${r2(counter).toString()} TL'ye inebilirsin (rakipten hâlâ biraz pahalı kalırsın).`
          : `${m.sourceName} %${m.depthPct} indirim yaptı ve fiyatın %${r1(Number(gap))} daha yüksek. Karşı kampanya: ${r2(counter).toString()} TL (rakibin TL/kg'ına eşit).`;
      }
      out.push({ variantId: v.variantId, productName: v.name, code: v.code, sku: v.sku, sourceName: m.sourceName, rivalTitle: m.title, kind: m.kind, rivalDepthPct: m.depthPct, movedAt: m.at,
        rivalUnit: rivalU.toDecimalPlaces(2).toString(), rivalPackPrice: rivalPack.toString(), ownPrice: own.toString(), ownUnit: ownU.toDecimalPlaces(2).toString(), gapPct: gap.toDecimalPlaces(1).toString(), status,
        counterPrice: counter ? r2(counter).toString() : null, counterDiscountPct: counter ? own.minus(counter).div(own).mul(100).toDecimalPlaces(1).toString() : null,
        lowestPrice: lowest ? r2(lowest).toString() : null, marginAtCounter: counter && cost ? marginPct(counter, cost) : null, limited, note });
    }
  }
  out.sort((a, b) => (a.status === b.status ? Number(b.gapPct) - Number(a.gapPct) : a.status === 'behind' ? -1 : 1));
  return { days: d, rows: out, summary: { behind: out.filter((x) => x.status === 'behind').length, ahead: out.filter((x) => x.status === 'ahead').length, moves: moves.length } };
}
