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
