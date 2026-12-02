import type { Pool } from 'pg';
import Decimal from 'decimal.js';

/**
 * Fiyat değişikliği tespit edilen siteler.
 * Bir URL'nin yeni gözleminin birim fiyatı (TL/kg), AYNI URL'nin bir önceki GÜVENİLİR (quality='ok') gözleminden
 * farklıysa değişiklik sayılır. Başarısız taramalar gözlem üretmez; inceleme bekleyen / geçersiz gözlemler ve
 * gramajı belirsiz olanlar (unit_price yok) değişiklik üretmez. Yalnızca gramaj düzeltmesinden doğan fark
 * (paket fiyatı aynı, gramaj farklı) fiyat değişikliği değildir.
 */
export const SCAN_GAP_MINUTES = 30;
export const ALLOWED_WINDOW_HOURS = [24, 168, 720] as const;

export interface PriceChange {
  observationId: string; scrapeRunId: string | null; sourceId: string; sourceName: string; trackedUrlId: string; url: string; title: string;
  oldUnitPrice: string; newUnitPrice: string; per: 'kg' | 'l'; changePct: string; direction: 'up' | 'down';
  oldSalePrice: string | null; newSalePrice: string | null; observedAt: string; previousObservedAt: string;
}
export interface ScanSummary { sourceId: string; sourceName: string; startedAt: string; endedAt: string; checked: number; failed: number; review: number; changed: number; up: number; down: number }
export interface SourceChangeSummary {
  sourceId: string; name: string; lastScanAt: string | null; checked: number; failed: number; changed: number; up: number; down: number;
  pendingReview: number; changes: PriceChange[];
}

const per = (u: string | null) => (u === 'ml' ? 'l' : 'kg') as 'kg' | 'l';

export async function priceChanges(db: Pool, orgId: string, opts: { windowHours?: number; now?: Date; maxPerSource?: number; scanLimit?: number } = {}) {
  const hours = opts.windowHours && ALLOWED_WINDOW_HOURS.includes(opts.windowHours as any) ? opts.windowHours : 168;
  const now = opts.now ?? new Date(); const since = new Date(now.getTime() - hours * 3600_000);
  const maxPer = opts.maxPerSource ?? 200;

  // Önceki güvenilir gözlem pencerenin dışında olabilir; LAG tüm güvenilir geçmiş üzerinde hesaplanır.
  const ch = await db.query(
    `WITH touched AS (SELECT DISTINCT tracked_url_id FROM price_observations WHERE org_id=$1 AND observed_at >= $2 AND observed_at <= $3),
     ok AS (
       SELECT o.id, o.scrape_run_id, o.tracked_url_id, o.observed_at, o.sale_price, o.unit_price, o.base_unit, o.base_qty, o.url, o.product_title, o.competitor_product_id,
              LAG(o.unit_price) OVER w AS p_up, LAG(o.sale_price) OVER w AS p_sale, LAG(o.base_unit) OVER w AS p_unit, LAG(o.base_qty) OVER w AS p_qty, LAG(o.observed_at) OVER w AS p_at
         FROM price_observations o
        WHERE o.org_id=$1 AND o.quality='ok' AND o.unit_price IS NOT NULL AND o.tracked_url_id IN (SELECT tracked_url_id FROM touched)
       WINDOW w AS (PARTITION BY o.tracked_url_id ORDER BY o.observed_at, o.id))
     SELECT ok.*, s.id AS source_id, s.name AS source_name, cp.title AS cp_title
       FROM ok JOIN competitor_products cp ON cp.id=ok.competitor_product_id JOIN sources s ON s.id=cp.source_id
      WHERE ok.observed_at >= $2 AND ok.observed_at <= $3 AND ok.p_up IS NOT NULL AND ok.p_unit = ok.base_unit
        AND round(ok.unit_price, 2) <> round(ok.p_up, 2)
        AND NOT (ok.sale_price = ok.p_sale AND ok.base_qty IS DISTINCT FROM ok.p_qty)
      ORDER BY ok.observed_at DESC`, [orgId, since, now]);

  const changes: PriceChange[] = ch.rows.map((r) => {
    const o = new Decimal(r.p_up); const nw = new Decimal(r.unit_price);
    return { observationId: r.id, scrapeRunId: r.scrape_run_id, sourceId: r.source_id, sourceName: r.source_name, trackedUrlId: r.tracked_url_id, url: r.url, title: r.cp_title ?? r.product_title,
      oldUnitPrice: o.toDecimalPlaces(2).toString(), newUnitPrice: nw.toDecimalPlaces(2).toString(), per: per(r.base_unit),
      changePct: nw.minus(o).div(o).mul(100).toDecimalPlaces(1).toString(), direction: nw.gt(o) ? 'up' : 'down',
      oldSalePrice: r.p_sale, newSalePrice: r.sale_price, observedAt: new Date(r.observed_at).toISOString(), previousObservedAt: new Date(r.p_at).toISOString() } as PriceChange;
  });

  const src = await db.query(
    `SELECT s.id, s.name,
       (SELECT max(started_at) FROM scrape_runs r JOIN tracked_urls t ON t.id=r.tracked_url_id WHERE t.source_id=s.id) AS last_scan_at
       FROM sources s WHERE s.org_id=$1 AND s.active ORDER BY s.name`, [orgId]);
  const runs = await db.query(
    `SELECT r.id, r.status, r.started_at, r.finished_at, t.source_id FROM scrape_runs r JOIN tracked_urls t ON t.id=r.tracked_url_id
      WHERE r.org_id=$1 AND r.started_at >= $2 AND r.started_at <= $3 AND (t.active OR r.status <> 'error') ORDER BY r.started_at`, [orgId, since, now]);
  // incelemede bekleyen fiyat sıçramaları: değişiklik sayılmaz, ama görünür kalır
  const pend = await db.query(
    `SELECT cp.source_id, count(*)::int AS n FROM price_observations o JOIN competitor_products cp ON cp.id=o.competitor_product_id
      WHERE o.org_id=$1 AND o.observed_at >= $2 AND o.observed_at <= $3 AND o.quality='review' AND o.quality_reasons::text LIKE '%price_jump%' GROUP BY cp.source_id`, [orgId, since, now]);
  const pendBy = new Map<string, number>(pend.rows.map((r) => [r.source_id, r.n]));

  const runById = new Map<string, { sourceId: string }>(runs.rows.map((r) => [r.id, { sourceId: r.source_id }]));
  const changesByRun = new Map<string, PriceChange[]>();
  for (const c of changes) if (c.scrapeRunId) (changesByRun.get(c.scrapeRunId) ?? changesByRun.set(c.scrapeRunId, []).get(c.scrapeRunId)!).push(c);
  void runById;

  const sources: SourceChangeSummary[] = src.rows.map((s) => {
    const mine = changes.filter((c) => c.sourceId === s.id); const myRuns = runs.rows.filter((r) => r.source_id === s.id);
    return { sourceId: s.id, name: s.name, lastScanAt: s.last_scan_at ? new Date(s.last_scan_at).toISOString() : null,
      checked: myRuns.filter((r) => r.status === 'ok' || r.status === 'review').length, failed: myRuns.filter((r) => r.status === 'error').length,
      changed: mine.length, up: mine.filter((c) => c.direction === 'up').length, down: mine.filter((c) => c.direction === 'down').length,
      pendingReview: pendBy.get(s.id) ?? 0, changes: mine.slice(0, maxPer) };
  }).sort((a, b) => b.changed - a.changed || a.name.localeCompare(b.name, 'tr'));

  // Tarama geçmişi: aynı kaynağın birbirine SCAN_GAP_MINUTES içinde yapılan kontrolleri bir "tarama" sayılır.
  const scans: ScanSummary[] = [];
  const open = new Map<string, ScanSummary & { _last: number }>();
  const nameOf = new Map<string, string>(src.rows.map((s) => [s.id, s.name]));
  for (const r of runs.rows) {
    const t = new Date(r.started_at).getTime(); let sc = open.get(r.source_id);
    if (!sc || t - sc._last > SCAN_GAP_MINUTES * 60_000) {
      sc = { sourceId: r.source_id, sourceName: nameOf.get(r.source_id) ?? '—', startedAt: new Date(r.started_at).toISOString(), endedAt: new Date(r.started_at).toISOString(), checked: 0, failed: 0, review: 0, changed: 0, up: 0, down: 0, _last: t };
      open.set(r.source_id, sc); scans.push(sc);
    }
    sc._last = t; sc.endedAt = new Date(r.finished_at ?? r.started_at).toISOString();
    if (r.status === 'error') sc.failed++; else { sc.checked++; if (r.status === 'review') sc.review++; }
    for (const c of changesByRun.get(r.id) ?? []) { sc.changed++; if (c.direction === 'up') sc.up++; else sc.down++; }
  }
  const history = scans.map(({ _last, ...x }: any) => x as ScanSummary).sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, opts.scanLimit ?? 20);

  return {
    window: { hours, since: since.toISOString(), until: now.toISOString() },
    totals: { changed: changes.length, up: changes.filter((c) => c.direction === 'up').length, down: changes.filter((c) => c.direction === 'down').length,
      sourcesWithChange: sources.filter((s) => s.changed > 0).length, sourcesScanned: sources.filter((s) => s.checked + s.failed > 0).length },
    sources, scans: history,
    note: 'Değişiklik: aynı URL’nin güvenilir son gözlemine göre TL/kg farkı. Başarısız tarama, inceleme bekleyen ve gramajı belirsiz gözlemler değişiklik sayılmaz.',
  };
}
