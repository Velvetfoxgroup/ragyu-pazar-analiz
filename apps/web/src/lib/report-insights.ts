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

/** Genel özet raporu: konum modeli (buildComparisonModel) + envanter / fiyat hareketleri / veri sağlığı yorumları. */
export interface OverviewData {
  inventory: { products: number; sources: number; trackedUrls: number; approvedLinks: number };
  movers: { windowDays: number; changed: number; up: number; down: number; sources: { name: string; changed: number; up: number; down: number }[] };
  health: { pendingLinks: number; failedUrls: number; ownUrls: number; ownFailed: number; ownReview: number; staleSources: string[]; approxProducts: number; noOfferProducts: number };
}
export const healthIssueCount = (h: OverviewData['health']) => h.pendingLinks + h.failedUrls + h.ownFailed + h.ownReview + h.staleSources.length;

export function buildOverviewInsights(m: ComparisonModel, d: OverviewData): string[] {
  const out: string[] = [];
  const i = d.inventory;
  out.push(`${i.products} Ragyu ürünü, ${i.sources} rakip kaynakta ${i.trackedUrls} aktif sayfadan izleniyor; ${i.approvedLinks} onaylı ürün eşleşmesi var.`);
  // konum yorumları (ürün karşılaştırma ile aynı kurallar); “kıyas yok” cümlesi veri sağlığı bölümünde ayrıca verilir
  out.push(...m.insights.filter((s) => !s.includes('kıyas yapılamadı')));
  const mv = d.movers;
  if (!mv.changed) out.push(`Son ${mv.windowDays} günde rakip sitelerde fiyat değişikliği tespit edilmedi.`);
  else {
    const top = [...mv.sources].sort((a, b) => b.changed - a.changed)[0];
    const trend = mv.up > mv.down ? 'ağırlıklı olarak zam yönünde' : mv.down > mv.up ? 'ağırlıklı olarak indirim yönünde' : 'zam ve indirim dengeli';
    out.push(`Son ${mv.windowDays} günde ${mv.sources.length} rakipte toplam ${mv.changed} fiyat değişikliği oldu (${mv.up} zam, ${mv.down} indirim); hareket ${trend}. En çok değişim ${top.name}’de (${top.changed}).`);
  }
  const h = d.health; const issues: string[] = [];
  if (h.pendingLinks) issues.push(`${h.pendingLinks} eşleşme onay bekliyor`);
  if (h.failedUrls) issues.push(`${h.failedUrls} rakip sayfası okunamıyor`);
  if (h.ownFailed) issues.push(`${h.ownFailed} Ragyu sayfası okunamıyor`);
  if (h.ownReview) issues.push(`${h.ownReview} Ragyu fiyatı onay bekliyor`);
  if (h.staleSources.length) issues.push(`${h.staleSources.length} kaynak güncelliğini yitirdi (${h.staleSources.slice(0, 3).join(', ')}${h.staleSources.length > 3 ? '…' : ''})`);
  out.push(issues.length ? `Veri sağlığı: ${issues.join('; ')}.` : 'Veri sağlığı: bekleyen eşleşme, okunamayan sayfa veya eski kaynak yok.');
  if (h.noOfferProducts) out.push(`${h.noOfferProducts} üründe güvenilir rakip teklifi olmadığından fiyat konumu hesaplanamadı.`);
  if (h.approxProducts) out.push(`${h.approxProducts} üründe kg fiyatı aralıklı gramajdan tahmin edildi; bu ürünlerin konumu yaklaşıktır.`);
  return out;
}

/* ───────── Diğer rapor sekmeleri: En ucuz satıcılar / Seçilen satıcıyla kıyas / Fiyat özeti / Dönemsel fiyat değişimi ───────── */
const num = (v: any): number | null => (v === null || v === undefined || v === '' || isNaN(Number(v)) ? null : Number(v));
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const countBy = <T,>(items: T[], key: (x: T) => string) => { const m = new Map<string, number>(); for (const i of items) m.set(key(i), (m.get(key(i)) ?? 0) + 1); return [...m].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'tr')); };
const cap = (s: string) => s.replace(/^./, (c) => c.toLocaleUpperCase('tr-TR'));

/** En ucuz satıcılar */
export interface CheapestModel {
  total: number; withOffers: number; noOffer: number; excluded: number;
  ownCheapest: number; rivalCheaper: number;
  winners: { name: string; n: number }[]; appearances: { name: string; n: number }[];
  gaps: { name: string; own: number; best: number; bestSource: string; gapPct: number }[]; insights: string[];
}
export function buildCheapestModel(rows: any[]): CheapestModel {
  const list = rows.filter((r) => r.top?.length && num(r.top[0].unitPrice) !== null);
  const excluded = rows.reduce((a, r) => a + (r.excludedCount ?? 0), 0);
  const winners = countBy(list, (r) => r.top[0].sourceName);
  const appearances = countBy(list.flatMap((r) => r.top), (o: any) => o.sourceName);
  const cmp = list.filter((r) => num(r.ownUnitPrice) !== null).map((r) => { const own = num(r.ownUnitPrice)!; const best = num(r.top[0].unitPrice)!; return { name: r.name as string, own, best, bestSource: r.top[0].sourceName as string, gapPct: ((own - best) / best) * 100 }; });
  const rivalCheaper = cmp.filter((c) => c.gapPct > 0.05).length; const ownCheapest = cmp.length - rivalCheaper;
  const gaps = cmp.filter((c) => c.gapPct > 0.05).sort((a, b) => b.gapPct - a.gapPct).slice(0, 6);
  const insights: string[] = [];
  if (!list.length) insights.push('Güvenilir rakip teklifi olan ürün bulunmadığından bu filtrelerle en ucuz satıcı listesi çıkarılamadı.');
  else {
    if (cmp.length) insights.push(`Güvenilir teklifi olan ${cmp.length} ürünün ${ownCheapest} tanesinde (${fmtPct((ownCheapest / cmp.length) * 100)}) Ragyu en düşük rakip fiyatından ucuz ya da eşit; ${rivalCheaper} üründe en az bir rakip daha ucuz.`);
    if (winners.length) insights.push(`En çok üründe en ucuz olan rakip ${winners[0].name} (${winners[0].n} ürün).`);
    if (appearances.length && appearances[0].name !== winners[0]?.name) insights.push(`İlk 5’e en sık giren rakip ${appearances[0].name} (${appearances[0].n} üründe).`);
    if (gaps[0]) insights.push(`En büyük fark “${gaps[0].name}” üründe: Ragyu ${fmtTl(gaps[0].own)}/kg, en ucuz teklif ${gaps[0].bestSource} ile ${fmtTl(gaps[0].best)}/kg (Ragyu ${fmtPct(gaps[0].gapPct)} daha pahalı).`);
  }
  if (rows.length - list.length > 0 && list.length) insights.push(`${rows.length - list.length} üründe güvenilir rakip teklifi yok.`);
  if (excluded) insights.push(`${excluded} teklif güvenilirlik kurallarına takıldığı için (eski veri, stok yok, gramaj bilinmiyor vb.) sıralamaya alınmadı.`);
  return { total: rows.length, withOffers: list.length, noOffer: rows.length - list.length, excluded, ownCheapest, rivalCheaper, winners, appearances, gaps, insights };
}

/** Seçilen satıcıyla kıyas. diffPct = (Ragyu − satıcı) ÷ satıcı; pozitif = Ragyu daha pahalı. */
export interface SellerModel {
  seller: string; total: number; comparable: number; cheaper: number; equal: number; pricier: number; excluded: number;
  avgDiffPct: number | null; categories: { name: string; n: number; avgDiffPct: number }[];
  pricierList: { name: string; diffPct: number }[]; cheaperList: { name: string; diffPct: number }[]; insights: string[];
}
export function buildSellerModel(rows: any[]): SellerModel {
  const seller = rows[0]?.offer?.sourceName ?? '';
  const cmp = rows.filter((r) => r.diffPct !== null && r.diffPct !== undefined && num(r.diffPct) !== null).map((r) => ({ name: r.name as string, category: (r.category || 'Kategorisiz') as string, diffPct: num(r.diffPct)! }));
  const cheaper = cmp.filter((c) => c.diffPct < -0.05).length; const pricier = cmp.filter((c) => c.diffPct > 0.05).length; const equal = cmp.length - cheaper - pricier;
  const avgDiffPct = cmp.length ? mean(cmp.map((c) => c.diffPct)) : null;
  const byCat = new Map<string, number[]>(); for (const c of cmp) (byCat.get(c.category) ?? byCat.set(c.category, []).get(c.category)!).push(c.diffPct);
  const categories = [...byCat].map(([name, v]) => ({ name, n: v.length, avgDiffPct: mean(v) })).sort((a, b) => b.avgDiffPct - a.avgDiffPct);
  const sorted = [...cmp].sort((a, b) => b.diffPct - a.diffPct);
  const pricierList = sorted.filter((c) => c.diffPct > 0.05).slice(0, 6); const cheaperList = [...sorted].reverse().filter((c) => c.diffPct < -0.05).slice(0, 6);
  const insights: string[] = [];
  if (!rows.length) insights.push('Seçilen satıcıyla onaylı eşleşmiş ürün bulunmadığından kıyas yapılamadı.');
  else if (!cmp.length) insights.push(`${seller} ile eşleşen ${rows.length} ürünün hiçbirinde güvenilir kıyas yapılamadı.`);
  else {
    const dir = avgDiffPct! > 0.05 ? `${seller} fiyatlarının ortalama ${fmtPct(avgDiffPct!)} üzerindeyiz` : avgDiffPct! < -0.05 ? `${seller} fiyatlarının ortalama ${fmtPct(avgDiffPct!)} altındayız` : `${seller} ile aynı seviyedeyiz`;
    insights.push(`${seller} ile kıyaslanabilen ${cmp.length} üründe ${cheaper} tanesinde (${fmtPct((cheaper / cmp.length) * 100)}) Ragyu daha ucuz, ${pricier} tanesinde (${fmtPct((pricier / cmp.length) * 100)}) daha pahalı, ${equal} tanesinde eşit; ürün bazında ${dir}.`);
    if (categories.length > 1 && (categories[0].avgDiffPct > 0 || categories[categories.length - 1].avgDiffPct < 0)) { const hi = categories[0]; const lo = categories[categories.length - 1]; insights.push(`En pahalı kategori ${hi.name} (${hi.avgDiffPct >= 0 ? '+' : '−'}${fmtPct(hi.avgDiffPct)}), en avantajlı kategori ${lo.name} (${lo.avgDiffPct >= 0 ? '+' : '−'}${fmtPct(lo.avgDiffPct)}).`); }
    if (pricierList[0]) insights.push(`Ragyu’nun en pahalı kaldığı ürün “${pricierList[0].name}” (${seller}’e göre ${fmtPct(pricierList[0].diffPct)} üzerinde).`);
    if (cheaperList[0]) insights.push(`En avantajlı ürün “${cheaperList[0].name}” (${seller}’e göre ${fmtPct(cheaperList[0].diffPct)} altında).`);
  }
  const excluded = rows.length - cmp.length; if (excluded > 0 && cmp.length) insights.push(`${excluded} üründe ${seller} teklifi güvenilirlik kurallarına takıldığı için kıyas dışı bırakıldı.`);
  return { seller, total: rows.length, comparable: cmp.length, cheaper, equal, pricier, excluded, avgDiffPct, categories, pricierList, cheaperList, insights };
}

/** Fiyat özeti */
export interface SummaryData { distribution: Record<string, number>; total: number; rows: any[]; sources: { sourceId: string; name: string; matched: number; reliable: number; cheaperThanMeCount: number; coveragePct: number }[] }
export interface SummaryModel { cmp: ComparisonModel; sources: SummaryData['sources']; spread: { name: string; own: number; min: number; avg: number; max: number }[]; insights: string[] }
export function buildSummaryModel(d: SummaryData): SummaryModel {
  const cmp = buildComparisonModel(d.rows);
  const sources = d.sources ?? [];
  const spread = d.rows.filter((r) => r.stats?.count >= 2 && num(r.stats.min) !== null && num(r.stats.max) !== null && num(r.stats.avg) !== null && num(r.ownUnitPrice) !== null)
    .map((r) => ({ name: r.name as string, own: num(r.ownUnitPrice)!, min: num(r.stats.min)!, avg: num(r.stats.avg)!, max: num(r.stats.max)! }))
    .sort((a, b) => (b.max - b.min) / b.avg - (a.max - a.min) / a.avg).slice(0, 6);
  const insights: string[] = [...cmp.insights];
  if (sources.length) {
    const byCover = [...sources].sort((a, b) => b.coveragePct - a.coveragePct);
    insights.push(`Ürün kapsamı en geniş rakip ${byCover[0].name} (%${byCover[0].coveragePct}, ${byCover[0].matched} onaylı eşleşme); en dar kapsam ${byCover[byCover.length - 1].name} (%${byCover[byCover.length - 1].coveragePct}).`);
    const cheap = [...sources].sort((a, b) => b.cheaperThanMeCount - a.cheaperThanMeCount)[0];
    if (cheap.cheaperThanMeCount > 0) insights.push(`Ragyu’dan en çok ürün bazında ucuz olan rakip ${cheap.name} (${cheap.reliable} güvenilir teklifin ${cheap.cheaperThanMeCount} tanesi).`);
  }
  if (spread[0]) insights.push(`Rakipler arasında fiyat farkı en açık ürün “${spread[0].name}”: ${fmtTl(spread[0].min)} ile ${fmtTl(spread[0].max)}/kg arasında.`);
  return { cmp, sources, spread, insights };
}

/** Dönemsel fiyat değişimi */
export interface PeriodChange { name: string; source: string; start: number; end: number; changePct: number }
export interface WeeklyModel {
  products: number; offers: number; changed: number; up: number; down: number; unchanged: number; avgPct: number | null;
  sources: { name: string; up: number; down: number; avgPct: number }[]; rises: PeriodChange[]; falls: PeriodChange[];
  ownChanged: { name: string; pct: number }[]; noData: number; insights: string[];
}
export function buildWeeklyModel(rows: any[]): WeeklyModel {
  const all: PeriodChange[] = []; let noData = 0; let offers = 0;
  for (const r of rows) for (const c of r.changes ?? []) {
    offers++; const p = num(c.changePct);
    if (p === null) { noData++; continue; }
    all.push({ name: r.name, source: c.sourceName, start: num(c.startUnitPrice) ?? 0, end: num(c.endUnitPrice) ?? 0, changePct: p });
  }
  const up = all.filter((c) => c.changePct > 0.05).length; const down = all.filter((c) => c.changePct < -0.05).length;
  const moved = all.filter((c) => Math.abs(c.changePct) > 0.05);
  const bySrc = new Map<string, PeriodChange[]>(); for (const c of moved) (bySrc.get(c.source) ?? bySrc.set(c.source, []).get(c.source)!).push(c);
  const sources = [...bySrc].map(([name, v]) => ({ name, up: v.filter((c) => c.changePct > 0).length, down: v.filter((c) => c.changePct < 0).length, avgPct: mean(v.map((c) => c.changePct)) })).sort((a, b) => b.up + b.down - (a.up + a.down));
  const sorted = [...moved].sort((a, b) => b.changePct - a.changePct);
  const rises = sorted.filter((c) => c.changePct > 0).slice(0, 6); const falls = [...sorted].reverse().filter((c) => c.changePct < 0).slice(0, 6);
  const ownChanged = rows.filter((r) => num(r.ownChangePct) !== null && Math.abs(num(r.ownChangePct)!) > 0.05).map((r) => ({ name: r.name as string, pct: num(r.ownChangePct)! }));
  const avgPct = moved.length ? mean(moved.map((c) => c.changePct)) : null;
  const insights: string[] = [];
  if (!all.length) insights.push('Dönemde karşılaştırılabilir (başlangıç ve bitişte güvenilir verisi olan) fiyat bulunmadığından değişim hesaplanamadı.');
  else if (!moved.length) insights.push(`Karşılaştırılabilen ${all.length} rakip fiyatında dönem içinde değişiklik olmadı.`);
  else {
    const trend = up > down ? 'ağırlıklı olarak zam yönünde' : down > up ? 'ağırlıklı olarak indirim yönünde' : 'zam ve indirim dengeli';
    insights.push(`Karşılaştırılabilen ${all.length} rakip fiyatının ${moved.length} tanesi değişti (${up} zam, ${down} indirim); hareket ${trend}, değişenlerin ortalaması ${avgPct! >= 0 ? '+' : '−'}${fmtPct(avgPct!)}.`);
    if (sources[0]) insights.push(`En çok hareket eden rakip ${sources[0].name} (${sources[0].up} zam, ${sources[0].down} indirim).`);
    if (rises[0]) insights.push(`En yüksek zam: “${rises[0].name}” ${rises[0].source}’te ${fmtTl(rises[0].start)} → ${fmtTl(rises[0].end)} (+${fmtPct(rises[0].changePct)}).`);
    if (falls[0]) insights.push(`En yüksek indirim: “${falls[0].name}” ${falls[0].source}’te ${fmtTl(falls[0].start)} → ${fmtTl(falls[0].end)} (−${fmtPct(falls[0].changePct)}).`);
  }
  insights.push(ownChanged.length ? `Aynı dönemde Ragyu’nun kendi fiyatı ${ownChanged.length} üründe değişti.` : 'Aynı dönemde Ragyu’nun kendi fiyatlarında değişiklik görülmedi.');
  if (noData) insights.push(`${noData} fiyatta dönem başında ya da sonunda güvenilir veri olmadığından değişim hesaplanamadı.`);
  return { products: rows.length, offers, changed: moved.length, up, down, unchanged: all.length - moved.length, avgPct, sources, rises, falls, ownChanged, noData, insights };
}

/** Kategori raporu: kural tabanlı yorumlar. Veri, /reports/categories yanıtıdır. */
export interface CategoryRow { name: string; products: number; compared: number; cheaper: number; equal: number; pricier: number; none: number; avgDiffPct: string | null; avgDiffMinPct: string | null; sources: { sourceId: string; name: string; n: number; avgDiffPct: string | null }[] }
export function buildCategoryInsights(d: { categories: CategoryRow[]; overall: CategoryRow }): string[] {
  const out: string[] = [];
  const cats = d.categories.filter((c) => c.avgDiffPct !== null).map((c) => ({ ...c, v: Number(c.avgDiffPct) }));
  if (!cats.length) return ['Güvenilir rakip teklifi olan kategori bulunmadığından bu filtrelerle kategori farkı hesaplanamadı.'];
  const phrase = (c: { name: string; v: number; compared: number }) => `${c.name} kategorisinde rakip ortalamasının ${fmtPct(c.v)} ${c.v >= 0 ? 'üzerindeyiz' : 'altındayız'} (${c.compared} ürün)`;
  const hi = cats[0]; const lo = cats[cats.length - 1];
  if (cats.length === 1) out.push(`${phrase(hi)}.`);
  else {
    const pr = cats.filter((c) => c.v > 0.05).length; const ch = cats.filter((c) => c.v < -0.05).length;
    out.push(`${cats.length} kategorinin ${pr} tanesinde rakip ortalamasının üzerinde, ${ch} tanesinde altındayız.`);
    if (hi.v > 0 || lo.v < 0) out.push(`${[hi.v > 0 ? `En pahalı kaldığımız: ${phrase(hi)}` : '', lo.v < 0 ? `en avantajlı olduğumuz: ${phrase(lo)}` : ''].filter(Boolean).join('; ')}.`.replace(/^./, (c) => c.toLocaleUpperCase('tr-TR')));
  }
  if (d.overall.avgDiffPct !== null) { const o = Number(d.overall.avgDiffPct); out.push(`Tüm kıyaslanan ürünlerde ortalama fark: rakip ortalamasının ${fmtPct(o)} ${o > 0.05 ? 'üzerinde' : o < -0.05 ? 'altında' : 'civarında'}.`); }
  const none = d.categories.reduce((a, c) => a + c.none, 0); if (none) out.push(`${none} üründe güvenilir rakip teklifi olmadığından kıyas yapılamadı; bu ürünler ortalamaya girmez.`);
  return out;
}
