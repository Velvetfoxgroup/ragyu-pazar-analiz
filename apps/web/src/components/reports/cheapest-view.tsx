/** "En ucuz satıcılar" raporunun görsel bölümü. Ekranda ve PDF'te aynıdır. */
import { useMemo } from 'react';
import { buildCheapestModel, fmtPct, fmtTl } from '@/lib/report-insights';
import { C, Kpi, KpiRow, ChartCard, StackedShare, Bars, GroupedBars, Insights } from '@/components/report-kit';

const short = (s: string, n = 40) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export function CheapestView({ rows }: { rows: any[] }) {
  const m = useMemo(() => buildCheapestModel(rows), [rows]);
  const k = m.ownCheapest + m.rivalCheaper;
  return <div className="rk-view">
    <KpiRow>
      <Kpi label="Ürün" value={m.total} hint={m.noOffer ? `${m.noOffer} üründe güvenilir teklif yok` : 'hepsinde güvenilir teklif var'} />
      <Kpi label="Ragyu en ucuz / eşit" value={m.ownCheapest} tone="good" hint="en düşük rakip fiyatından ucuz ya da eşit" />
      <Kpi label="Daha ucuz rakip var" value={m.rivalCheaper} tone="bad" hint="en az bir rakip Ragyu’dan ucuz" />
      <Kpi label="Dışlanan teklif" value={m.excluded} tone={m.excluded ? 'warn' : undefined} hint="sıralamaya alınmadı" />
    </KpiRow>
    <div className="rk-charts">
      <ChartCard title="Ragyu en düşük rakip fiyatına göre" sub="Her ürün için en ucuz güvenilir rakip teklifiyle kıyas">
        {k > 0 ? <StackedShare parts={[{ label: 'Ragyu en ucuz / eşit', value: m.ownCheapest, color: C.good }, { label: 'Daha ucuz rakip var', value: m.rivalCheaper, color: C.bad }]} /> : <div className="rk-none">Kıyaslanabilir ürün yok.</div>}
      </ChartCard>
      <ChartCard title="En çok üründe en ucuz olan rakipler" sub="Ürün sayısı (her ürün için birinci sıradaki rakip)">
        {m.winners.length ? <Bars rows={m.winners.slice(0, 8).map((w) => ({ label: w.name, value: w.n }))} color={C.own} /> : <div className="rk-none">Veri yok.</div>}
      </ChartCard>
      <ChartCard title="İlk 5’e en sık giren rakipler" sub="Ürün başına en ucuz 5 güvenilir teklif içinde görünme sayısı">
        {m.appearances.length ? <Bars rows={m.appearances.slice(0, 8).map((w) => ({ label: w.name, value: w.n }))} color={C.avg} /> : <div className="rk-none">Veri yok.</div>}
      </ChartCard>
      <ChartCard title="En çok ayrıştığımız ürünler" sub="Ragyu’nun en ucuz rakipten pahalı olduğu fark (%)">
        {m.gaps.length ? <Bars rows={m.gaps.map((g) => ({ label: short(g.name, 34), value: Math.round(g.gapPct * 10) / 10 }))} color={C.bad} format={fmtPct} /> : <div className="rk-none">Her üründe Ragyu en ucuz ya da eşit.</div>}
      </ChartCard>
      {m.gaps.length > 0 && <div className="rk-wide"><ChartCard title="Ragyu ve en ucuz rakip fiyatı (TL/kg)" sub="Fark en büyük 6 ürün (her ürün kendi ölçeğinde gösterilir)">
        <GroupedBars series={[{ name: 'Ragyu', color: C.own }, { name: 'En ucuz rakip', color: C.low }]} format={fmtTl} rows={m.gaps.map((g) => ({ label: short(`${g.name} · ${g.bestSource}`), values: [g.own, g.best] }))} />
      </ChartCard></div>}
    </div>
    <Insights items={m.insights} />
  </div>;
}
