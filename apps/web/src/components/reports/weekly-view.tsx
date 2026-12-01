/** "Dönemsel fiyat değişimi" raporunun görsel bölümü. Ekranda ve PDF'te aynıdır. */
import { useMemo } from 'react';
import { buildWeeklyModel, fmtPct } from '@/lib/report-insights';
import { C, Kpi, KpiRow, ChartCard, DivergingBars, SplitBars, Insights } from '@/components/report-kit';

const short = (s: string, n = 34) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export function WeeklyView({ rows }: { rows: any[] }) {
  const m = useMemo(() => buildWeeklyModel(rows), [rows]);
  return <div className="rk-view">
    <KpiRow>
      <Kpi label="Karşılaştırılan fiyat" value={m.changed + m.unchanged} hint={m.noData ? `${m.noData} fiyatta dönem ucunda veri yok` : `${m.products} ürün`} />
      <Kpi label="Zam" value={m.up} tone={m.up ? 'warn' : undefined} />
      <Kpi label="İndirim" value={m.down} tone={m.down ? 'info' : undefined} />
      <Kpi label="Değişmeyen" value={m.unchanged} tone="good" hint={m.avgPct !== null ? `değişenlerin ort. ${m.avgPct >= 0 ? '+' : '−'}${fmtPct(m.avgPct)}` : undefined} />
    </KpiRow>
    <div className="rk-charts">
      <ChartCard title="Rakip başına zam ve indirim" sub="Dönemde fiyatı değişen ürün sayısı">
        {m.sources.length ? <SplitBars rows={m.sources.slice(0, 10).map((s) => ({ label: s.name, a: s.up, b: s.down }))} a={{ name: 'Zam', color: C.warn }} b={{ name: 'İndirim', color: C.info }} /> : <div className="rk-none">Dönemde fiyat değişikliği yok.</div>}
      </ChartCard>
      <ChartCard title="Rakip başına ortalama değişim" sub="Değişen fiyatların ortalaması (kırmızı: zam, yeşil: indirim)">
        {m.sources.length ? <DivergingBars rows={m.sources.slice(0, 10).map((s) => ({ label: s.name, value: Math.round(s.avgPct * 10) / 10 }))} format={fmtPct} /> : <div className="rk-none">Dönemde fiyat değişikliği yok.</div>}
      </ChartCard>
      <ChartCard title="En yüksek zamlar" sub="Rakip fiyatındaki artış (%)">
        {m.rises.length ? <DivergingBars rows={m.rises.map((c) => ({ label: short(`${c.name} · ${c.source}`), value: c.changePct }))} format={fmtPct} /> : <div className="rk-none">Zam yok.</div>}
      </ChartCard>
      <ChartCard title="En yüksek indirimler" sub="Rakip fiyatındaki düşüş (%)">
        {m.falls.length ? <DivergingBars rows={m.falls.map((c) => ({ label: short(`${c.name} · ${c.source}`), value: c.changePct }))} format={fmtPct} /> : <div className="rk-none">İndirim yok.</div>}
      </ChartCard>
      {m.ownChanged.length > 0 && <div className="rk-wide"><ChartCard title="Ragyu’nun kendi fiyat değişimi" sub="Dönemde fiyatı değişen Ragyu ürünleri">
        <DivergingBars rows={m.ownChanged.slice(0, 8).map((c) => ({ label: short(c.name), value: c.pct }))} format={fmtPct} />
      </ChartCard></div>}
    </div>
    <Insights items={m.insights} />
  </div>;
}
