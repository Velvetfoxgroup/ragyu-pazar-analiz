/** "Fiyat özeti" raporunun görsel bölümü. Ekranda ve PDF'te aynıdır. */
import { useMemo } from 'react';
import { buildSummaryModel, fmtPct, fmtTl, GROUP_LABEL, type SummaryData } from '@/lib/report-insights';
import { C, Kpi, KpiRow, ChartCard, StackedShare, DivergingBars, Bars, GroupedBars, Insights } from '@/components/report-kit';

const short = (s: string, n = 40) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export function SummaryView({ data }: { rows?: any[]; data: SummaryData }) {
  const m = useMemo(() => buildSummaryModel(data), [data]);
  const c = m.cmp; const k = c.compared.length;
  return <div className="rk-view">
    <KpiRow>
      <Kpi label="Ürün" value={c.total} hint={c.counts.none ? `${c.counts.none} üründe kıyas yok` : 'hepsinde kıyas var'} />
      <Kpi label="Rakipten ucuz" value={c.counts.cheaper} tone="good" />
      <Kpi label="Aynı seviyede" value={c.counts.equal} tone="info" />
      <Kpi label="Rakipten pahalı" value={c.counts.pricier} tone="bad" />
    </KpiRow>
    <div className="rk-charts">
      <ChartCard title="Fiyat konumu dağılımı" sub="Kıyaslanan ürünlerin rakip ortalamasına göre durumu">
        {k > 0 ? <StackedShare parts={[{ label: GROUP_LABEL.cheaper, value: c.counts.cheaper, color: C.good }, { label: GROUP_LABEL.equal, value: c.counts.equal, color: C.info }, { label: GROUP_LABEL.pricier, value: c.counts.pricier, color: C.bad }]} /> : <div className="rk-none">Kıyaslanabilir ürün yok.</div>}
      </ChartCard>
      <ChartCard title="Kategoriye göre fiyat konumu" sub="Rakip ortalamasına göre ortalama fark">
        {c.categories.length ? <DivergingBars rows={c.categories.map((x) => ({ label: x.name, sub: `${x.n} ürün`, value: Math.round(x.avgDiffPct * 10) / 10 }))} format={fmtPct} /> : <div className="rk-none">Veri yok.</div>}
      </ChartCard>
      <ChartCard title="Rakip kapsamı" sub="Ürünlerin yüzde kaçı için o rakipte onaylı eşleşme var">
        {m.sources.length ? <Bars rows={m.sources.slice(0, 10).map((s) => ({ label: s.name, sub: `${s.matched} eşleşme`, value: s.coveragePct }))} color={C.own} format={(v) => `%${v}`} /> : <div className="rk-none">Veri yok.</div>}
      </ChartCard>
      <ChartCard title="Ragyu’dan ucuz teklif sayısı" sub="Rakip başına, Ragyu’dan ucuz güvenilir teklif verilen ürün sayısı">
        {m.sources.length ? <Bars rows={[...m.sources].sort((a, b) => b.cheaperThanMeCount - a.cheaperThanMeCount).slice(0, 10).map((s) => ({ label: s.name, sub: `${s.reliable} teklif`, value: s.cheaperThanMeCount }))} color={C.bad} /> : <div className="rk-none">Veri yok.</div>}
      </ChartCard>
      {m.spread.length > 0 && <div className="rk-wide"><ChartCard title="Rakipler arası fiyat aralığı (TL/kg)" sub="Rakip fiyatlarının en çok dağıldığı 6 ürün (her ürün kendi ölçeğinde gösterilir)">
        <GroupedBars series={[{ name: 'Ragyu', color: C.own }, { name: 'En düşük', color: C.low }, { name: 'Ortalama', color: C.avg }, { name: 'En yüksek', color: C.bad }]} format={fmtTl} rows={m.spread.map((s) => ({ label: short(s.name), values: [s.own, s.min, s.avg, s.max] }))} />
      </ChartCard></div>}
    </div>
    <Insights items={m.insights} />
  </div>;
}
