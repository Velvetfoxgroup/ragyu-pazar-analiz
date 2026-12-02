import type { Pool } from 'pg';
import Decimal from 'decimal.js';
import { parsePrice } from './units';

/**
 * Mevsim / bayram analizi. Her özel gün için bir pencere (günün N gün öncesi → bitişi) ve ondan önceki 28 günlük "normal dönem" tanımlanır;
 * rakiplerin ortalama TL/kg fiyatının pencerede normal döneme göre değişimi hesaplanır. Geçen yılın aynı özel günüyle kıyas,
 * CSV ile yüklenen geçmiş fiyatlardan (season_history) yapılır. Dini bayramların tarihi yıldan yıla kayar; tarihler Diyanet takvimine göre ±1 gün yaklaşıktır.
 */
export interface SeasonEventDef { key: string; label: string; leadDays: number }
export const SEASON_EVENTS: SeasonEventDef[] = [
  { key: 'ramazan', label: 'Ramazan ayı', leadDays: 7 }, { key: 'ramazan_bayrami', label: 'Ramazan Bayramı', leadDays: 7 }, { key: 'kurban_bayrami', label: 'Kurban Bayramı', leadDays: 14 },
  { key: 'yilbasi', label: 'Yılbaşı', leadDays: 10 }, { key: 'sevgililer', label: 'Sevgililer Günü', leadDays: 5 }, { key: 'anneler', label: 'Anneler Günü', leadDays: 7 },
  { key: 'babalar', label: 'Babalar Günü', leadDays: 7 }, { key: 'cumhuriyet', label: 'Cumhuriyet Bayramı', leadDays: 3 }, { key: 'efsane_cuma', label: 'Efsane Cuma (Black Friday)', leadDays: 7 },
];
// Hicri takvime bağlı günler (başlangıç, bitiş), Diyanet takvimine göre yaklaşık.
const HIJRI: Record<number, { ramazan: [string, string]; ramazan_bayrami: [string, string]; kurban_bayrami: [string, string] }> = {
  2023: { ramazan: ['2023-03-23', '2023-04-20'], ramazan_bayrami: ['2023-04-21', '2023-04-23'], kurban_bayrami: ['2023-06-28', '2023-07-01'] },
  2024: { ramazan: ['2024-03-11', '2024-04-09'], ramazan_bayrami: ['2024-04-10', '2024-04-12'], kurban_bayrami: ['2024-06-16', '2024-06-19'] },
  2025: { ramazan: ['2025-03-01', '2025-03-29'], ramazan_bayrami: ['2025-03-30', '2025-04-01'], kurban_bayrami: ['2025-06-06', '2025-06-09'] },
  2026: { ramazan: ['2026-02-19', '2026-03-19'], ramazan_bayrami: ['2026-03-20', '2026-03-22'], kurban_bayrami: ['2026-05-27', '2026-05-30'] },
  2027: { ramazan: ['2027-02-09', '2027-03-08'], ramazan_bayrami: ['2027-03-09', '2027-03-11'], kurban_bayrami: ['2027-05-16', '2027-05-19'] },
  2028: { ramazan: ['2028-01-28', '2028-02-25'], ramazan_bayrami: ['2028-02-26', '2028-02-28'], kurban_bayrami: ['2028-05-05', '2028-05-08'] },
  2029: { ramazan: ['2029-01-16', '2029-02-13'], ramazan_bayrami: ['2029-02-14', '2029-02-16'], kurban_bayrami: ['2029-04-24', '2029-04-27'] },
  2030: { ramazan: ['2030-01-05', '2030-02-03'], ramazan_bayrami: ['2030-02-04', '2030-02-06'], kurban_bayrami: ['2030-04-14', '2030-04-17'] },
};
const iso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400_000);
/** Ayın n'inci günü (0=Pazar … 6=Cumartesi) */
function nthWeekday(y: number, m: number, wd: number, n: number) { const f = utc(y, m, 1); return addDays(f, ((wd - f.getUTCDay() + 7) % 7) + (n - 1) * 7); }

export interface SeasonEvent { key: string; label: string; year: number; start: string; end: string; windowStart: string; baselineStart: string; baselineEnd: string; approx: boolean; id: string }
export function eventsForYear(year: number): SeasonEvent[] {
  const raw: [string, string, string, boolean][] = [];
  const h = HIJRI[year]; if (h) for (const k of ['ramazan', 'ramazan_bayrami', 'kurban_bayrami'] as const) raw.push([k, h[k][0], h[k][1], true]);
  raw.push(['yilbasi', `${year}-12-31`, iso(utc(year + 1, 1, 1)), false], ['sevgililer', `${year}-02-14`, `${year}-02-14`, false], ['cumhuriyet', `${year}-10-29`, `${year}-10-29`, false]);
  const mom = nthWeekday(year, 5, 0, 2), dad = nthWeekday(year, 6, 0, 3); raw.push(['anneler', iso(mom), iso(mom), false], ['babalar', iso(dad), iso(dad), false]);
  const bf = addDays(nthWeekday(year, 11, 4, 4), 1); raw.push(['efsane_cuma', iso(bf), iso(addDays(bf, 3)), false]); // Şükran Günü sonrası Cuma, 4 gün
  return raw.map(([key, s, e, approx]) => {
    const def = SEASON_EVENTS.find((x) => x.key === key)!; const ws = addDays(new Date(s + 'T00:00:00Z'), -def.leadDays);
    return { key, label: def.label, year, start: s, end: e, windowStart: iso(ws), baselineStart: iso(addDays(ws, -28)), baselineEnd: iso(addDays(ws, -1)), approx, id: `${key}-${year}` };
  }).sort((a, b) => a.start.localeCompare(b.start));
}
/** Verilen günden ±~13 ay içindeki özel günler (geçmiş ve gelecek). */
export function listEvents(now = new Date()): (SeasonEvent & { status: 'past' | 'ongoing' | 'upcoming'; daysTo: number })[] {
  const y = now.getUTCFullYear(); const today = iso(now);
  return [y - 1, y, y + 1].flatMap(eventsForYear).filter((e) => e.end >= iso(addDays(now, -400)) && e.start <= iso(addDays(now, 400)))
    .map((e) => ({ ...e, status: (e.end < today ? 'past' : e.windowStart <= today ? 'ongoing' : 'upcoming') as 'past' | 'ongoing' | 'upcoming', daysTo: Math.round((new Date(e.windowStart + 'T00:00:00Z').getTime() - now.getTime()) / 86400_000) }))
    .sort((a, b) => a.start.localeCompare(b.start));
}

export interface PairAgg { source: string; code: string; win: number | null; base: number | null }
export interface SourceStat { source: string; compared: number; avgChangePct: string | null; up: number; down: number }
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const r1 = (v: number | null) => (v === null ? null : new Decimal(v).toDecimalPlaces(1).toString());
/** Saf toplama: (rakip, ürün) çiftlerinin pencere/normal dönem ortalamalarından rakip bazında ortalama değişim %. */
export function aggregateChange(pairs: PairAgg[]): { sources: SourceStat[]; overall: SourceStat } {
  const by = new Map<string, number[]>();
  for (const p of pairs) if (p.win !== null && p.base !== null && p.base > 0) (by.get(p.source) ?? by.set(p.source, []).get(p.source)!).push((p.win - p.base) / p.base * 100);
  const stat = (name: string, v: number[]): SourceStat => ({ source: name, compared: v.length, avgChangePct: r1(mean(v)), up: v.filter((x) => x > 0.5).length, down: v.filter((x) => x < -0.5).length });
  const sources = [...by.entries()].map(([n, v]) => stat(n, v)).sort((a, b) => a.source.localeCompare(b.source, 'tr'));
  return { sources, overall: stat('Tümü', [...by.values()].flat()) };
}
/** Yıllık fark: aynı (rakip, ürün) için bu yılın pencere ortalaması / geçen yılın pencere ortalaması − 1. */
export function aggregateYoy(cur: PairAgg[], prev: PairAgg[]): { sources: { source: string; compared: number; yoyPct: string | null }[]; overall: { compared: number; yoyPct: string | null } } {
  const pm = new Map(prev.filter((p) => p.win !== null && p.win > 0).map((p) => [`${p.source.toLowerCase()}|${p.code.toLowerCase()}`, p.win!]));
  const by = new Map<string, { name: string; v: number[] }>();
  for (const c of cur) { const k = `${c.source.toLowerCase()}|${c.code.toLowerCase()}`; const pw = pm.get(k); if (c.win === null || pw === undefined) continue; (by.get(c.source.toLowerCase()) ?? by.set(c.source.toLowerCase(), { name: c.source, v: [] }).get(c.source.toLowerCase())!).v.push((c.win - pw) / pw * 100); }
  const all = [...by.values()].flatMap((x) => x.v);
  return { sources: [...by.values()].map((x) => ({ source: x.name, compared: x.v.length, yoyPct: r1(mean(x.v)) })).sort((a, b) => a.source.localeCompare(b.source, 'tr')), overall: { compared: all.length, yoyPct: r1(mean(all)) } };
}

async function currentPairs(db: Pool, orgId: string, e: SeasonEvent): Promise<{ pairs: PairAgg[]; winObs: number; baseObs: number }> {
  const rows = (await db.query(
    `SELECT s.name AS source, p.code, avg(o.unit_price) FILTER (WHERE o.observed_at >= $2::date AND o.observed_at < $3::date + 1) AS win,
            avg(o.unit_price) FILTER (WHERE o.observed_at >= $4::date AND o.observed_at < $5::date + 1) AS base,
            count(*) FILTER (WHERE o.observed_at >= $2::date AND o.observed_at < $3::date + 1)::int AS wn, count(*) FILTER (WHERE o.observed_at >= $4::date AND o.observed_at < $5::date + 1)::int AS bn
       FROM price_observations o JOIN competitor_products cp ON cp.id=o.competitor_product_id JOIN sources s ON s.id=cp.source_id
       JOIN product_links l ON l.competitor_product_id=cp.id AND l.status='approved' JOIN product_variants v ON v.id=l.variant_id JOIN products p ON p.id=v.product_id
      WHERE o.org_id=$1 AND o.quality='ok' AND o.unit_price IS NOT NULL AND o.observed_at >= $4::date AND o.observed_at < $3::date + 1
        AND NOT EXISTS (SELECT 1 FROM sellers sl WHERE sl.id=cp.seller_id AND sl.is_self)
      GROUP BY s.name, p.code`, [orgId, e.windowStart, e.end, e.baselineStart, e.baselineEnd])).rows;
  return { pairs: rows.map((r) => ({ source: r.source, code: r.code, win: r.win === null ? null : Number(r.win), base: r.base === null ? null : Number(r.base) })), winObs: rows.reduce((a, r) => a + r.wn, 0), baseObs: rows.reduce((a, r) => a + r.bn, 0) };
}
async function historyPairs(db: Pool, orgId: string, e: SeasonEvent): Promise<{ pairs: PairAgg[]; winObs: number; baseObs: number }> {
  const rows = (await db.query(
    `SELECT source_name AS source, product_code AS code, avg(unit_price) FILTER (WHERE price_date BETWEEN $2::date AND $3::date) AS win, avg(unit_price) FILTER (WHERE price_date BETWEEN $4::date AND $5::date) AS base,
            count(*) FILTER (WHERE price_date BETWEEN $2::date AND $3::date)::int AS wn, count(*) FILTER (WHERE price_date BETWEEN $4::date AND $5::date)::int AS bn
       FROM season_history WHERE org_id=$1 AND price_date BETWEEN $4::date AND $3::date GROUP BY source_name, product_code`, [orgId, e.windowStart, e.end, e.baselineStart, e.baselineEnd])).rows;
  return { pairs: rows.map((r) => ({ source: r.source, code: r.code, win: r.win === null ? null : Number(r.win), base: r.base === null ? null : Number(r.base) })), winObs: rows.reduce((a, r) => a + r.wn, 0), baseObs: rows.reduce((a, r) => a + r.bn, 0) };
}

export interface SeasonReport {
  event: SeasonEvent & { status: 'past' | 'ongoing' | 'upcoming' }; prevEvent: SeasonEvent | null;
  current: { hasData: boolean; winObs: number; baseObs: number; sources: SourceStat[]; overall: SourceStat; priceChanges: Record<string, number>; stockouts: Record<string, number> };
  previous: { hasData: boolean; winObs: number; baseObs: number; sources: SourceStat[]; overall: SourceStat };
  yoy: ReturnType<typeof aggregateYoy>;
}
export async function seasonReport(db: Pool, orgId: string, eventId: string, now = new Date()): Promise<SeasonReport | null> {
  const m = /^([a-z_]+)-(\d{4})$/.exec(eventId); if (!m) return null;
  const e = eventsForYear(Number(m[2])).find((x) => x.key === m[1]); if (!e) return null;
  const prevE = eventsForYear(e.year - 1).find((x) => x.key === e.key) ?? null; const today = iso(now);
  const cur = await currentPairs(db, orgId, e); const prev = prevE ? await historyPairs(db, orgId, prevE) : { pairs: [], winObs: 0, baseObs: 0 };
  const evs = (await db.query(
    `SELECT s.name AS source, ev.event_type, count(*)::int AS n FROM price_events ev JOIN competitor_products cp ON cp.id=ev.competitor_product_id JOIN sources s ON s.id=cp.source_id
      WHERE ev.org_id=$1 AND NOT ev.is_initial AND ev.event_type IN ('price_change','stock_out') AND ev.occurred_at >= $2::date AND ev.occurred_at < $3::date + 1 GROUP BY s.name, ev.event_type`, [orgId, e.windowStart, e.end])).rows;
  const priceChanges: Record<string, number> = {}, stockouts: Record<string, number> = {};
  for (const r of evs) (r.event_type === 'price_change' ? priceChanges : stockouts)[r.source] = r.n;
  const ca = aggregateChange(cur.pairs), pa = aggregateChange(prev.pairs);
  return { event: { ...e, status: e.end < today ? 'past' : e.windowStart <= today ? 'ongoing' : 'upcoming' }, prevEvent: prevE,
    current: { hasData: cur.winObs > 0 && cur.baseObs > 0, winObs: cur.winObs, baseObs: cur.baseObs, ...ca, priceChanges, stockouts },
    previous: { hasData: prev.winObs > 0 && prev.baseObs > 0, winObs: prev.winObs, baseObs: prev.baseObs, ...pa }, yoy: aggregateYoy(cur.pairs, prev.pairs) };
}

/** Geçmiş yıl CSV satırları (başlık dahil, ayracı çağıran çözer). Tarih: gg.aa.yyyy, gg/aa/yyyy veya yyyy-aa-gg. Fiyat TL/kg. */
export function parseHistoryRows(raw: string[][]): { ok: { date: string; source: string; code: string; price: string }[]; bad: { line: number; reason: string }[]; headerError: string | null } {
  const norm = (x: string) => String(x ?? '').toLocaleLowerCase('tr-TR').replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const head = (raw[0] ?? []).map(norm); const col = (names: string[]) => head.findIndex((h) => names.includes(h));
  const cD = col(['tarih', 'date']), cS = col(['rakip', 'satici', 'site', 'kaynak', 'source']), cC = col(['urun_kodu', 'kod', 'product_code', 'sku']), cP = col(['tl_kg', 'fiyat', 'kg_fiyati', 'birim_fiyat', 'price', 'tl_kg_fiyat']);
  if (cD < 0 || cS < 0 || cC < 0 || cP < 0) return { ok: [], bad: [], headerError: 'Başlıklar eksik. Gerekli sütunlar: Tarih, Rakip, Ürün Kodu, TL/kg.' };
  const ok: { date: string; source: string; code: string; price: string }[] = []; const bad: { line: number; reason: string }[] = [];
  for (let i = 1; i < raw.length; i++) {
    const r = raw[i]; const ds = String(r[cD] ?? '').trim(); let date: string | null = null;
    let m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(ds); if (m) date = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; else if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ds))) date = `${m[1]}-${m[2]}-${m[3]}`;
    if (date && (isNaN(new Date(date + 'T00:00:00Z').getTime()) || iso(new Date(date + 'T00:00:00Z')) !== date)) date = null;
    const source = String(r[cS] ?? '').trim(), code = String(r[cC] ?? '').trim(), price = parsePrice(r[cP]);
    if (!date) bad.push({ line: i + 1, reason: `Tarih okunamadı: “${ds}”` }); else if (!source) bad.push({ line: i + 1, reason: 'Rakip boş.' }); else if (!code) bad.push({ line: i + 1, reason: 'Ürün kodu boş.' });
    else if (!price || !price.gt(0)) bad.push({ line: i + 1, reason: `Fiyat okunamadı: “${r[cP] ?? ''}”` }); else ok.push({ date, source, code, price: price.toString() });
  }
  return { ok, bad, headerError: null };
}
