import { describe, it, expect } from 'vitest';
import { buildComparisonModel } from '../apps/web/src/lib/report-insights';

const row = (name: string, category: string, key: string, own: string, avg: string, min: string, avgDiffPct: string | null) =>
  ({ name, category, ownUnitPrice: own, stats: { avg, min }, position: { key, avgDiffPct } });

describe('buildComparisonModel', () => {
  it('gruplar, kategori farkları ve Türkçe yorum üretir', () => {
    const m = buildComparisonModel([
      row('A', 'Dana', 'above_avg', '110', '100', '95', '10'), row('B', 'Dana', 'cheapest', '80', '100', '90', '-20'),
      row('C', 'Kuzu', 'avg', '100', '100', '90', '0'), row('D', 'Kuzu', 'none', '50', '', '', null),
    ]);
    expect(m.counts).toEqual({ cheaper: 1, equal: 1, pricier: 1, none: 1 });
    expect(m.compared).toHaveLength(3);
    expect(m.mostExpensive[0].name).toBe('A'); expect(m.cheapest[0].name).toBe('B');
    expect(m.insights.join(' ')).toContain('1 üründe'.replace('1 üründe', 'bulunmadığından'));
  });
  it('kıyaslanabilir ürün yokken çökmez', () => {
    const m = buildComparisonModel([row('X', 'Dana', 'none', '10', '', '', null)]);
    expect(m.avgDiffPct).toBeNull(); expect(m.insights[0]).toContain('hesaplanamadı');
  });
});

import { buildOverviewInsights, healthIssueCount } from '../apps/web/src/lib/report-insights';
describe('buildOverviewInsights', () => {
  const inv = { products: 50, sources: 4, trackedUrls: 80, approvedLinks: 70 };
  const health0 = { pendingLinks: 0, failedUrls: 0, ownUrls: 50, ownFailed: 0, ownReview: 0, staleSources: [], approxProducts: 0, noOfferProducts: 0 };
  it('sorunsuz ve hareketsiz durumda sade yorum üretir', () => {
    const m = buildComparisonModel([row('A', 'Dana', 'cheapest', '80', '100', '90', '-20')]);
    const t = buildOverviewInsights(m, { inventory: inv, movers: { windowDays: 7, changed: 0, up: 0, down: 0, sources: [] }, health: health0 }).join(' ');
    expect(t).toContain('50 Ragyu ürünü'); expect(t).toContain('fiyat değişikliği tespit edilmedi'); expect(t).toContain('Veri sağlığı: bekleyen eşleşme, okunamayan sayfa veya eski kaynak yok');
    expect(healthIssueCount(health0)).toBe(0);
  });
  it('sorunları ve fiyat hareketlerini sayılarla anlatır', () => {
    const m = buildComparisonModel([]);
    const h = { ...health0, pendingLinks: 3, failedUrls: 2, staleSources: ['Migros'], approxProducts: 4 };
    const t = buildOverviewInsights(m, { inventory: inv, movers: { windowDays: 7, changed: 9, up: 6, down: 3, sources: [{ name: 'Migros', changed: 5, up: 4, down: 1 }, { name: 'A101', changed: 4, up: 2, down: 2 }] }, health: h }).join(' ');
    expect(t).toContain('9 fiyat değişikliği'); expect(t).toContain('zam yönünde'); expect(t).toContain('3 eşleşme onay bekliyor'); expect(t).toContain('Migros'); expect(t).toContain('4 üründe kg fiyatı');
    expect(healthIssueCount(h)).toBe(6);
  });
});

import { buildCheapestModel, buildSellerModel, buildSummaryModel, buildWeeklyModel } from '../apps/web/src/lib/report-insights';
describe('diğer rapor sekmeleri', () => {
  const off = (src: string, p: string) => ({ linkId: src + p, sourceName: src, unitPrice: p });
  it('en ucuz satıcılar: kazananları, farkı ve dışlananları yorumlar; boş veride çökmez', () => {
    const m = buildCheapestModel([
      { name: 'A', ownUnitPrice: '120', top: [off('Migros', '100'), off('A101', '110')], excludedCount: 1 },
      { name: 'B', ownUnitPrice: '90', top: [off('A101', '100')], excludedCount: 0 },
      { name: 'C', ownUnitPrice: '50', top: [], excludedCount: 2 },
    ]);
    expect(m.withOffers).toBe(2); expect(m.rivalCheaper).toBe(1); expect(m.ownCheapest).toBe(1); expect(m.excluded).toBe(3);
    expect(m.winners[0].n).toBe(1); expect(m.gaps[0].gapPct).toBeCloseTo(20); expect(m.insights.join(' ')).toContain('“A”');
    expect(buildCheapestModel([]).insights[0]).toContain('çıkarılamadı');
  });
  it('satıcı kıyası: ucuz/pahalı sayar, kıyas dışını ayırır', () => {
    const r = (name: string, diffPct: string | null) => ({ name, category: 'Dana', diffPct, offer: { sourceName: 'Migros' } });
    const m = buildSellerModel([r('A', '10'), r('B', '-5'), r('C', '0'), r('D', null)]);
    expect(m).toMatchObject({ seller: 'Migros', comparable: 3, cheaper: 1, pricier: 1, equal: 1, excluded: 1 });
    expect(m.insights.join(' ')).toContain('Migros'); expect(buildSellerModel([]).insights[0]).toContain('kıyas yapılamadı');
  });
  it('fiyat özeti: kapsam ve fiyat aralığı yorumu', () => {
    const rows = [{ name: 'A', category: 'Dana', ownUnitPrice: '100', stats: { avg: '100', min: '80', max: '130', count: 3 }, position: { key: 'avg', avgDiffPct: '0' } }];
    const m = buildSummaryModel({ distribution: {}, total: 1, rows, sources: [{ sourceId: '1', name: 'Migros', matched: 1, reliable: 1, cheaperThanMeCount: 1, coveragePct: 100 }] });
    expect(m.spread).toHaveLength(1); expect(m.insights.join(' ')).toContain('Migros');
  });
  it('dönemsel değişim: zam/indirim ve veri yok sayısı', () => {
    const ch = (src: string, p: string | null) => ({ sourceName: src, startUnitPrice: '100', endUnitPrice: '110', changePct: p });
    const m = buildWeeklyModel([{ name: 'A', ownChangePct: null, changes: [ch('Migros', '10'), ch('A101', '-5'), ch('Şok', '0'), ch('X', null)] }]);
    expect(m).toMatchObject({ up: 1, down: 1, unchanged: 1, noData: 1, changed: 2 });
    expect(m.insights.join(' ')).toContain('En yüksek zam'); expect(buildWeeklyModel([]).insights[0]).toContain('hesaplanamadı');
  });
});

import { buildCategoryInsights } from '../apps/web/src/lib/report-insights';
describe('buildCategoryInsights', () => {
  const cat = (name: string, d: string | null, compared = 3): any => ({ name, products: compared, compared, cheaper: 0, equal: 0, pricier: 0, none: 0, avgDiffPct: d, avgDiffMinPct: d, sources: [] });
  it('en pahalı ve en avantajlı kategoriyi söyler', () => {
    const t = buildCategoryInsights({ categories: [cat('Dana', '12'), cat('Kuzu', '-8')], overall: cat('Tümü', '2') }).join(' ');
    expect(t).toContain('Dana kategorisinde rakip ortalamasının %12 üzerindeyiz'); expect(t).toContain('Kuzu kategorisinde rakip ortalamasının %8 altındayız'); expect(t).toContain('ortalama fark');
  });
  it('kıyaslanabilir kategori yokken çökmez', () => {
    expect(buildCategoryInsights({ categories: [cat('Dana', null)], overall: cat('Tümü', null) })[0]).toContain('hesaplanamadı');
  });
});
