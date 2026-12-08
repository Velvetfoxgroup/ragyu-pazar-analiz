import type { Pool } from 'pg';
import { discountMoves, type Move } from './discount-calendar';

/**
 * "En çok indirim uygulanan ürünler": hangi rakip hangi ürüne ne sıklıkla ve ne oranda indirim yaptı, sektörde hangi ürün/kategori en çok indirime gidiyor.
 * Yeni veri toplanmaz; `price_events` tablosundaki (kalıcı) indirim hamleleri kullanılır. Hamle = yeni başlayan indirim ya da fiyatın en az %5 düşmesi.
 * Tüm giriş yapmış kullanıcılara açıktır (maliyet/marj gibi hassas alan içermez).
 */
const r1 = (n: number) => Math.round(n * 10) / 10;
export const TOP_DISCOUNT_WINDOWS = [7, 30, 90];

export interface TopProductRow { competitorProductId: string; title: string; sourceId: string; sourceName: string; category: string | null; ownName: string | null; moves: number; avgDepthPct: number; maxDepthPct: number; lastAt: string; lastUnitPrice: string | null }
export interface TopSectorRow { key: string; name: string; category: string | null; matched: boolean; rivals: string[]; moves: number; avgDepthPct: number; maxDepthPct: number; lastAt: string }
export interface TopCategoryRow { category: string; products: number; moves: number; avgDepthPct: number }
export interface TopSourceRow { sourceId: string; name: string; moves: number; products: number; avgDepthPct: number }

/** Saf: hamleleri ürün / sektör / kategori / rakip bazında toplar. `info` = rakip ürününün eşleşmiş Ragyu ürünü (varsa). */
export function buildTopDiscounts(moves: Move[], info: Map<string, { ownName: string; category: string | null; key: string }>) {
  const avg = (l: Move[]) => r1(l.reduce((a, m) => a + m.depthPct, 0) / l.length);
  const max = (l: Move[]) => Math.max(...l.map((m) => m.depthPct));
  const last = (l: Move[]) => l.map((m) => m.at).sort().pop()!;
  const group = <K>(key: (m: Move) => K) => { const g = new Map<K, Move[]>(); for (const m of moves) (g.get(key(m)) ?? g.set(key(m), []).get(key(m))!).push(m); return g; };
  const byCp = group((m) => m.competitorProductId);
  const products: TopProductRow[] = [...byCp.values()].map((l) => {
    const i = info.get(l[0].competitorProductId); const newest = [...l].sort((a, b) => b.at.localeCompare(a.at))[0];
    return { competitorProductId: l[0].competitorProductId, title: l[0].title, sourceId: l[0].sourceId, sourceName: l[0].sourceName, category: i?.category ?? null, ownName: i?.ownName ?? null,
      moves: l.length, avgDepthPct: avg(l), maxDepthPct: max(l), lastAt: last(l), lastUnitPrice: newest.newUnitPrice };
  }).sort((a, b) => b.moves - a.moves || b.avgDepthPct - a.avgDepthPct);
  // Sektör: eşleşmiş ürünler Ragyu ürünü altında birleşir (farklı rakipler aynı ürün); eşleşmeyen rakip ürünü tek başına kalır.
  const sectorMap = group((m) => info.get(m.competitorProductId)?.key ?? 'cp:' + m.competitorProductId);
  const sector: TopSectorRow[] = [...sectorMap.entries()].map(([key, l]) => { const i = info.get(l[0].competitorProductId);
    return { key, name: i?.ownName ?? l[0].title, category: i?.category ?? null, matched: !!i, rivals: [...new Set(l.map((m) => m.sourceName))].sort(), moves: l.length, avgDepthPct: avg(l), maxDepthPct: max(l), lastAt: last(l) };
  }).sort((a, b) => b.moves - a.moves || b.rivals.length - a.rivals.length || b.avgDepthPct - a.avgDepthPct);
  const catMap = new Map<string, Move[]>(); for (const m of moves) { const c = info.get(m.competitorProductId)?.category?.trim(); if (c) (catMap.get(c) ?? catMap.set(c, []).get(c)!).push(m); }
  const categories: TopCategoryRow[] = [...catMap.entries()].map(([category, l]) => ({ category, products: new Set(l.map((m) => m.competitorProductId)).size, moves: l.length, avgDepthPct: avg(l) })).sort((a, b) => b.moves - a.moves);
  const sources: TopSourceRow[] = [...group((m) => m.sourceId).values()].map((l) => ({ sourceId: l[0].sourceId, name: l[0].sourceName, moves: l.length, products: new Set(l.map((m) => m.competitorProductId)).size, avgDepthPct: avg(l) })).sort((a, b) => b.moves - a.moves);
  return { total: moves.length, products, sector, categories, sources };
}

export async function topDiscounts(db: Pool, orgId: string, days = 30, now = new Date()) {
  const win = TOP_DISCOUNT_WINDOWS.includes(days) ? days : 30;
  const moves = await discountMoves(db, orgId, new Date(now.getTime() - win * 86400_000));
  const links = (await db.query(
    `SELECT l.competitor_product_id AS cp, p.id AS pid, p.name, p.category FROM product_links l JOIN product_variants v ON v.id=l.variant_id JOIN products p ON p.id=v.product_id
      WHERE l.org_id=$1 AND l.status='approved'`, [orgId])).rows;
  const info = new Map<string, { ownName: string; category: string | null; key: string }>();
  for (const r of links) if (!info.has(r.cp)) info.set(r.cp, { ownName: r.name, category: r.category, key: 'p:' + r.pid });
  const first = (await db.query(`SELECT min(observed_at) AS a FROM price_observations WHERE org_id=$1 AND quality='ok'`, [orgId])).rows[0].a;
  const dataDays = first ? Math.max(1, Math.ceil((now.getTime() - new Date(first).getTime()) / 86400_000)) : 0;
  const t = buildTopDiscounts(moves, info);
  const matchedMoves = moves.filter((m) => info.has(m.competitorProductId)).length;
  return { windowDays: win, dataDays, dataSince: first ? new Date(first).toISOString() : null, partial: dataDays < win, matchedShare: moves.length ? Math.round((matchedMoves / moves.length) * 100) : null,
    ...t, products: t.products.slice(0, 50), sector: t.sector.slice(0, 30) };
}
export type TopDiscounts = Awaited<ReturnType<typeof topDiscounts>>;
