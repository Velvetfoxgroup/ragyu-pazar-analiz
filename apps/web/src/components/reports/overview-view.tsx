/** Genel özet raporunun görsel bölümü (envanter, fiyat konumu, kategori, rakip hareketleri, veri sağlığı, yorum). Ekranda ve PDF'te aynıdır. */
import { useMemo } from 'react';
import { buildComparisonModel, buildOverviewInsights, healthIssueCount, fmtPct, GROUP_LABEL, type OverviewData } from '@/lib/report-insights';
import { C, Kpi, KpiRow, ChartCard, StackedShare, DivergingBars, SplitBars, Insights } from '@/components/report-kit';

export function OverviewView({ rows, data }: { rows: any[]; data: OverviewData }) {
  const m = useMemo(() => buildComparisonModel(rows), [rows]);
  const insights = useMemo(() => buildOverviewInsights(m, data), [m, data]);
  const { inventory: inv, movers: mv, health: h } = data; const k = m.compared.length;
  const issues = healthIssueCount(h);
  return <div className="rk-view">
    <KpiRow>
      <Kpi label="İzlenen ürün" value={inv.products} hint={`${k} tanesinde güvenilir kıyas var`} />
      <Kpi label="Rakip kaynak" value={inv.sources} hint={`${inv.trackedUrls} aktif sayfa · ${inv.approvedLinks} onaylı eşleşme`} />
      <Kpi label={`Son ${mv.windowDays} gün fiyat değişimi`} value={mv.changed} tone={mv.changed ? 'info' : undefined} hint={`${mv.up} zam · ${mv.down} indirim`} />
      <Kpi label="Veri sağlığı sorunu" value={issues} tone={issues ? 'warn' : 'good'} hint={issues ? 'aşağıdaki bölüme bakın' : 'sorun yok'} />
    </KpiRow>
    <div style={{ marginBottom: 14 }}><Insights items={insights} /></div>
    <div className="rk-charts">
      <ChartCard title="Genel fiyat konumu" sub="Kıyaslanan ürünlerin rakip ortalamasına göre durumu">
        {k > 0 ? <><StackedShare parts={[{ label: GROUP_LABEL.cheaper, value: m.counts.cheaper, color: C.good }, { label: GROUP_LABEL.equal, value: m.counts.equal, color: C.info }, { label: GROUP_LABEL.pricier, value: m.counts.pricier, color: C.bad }]} />
          {m.avgDiffPct !== null && <p className="rk-comment">Ürün bazında ortalama fark: rakip ortalamasının {fmtPct(m.avgDiffPct)} {m.avgDiffPct > 0.05 ? 'üzerinde' : m.avgDiffPct < -0.05 ? 'altında' : 'civarında'}.</p>}</>
          : <div className="rk-none">Güvenilir rakip teklifi olan ürün yok.</div>}
      </ChartCard>
      <ChartCard title="Kategoriye göre fiyat konumu" sub="Rakip ortalamasına göre ortalama fark (kırmızı: pahalı, yeşil: ucuz)">
        {m.categories.length ? <DivergingBars rows={m.categories.map((c) => ({ label: c.name, sub: `${c.n} ürün`, value: Math.round(c.avgDiffPct * 10) / 10 }))} format={fmtPct} /> : <div className="rk-none">Kategori verisi yok.</div>}
      </ChartCard>
      <ChartCard title={`Son ${mv.windowDays} günde rakip fiyat değişimi`} sub="Rakip başına zam ve indirim sayısı (aynı sayfanın önceki güvenilir fiyatına göre)">
        {mv.sources.length ? <SplitBars rows={mv.sources.slice(0, 10).map((s) => ({ label: s.name, a: s.up, b: s.down }))} a={{ name: 'Zam', color: C.warn }} b={{ name: 'İndirim', color: C.info }} /> : <div className="rk-none">Dönemde fiyat değişikliği yok.</div>}
      </ChartCard>
      <ChartCard title="Veri sağlığı" sub="Raporun güvenilirliğini etkileyen bekleyen işler">
        <div className="rk-health">
          <HealthRow label="Onay bekleyen eşleşme" n={h.pendingLinks} />
          <HealthRow label="Okunamayan rakip sayfası" n={h.failedUrls} />
          <HealthRow label="Okunamayan Ragyu sayfası" n={h.ownFailed} sub={`${h.ownUrls} Ragyu sayfasından`} />
          <HealthRow label="Onay bekleyen Ragyu fiyatı" n={h.ownReview} />
          <HealthRow label="Güncelliğini yitiren kaynak" n={h.staleSources.length} />
          <HealthRow label="Tahmini gramajlı ürün" n={h.approxProducts} info />
          <HealthRow label="Rakip teklifi olmayan ürün" n={h.noOfferProducts} info />
        </div>
      </ChartCard>
    </div>
  </div>;
}

function HealthRow({ label, n, sub, info }: { label: string; n: number; sub?: string; info?: boolean }) {
  return <div className="rk-hrow"><span>{label}{sub && <small>{sub}</small>}</span><b style={{ color: n === 0 ? C.good : info ? C.info : C.warn }}>{n}</b></div>;
}
