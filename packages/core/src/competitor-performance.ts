import type { Pool } from 'pg';
import Decimal from 'decimal.js';

/**
 * Rakip performansı: her rakip site için seçilen dönemde
 *  - fiyatını ne kadar sık değiştirdiği (price_events: price_change, ilk gözlem hariç),
 *  - hangi ürünlerde sık stoksuz kaldığı (price_events: stock_out + güvenilir gözlemlerde stokta olmama oranı).
 * Yalnızca okur; mevcut tablolara dokunmaz.
 */
export interface StockProduct {
  competitorProductId: string; title: string; ragyuProduct: string | null; ragyuCode: string | null;
  stockouts: number; outRatePct: string | null; currentlyOut: boolean | null; lastOutAt: string | null; observations: number;
}
export interface PerformanceSource {
  sourceId: string; name: string; products: number; observations: number; observedDays: number; lowData: boolean;
  changes: number; ups: number; downs: number; changedProducts: number; changedSharePct: string | null;
  avgAbsChangePct: string | null; changesPerProductPerWeek: string | null; lastChangeAt: string | null;
  stockouts: number; stockoutProducts: number; currentlyOut: number; outRatePct: string | null;
  frequency: 'high' | 'medium' | 'low' | 'none' | 'nodata';
  stockProducts: StockProduct[];
}
export interface PerformanceResult { days: number; since: string; sources: PerformanceSource[] }

/** Değişim sıklığı: ürün başına haftalık değişim sayısına göre sade bir etiket. */
export function frequencyLabel(perWeek: number | null): PerformanceSource['frequency'] {
  if (perWeek === null) return 'nodata';
  if (perWeek >= 1) return 'high'; if (perWeek >= 0.25) return 'medium'; if (perWeek > 0) return 'low'; return 'none';
}
const pct1 = (a: number, b: number) => (b > 0 ? new Decimal(a).div(b).mul(100).toDecimalPlaces(1).toString() : null);

export async function competitorPerformance(db: Pool, orgId: string, opts: { days?: number } = {}): Promise<PerformanceResult> {
  const days = [7, 30, 90, 180, 365].includes(Number(opts.days)) ? Number(opts.days) : 30;
  const since = new Date(Date.now() - days * 86400_000);
  const q = async (sql: string, p: any[]) => (await db.query(sql, p)).rows;
  // Kendi ilanımız (is_self) rakip sayılmaz.
  const notSelf = `NOT EXISTS (SELECT 1 FROM sellers sl WHERE sl.id=cp.seller_id AND sl.is_self)`;
  const srcRows = await q(`SELECT id, name FROM sources WHERE org_id=$1 AND active ORDER BY name`, [orgId]);
  const prod = await q(`SELECT cp.source_id, count(DISTINCT cp.id)::int AS n FROM competitor_products cp JOIN tracked_urls t ON t.competitor_product_id=cp.id AND t.active
                         WHERE cp.org_id=$1 AND ${notSelf} GROUP BY cp.source_id`, [orgId]);
  const obs = await q(`SELECT cp.source_id, count(*)::int AS n, min(o.observed_at) AS first_at, max(o.observed_at) AS last_at,
                              count(*) FILTER (WHERE o.in_stock=false)::int AS out_n, count(*) FILTER (WHERE o.in_stock IS NOT NULL)::int AS known_n
                         FROM price_observations o JOIN competitor_products cp ON cp.id=o.competitor_product_id
                        WHERE o.org_id=$1 AND o.quality='ok' AND o.observed_at>=$2 AND ${notSelf} GROUP BY cp.source_id`, [orgId, since]);
  const chg = await q(`SELECT cp.source_id, count(*)::int AS n, count(*) FILTER (WHERE e.change_pct>0)::int AS ups, count(*) FILTER (WHERE e.change_pct<0)::int AS downs,
                              count(DISTINCT e.competitor_product_id)::int AS prods, avg(abs(e.change_pct)) AS avg_abs, max(e.occurred_at) AS last_at
                         FROM price_events e JOIN competitor_products cp ON cp.id=e.competitor_product_id
                        WHERE e.org_id=$1 AND e.event_type='price_change' AND NOT e.is_initial AND e.occurred_at>=$2 AND ${notSelf} GROUP BY cp.source_id`, [orgId, since]);
  // Ürün bazında stok durumu: dönemdeki stoksuz olay sayısı, stokta olmama oranı, son durum.
  const stock = await q(`
    WITH ob AS (
      SELECT o.competitor_product_id AS cp_id, count(*)::int AS obs_n, count(*) FILTER (WHERE o.in_stock IS NOT NULL)::int AS known_n, count(*) FILTER (WHERE o.in_stock=false)::int AS out_n
        FROM price_observations o WHERE o.org_id=$1 AND o.quality='ok' AND o.observed_at>=$2 GROUP BY o.competitor_product_id),
    ev AS (
      SELECT e.competitor_product_id AS cp_id, count(*)::int AS so_n, max(e.occurred_at) AS last_out FROM price_events e
       WHERE e.org_id=$1 AND e.event_type='stock_out' AND e.occurred_at>=$2 GROUP BY e.competitor_product_id),
    last AS (
      SELECT DISTINCT ON (o.competitor_product_id) o.competitor_product_id AS cp_id, o.in_stock FROM price_observations o
       WHERE o.org_id=$1 AND o.quality='ok' ORDER BY o.competitor_product_id, o.observed_at DESC, o.id DESC)
    SELECT cp.source_id, cp.id AS cp_id, cp.title, ob.obs_n, ob.known_n, ob.out_n, COALESCE(ev.so_n,0) AS so_n, ev.last_out, last.in_stock AS cur_stock,
           (SELECT p.name FROM product_links l JOIN product_variants v ON v.id=l.variant_id JOIN products p ON p.id=v.product_id WHERE l.competitor_product_id=cp.id AND l.status='approved' ORDER BY l.updated_at DESC LIMIT 1) AS ragyu_name,
           (SELECT p.code FROM product_links l JOIN product_variants v ON v.id=l.variant_id JOIN products p ON p.id=v.product_id WHERE l.competitor_product_id=cp.id AND l.status='approved' ORDER BY l.updated_at DESC LIMIT 1) AS ragyu_code
      FROM competitor_products cp JOIN ob ON ob.cp_id=cp.id LEFT JOIN ev ON ev.cp_id=cp.id LEFT JOIN last ON last.cp_id=cp.id
     WHERE cp.org_id=$1 AND ${notSelf} AND (COALESCE(ev.so_n,0)>0 OR ob.out_n>0 OR last.in_stock=false)`, [orgId, since]);

  const by = <T extends { source_id: string }>(rows: T[]) => new Map(rows.map((r) => [r.source_id, r]));
  const P = by(prod), O = by(obs), C = by(chg);
  const sources: PerformanceSource[] = srcRows.map((s) => {
    const products = P.get(s.id)?.n ?? 0, o = O.get(s.id), c = C.get(s.id);
    const observedDays = o ? Math.max(0, Math.round((new Date(o.last_at).getTime() - new Date(o.first_at).getTime()) / 86400_000)) : 0;
    const changes = c?.n ?? 0, weeks = Math.max(1, Math.min(days, Math.max(observedDays, 1))) / 7;
    const perWeek = o && products > 0 ? changes / products / weeks : null;
    const sp: StockProduct[] = stock.filter((r) => r.source_id === s.id).map((r) => ({
      competitorProductId: r.cp_id, title: r.title, ragyuProduct: r.ragyu_name ?? null, ragyuCode: r.ragyu_code ?? null, stockouts: r.so_n,
      outRatePct: pct1(r.out_n, r.known_n), currentlyOut: r.cur_stock === null ? null : r.cur_stock === false, lastOutAt: r.last_out ? new Date(r.last_out).toISOString() : null, observations: r.obs_n,
    })).sort((a, b) => b.stockouts - a.stockouts || Number(b.outRatePct ?? 0) - Number(a.outRatePct ?? 0) || a.title.localeCompare(b.title, 'tr'));
    return {
      sourceId: s.id, name: s.name, products, observations: o?.n ?? 0, observedDays, lowData: !o || observedDays < 7,
      changes, ups: c?.ups ?? 0, downs: c?.downs ?? 0, changedProducts: c?.prods ?? 0, changedSharePct: products > 0 && o ? pct1(c?.prods ?? 0, products) : null,
      avgAbsChangePct: c?.avg_abs != null ? new Decimal(c.avg_abs).toDecimalPlaces(1).toString() : null,
      changesPerProductPerWeek: perWeek === null ? null : new Decimal(perWeek).toDecimalPlaces(2).toString(), lastChangeAt: c?.last_at ? new Date(c.last_at).toISOString() : null,
      stockouts: sp.reduce((a, x) => a + x.stockouts, 0), stockoutProducts: sp.filter((x) => x.stockouts > 0 || Number(x.outRatePct ?? 0) > 0).length,
      currentlyOut: sp.filter((x) => x.currentlyOut).length, outRatePct: o ? pct1(o.out_n, o.known_n) : null,
      frequency: frequencyLabel(perWeek), stockProducts: sp.slice(0, 50),
    };
  }).filter((s) => s.products > 0 || s.observations > 0);
  sources.sort((a, b) => Number(b.changesPerProductPerWeek ?? -1) - Number(a.changesPerProductPerWeek ?? -1) || a.name.localeCompare(b.name, 'tr'));
  return { days, since: since.toISOString(), sources };
}
