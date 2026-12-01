/** "Seçilen satıcıyla kıyas" raporunun görsel bölümü. Ekranda ve PDF'te aynıdır. */
import { useMemo } from 'react';
import { buildSellerModel, fmtPct } from '@/lib/report-insights';
import { C, Kpi, KpiRow, ChartCard, StackedShare, DivergingBars, Insights } from '@/components/report-kit';

const short = (s: string, n = 34) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export function SellerView({ rows }: { rows: any[] }) {
  const m = useMemo(() => buildSellerModel(rows), [rows]);
  const k = m.comparable;
  return <div className="rk-view">
    <KpiRow>
      <Kpi label="Eşleşen ürün" value={m.total} hint={m.excluded ? `${m.excluded} tanesinde güvenilir kıyas yok` : `${m.seller || 'satıcı'} ile onaylı`} />
      <Kpi label="Ragyu daha ucuz" value={m.cheaper} tone="good" hint={k ? fmtPct((m.cheaper / k) * 100) : undefined} />
      <Kpi label="Eşit" value={m.equal} tone="info" hint={k ? fmtPct((m.equal / k) * 100) : undefined} />
      <Kpi label="Ragyu daha pahalı" value={m.pricier} tone="bad" hint={k ? fmtPct((m.pricier / k) * 100) : undefined} />
    </KpiRow>
    {k > 0 && <div className="rk-charts">
      <ChartCard title={`Ragyu ve ${m.seller}`} sub="Kıyaslanabilen ürünlerde fiyat durumu">
        <StackedShare parts={[{ label: 'Ragyu daha ucuz', value: m.cheaper, color: C.good }, { label: 'Eşit', value: m.equal, color: C.info }, { label: 'Ragyu daha pahalı', value: m.pricier, color: C.bad }]} />
        {m.avgDiffPct !== null && <p className="rk-comment">Ürün bazında ortalama fark: {m.seller} fiyatının {fmtPct(m.avgDiffPct)} {m.avgDiffPct > 0.05 ? 'üzerinde' : m.avgDiffPct < -0.05 ? 'altında' : 'civarında'}.</p>}
      </ChartCard>
      <ChartCard title="Kategoriye göre fark" sub="Satıcıya göre ortalama fark (kırmızı: Ragyu pahalı, yeşil: ucuz)">
        <DivergingBars rows={m.categories.map((c) => ({ label: c.name, sub: `${c.n} ürün`, value: Math.round(c.avgDiffPct * 10) / 10 }))} format={fmtPct} />
      </ChartCard>
      <ChartCard title="Ragyu’nun en pahalı kaldığı ürünler" sub={`${m.seller} fiyatına göre fark`}>
        {m.pricierList.length ? <DivergingBars rows={m.pricierList.map((c) => ({ label: short(c.name), value: c.diffPct }))} format={fmtPct} /> : <div className="rk-none">Ragyu’nun pahalı kaldığı ürün yok.</div>}
      </ChartCard>
      <ChartCard title="Ragyu’nun en avantajlı olduğu ürünler" sub={`${m.seller} fiyatına göre fark`}>
        {m.cheaperList.length ? <DivergingBars rows={m.cheaperList.map((c) => ({ label: short(c.name), value: c.diffPct }))} format={fmtPct} /> : <div className="rk-none">Ragyu’nun ucuz kaldığı ürün yok.</div>}
      </ChartCard>
    </div>}
    <Insights items={m.insights} />
  </div>;
}
