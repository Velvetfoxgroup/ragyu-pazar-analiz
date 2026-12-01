/** Ürün karşılaştırma raporunun görsel bölümü (özet kutuları, grafikler, yorumlar). Ekranda ve PDF'te aynıdır. */
import { useMemo } from 'react';
import { buildComparisonModel, fmtPct, fmtTl, GROUP_LABEL } from '@/lib/report-insights';
import { C, Kpi, KpiRow, ChartCard, StackedShare, DivergingBars, GroupedBars, Insights } from '@/components/report-kit';

const short = (s: string, n = 34) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export function ComparisonView({ rows }: { rows: any[] }) {
  const m = useMemo(() => buildComparisonModel(rows), [rows]);
  const k = m.compared.length;
  const pctOf = (x: number) => (k ? fmtPct((x / k) * 100) : '—');
  return <div className="rk-view">
    <KpiRow>
      <Kpi label="Kıyaslanan ürün" value={k} hint={m.counts.none ? `${m.total} ürünün ${m.counts.none}'inde kıyas yok` : `toplam ${m.total} ürün`} />
      <Kpi label="Rakipten ucuz" value={m.counts.cheaper} tone="good" hint={`${pctOf(m.counts.cheaper)} (ortalamanın altında)`} />
      <Kpi label="Aynı seviyede" value={m.counts.equal} tone="info" hint={`${pctOf(m.counts.equal)} (en düşükle aynı / ortalama ±%2)`} />
      <Kpi label="Rakipten pahalı" value={m.counts.pricier} tone="bad" hint={`${pctOf(m.counts.pricier)} (ortalamanın üstünde)`} />
    </KpiRow>
    {k > 0 && <div className="rk-charts">
      <ChartCard title="Fiyat konumu dağılımı" sub="Kıyaslanan ürünlerin rakip ortalamasına göre durumu">
        <StackedShare parts={[{ label: GROUP_LABEL.cheaper, value: m.counts.cheaper, color: C.good }, { label: GROUP_LABEL.equal, value: m.counts.equal, color: C.info }, { label: GROUP_LABEL.pricier, value: m.counts.pricier, color: C.bad }]} />
        {m.avgDiffPct !== null && <p className="rk-comment">Ürün bazında ortalama fark: rakip ortalamasının {fmtPct(m.avgDiffPct)} {m.avgDiffPct > 0.05 ? 'üzerinde' : m.avgDiffPct < -0.05 ? 'altında' : 'civarında'}.</p>}
      </ChartCard>
      <ChartCard title="Kategoriye göre fiyat konumu" sub="Rakip ortalamasına göre ortalama fark (kırmızı: pahalı, yeşil: ucuz)">
        <DivergingBars rows={m.categories.map((c) => ({ label: c.name, sub: `${c.n} ürün`, value: Math.round(c.avgDiffPct * 10) / 10 }))} format={fmtPct} />
      </ChartCard>
      <ChartCard title="En pahalı olduğumuz ürünler" sub="Rakip ortalamasına göre fark">
        {m.mostExpensive.length ? <DivergingBars rows={m.mostExpensive.map((c) => ({ label: short(c.name), value: c.avgDiffPct }))} format={fmtPct} /> : <div className="rk-none">Rakip ortalamasının üzerinde ürün yok.</div>}
      </ChartCard>
      <ChartCard title="En ucuz olduğumuz ürünler" sub="Rakip ortalamasına göre fark">
        {m.cheapest.length ? <DivergingBars rows={m.cheapest.map((c) => ({ label: short(c.name), value: c.avgDiffPct }))} format={fmtPct} /> : <div className="rk-none">Rakip ortalamasının altında ürün yok.</div>}
      </ChartCard>
      <div className="rk-wide"><ChartCard title="Ragyu kg fiyatı ve rakip fiyatları (TL/kg)" sub="Rakip ortalamasından TL olarak en çok ayrışan 6 ürün (her ürün kendi ölçeğinde gösterilir)">
        <GroupedBars series={[{ name: 'Ragyu', color: C.own }, { name: 'Rakip ortalaması', color: C.avg }, { name: 'Rakip en düşük', color: C.low }]} format={fmtTl}
          rows={m.biggestGap.map((c) => ({ label: short(c.name, 40), values: [c.ownUnit, c.avg, c.min] }))} />
      </ChartCard></div>
    </div>}
    <Insights items={m.insights} />
  </div>;
}
