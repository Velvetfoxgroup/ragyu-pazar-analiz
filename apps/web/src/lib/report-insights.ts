/**
 * Rapor grafikleri ve otomatik yorumlar için SAF hesaplamalar (ekran ve PDF aynı modeli kullanır).
 * Yorumlar kural tabanlıdır: yalnızca rapordaki veriden hesaplanır, hiçbir dış servise veri gönderilmez.
 */
const trNum = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });
const trMoney = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmtPct = (v: number) => `%${trNum.format(Math.abs(v))}`;
export const fmtTl = (v: number) => trMoney.format(v);

export type PosGroup = 'cheaper' | 'equal' | 'pricier' | 'none';
export const GROUP_OF: Record<string, PosGroup> = { cheapest: 'cheaper', below_avg: 'cheaper', same: 'equal', avg: 'equal', above_avg: 'pricier', most_expensive: 'pricier', none: 'none' };
export const GROUP_LABEL: Record<PosGroup, string> = { cheaper: 'Rakip ortalamasından ucuz', equal: 'Rakiplerle aynı seviyede', pricier: 'Rakip ortalamasından pahalı', none: 'Kıyas yok' };

export interface Compared { name: string; category: string; ownUnit: number; avg: number; min: number; avgDiffPct: number; groupKey: PosGroup; posKey: string; }
export interface ComparisonModel {
  total: number; compared: Compared[]; counts: Record<PosGroup, number>; avgDiffPct: number | null;
  categories: { name: string; n: number; avgDiffPct: number }[];
  mostExpensive: Compared[]; cheapest: Compared[]; biggestGap: Compared[];
  insights: string[];
}

export function buildComparisonModel(rows: any[]): ComparisonModel {
  const counts: Record<PosGroup, number> = { cheaper: 0, equal: 0, pricier: 0, none: 0 };
  const compared: Compared[] = [];
  for (const r of rows) {
    const g = GROUP_OF[r.position?.key] ?? 'none'; counts[g]++;
    if (g === 'none' || r.position.avgDiffPct == null || r.ownUnitPrice == null || r.stats.avg == null) continue;
    compared.push({ name: r.name, category: r.category || 'Kategorisiz', ownUnit: Number(r.ownUnitPrice), avg: Number(r.stats.avg), min: Number(r.stats.min), avgDiffPct: Number(r.position.avgDiffPct), groupKey: g, posKey: r.position.key });
  }
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  const avgDiffPct = compared.length ? mean(compared.map((c) => c.avgDiffPct)) : null;
  const byCat = new Map<string, Compared[]>();
  for (const c of compared) (byCat.get(c.category) ?? byCat.set(c.category, []).get(c.category)!).push(c);
  const categories = [...byCat].map(([name, v]) => ({ name, n: v.length, avgDiffPct: mean(v.map((x) => x.avgDiffPct)) })).sort((a, b) => b.avgDiffPct - a.avgDiffPct);
  const sorted = [...compared].sort((a, b) => b.avgDiffPct - a.avgDiffPct);
  const mostExpensive = sorted.filter((c) => c.avgDiffPct > 0).slice(0, 6);
  const cheapest = [...sorted].reverse().filter((c) => c.avgDiffPct < 0).slice(0, 6);
  const biggestGap = [...compared].sort((a, b) => Math.abs(b.ownUnit - b.avg) - Math.abs(a.ownUnit - a.avg)).slice(0, 6);

  const insights: string[] = [];
  if (!compared.length) {
    insights.push('Güvenilir rakip teklifi olan ürün bulunmadığından bu filtrelerle fiyat konumu hesaplanamadı.');
  } else {
    const k = compared.length; const share = (n: number) => fmtPct((n / k) * 100);
    const dir = avgDiffPct! > 0.05 ? `ürün bazında ortalama olarak rakip ortalamasının ${fmtPct(avgDiffPct!)} üzerindeyiz` : avgDiffPct! < -0.05 ? `ürün bazında ortalama olarak rakip ortalamasının ${fmtPct(avgDiffPct!)} altındayız` : 'ürün bazında rakip ortalamasıyla aynı seviyedeyiz';
    insights.push(`Kıyaslanabilen ${k} ürünün ${counts.cheaper} tanesinde (${share(counts.cheaper)}) rakip ortalamasından ucuz, ${counts.pricier} tanesinde (${share(counts.pricier)}) pahalı, ${counts.equal} tanesinde aynı seviyedeyiz; ${dir}.`);
    if (categories.length) {
      const hi = categories[0]; const lo = categories[categories.length - 1];
      const phrase = (c: { name: string; avgDiffPct: number }) => `${c.name} kategorisinde rakip ortalamasının ${fmtPct(c.avgDiffPct)} ${c.avgDiffPct >= 0 ? 'üzerindeyiz' : 'altındayız'}`;
      if (categories.length === 1) insights.push(`${phrase(hi)} (${hi.n} ürün).`);
      else if (hi.avgDiffPct > 0 || lo.avgDiffPct < 0) insights.push(`${phrase(hi)} (${hi.n} ürün); ${phrase(lo)} (${lo.n} ürün).`);
    }
    const top = mostExpensive[0]; const low = cheapest[0];
    const parts: string[] = [];
    if (top) parts.push(`en yüksek fark “${top.name}” üründe: ${fmtTl(top.ownUnit)}/kg ile rakip ortalamasının (${fmtTl(top.avg)}) ${fmtPct(top.avgDiffPct)} üzerinde`);
    if (low) parts.push(`en avantajlı ürün “${low.name}”: ${fmtTl(low.ownUnit)}/kg ile rakip ortalamasının ${fmtPct(low.avgDiffPct)} altında`);
    if (parts.length) insights.push(parts.join('; ').replace(/^./, (c) => c.toLocaleUpperCase('tr-TR')) + '.');
  }
  if (counts.none) insights.push(`${counts.none} üründe güvenilir rakip teklifi (onaylı eşleşme, güncel ve stokta fiyat) bulunmadığından kıyas yapılamadı.`);
  return { total: rows.length, compared, counts, avgDiffPct, categories, mostExpensive, cheapest, biggestGap, insights };
}
