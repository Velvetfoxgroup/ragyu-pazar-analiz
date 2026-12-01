/**
 * Genel özet: kapak (envanter, hareket, veri sağlığı, içindekiler) + beş raporun konsolide hali.
 * Bölümler, tek tek raporlarla AYNI görünüm ve tablo bileşenlerini çağırır; her bölüm yeni sayfada başlar (PDF).
 */
import { useMemo } from 'react';
import { buildComparisonModel, buildOverviewInsights, healthIssueCount, type OverviewData } from '@/lib/report-insights';
import { C, Kpi, KpiRow, ChartCard, SplitBars, Insights } from '@/components/report-kit';
import { ComparisonView } from './comparison-view';
import { CheapestView } from './cheapest-view';
import { SellerView } from './seller-view';
import { SummaryView } from './summary-view';
import { WeeklyView } from './weekly-view';
import { ComparisonTable, CheapestTable, SellerTable, SummaryTable, WeeklyTable } from './report-tables';
import { dt } from '@/lib/format';

export const OVERVIEW_SECTIONS = ['Ürün karşılaştırma', 'En ucuz satıcılar', 'Seçilen satıcıyla kıyas', 'Fiyat özeti', 'Dönemsel fiyat değişimi'];

export function OverviewView({ rows, data }: { rows: any[]; data: OverviewData & { cheapest: any; seller: any; summary: any; weekly: any } }) {
  const m = useMemo(() => buildComparisonModel(rows), [rows]);
  const insights = useMemo(() => buildOverviewInsights(m, data), [m, data]);
  const { inventory: inv, movers: mv, health: h } = data; const k = m.compared.length;
  const issues = healthIssueCount(h);
  const sellerName = data.seller?.name as string | null;
  const sections: [string, string][] = [
    [OVERVIEW_SECTIONS[0], `${rows.length} ürün`], [OVERVIEW_SECTIONS[1], 'ürün başına en ucuz 5 güvenilir rakip'],
    [`${OVERVIEW_SECTIONS[2]}${sellerName ? `: ${sellerName}` : ''}`, data.seller?.defaulted ? 'satıcı seçilmedi, en çok eşleşmesi olan rakip kullanıldı' : 'seçilen satıcı'],
    [OVERVIEW_SECTIONS[3], 'dağılım, kapsam ve fiyat aralığı'], [OVERVIEW_SECTIONS[4], `${dt(data.weekly.meta.from)} → ${dt(data.weekly.meta.to)}`],
  ];
  return <div className="rk-view">
    <KpiRow>
      <Kpi label="İzlenen ürün" value={inv.products} hint={`${k} tanesinde güvenilir kıyas var`} />
      <Kpi label="Rakip kaynak" value={inv.sources} hint={`${inv.trackedUrls} aktif sayfa · ${inv.approvedLinks} onaylı eşleşme`} />
      <Kpi label={`Son ${mv.windowDays} gün fiyat değişimi`} value={mv.changed} tone={mv.changed ? 'info' : undefined} hint={`${mv.up} zam · ${mv.down} indirim`} />
      <Kpi label="Veri sağlığı sorunu" value={issues} tone={issues ? 'warn' : 'good'} hint={issues ? 'aşağıdaki bölüme bakın' : 'sorun yok'} />
    </KpiRow>
    <div style={{ marginBottom: 14 }}><Insights items={insights} /></div>
    <div className="rk-charts">
      <ChartCard title="İçindekiler" sub="Bu rapor, beş raporun konsolide halidir; her bölüm yeni sayfada başlar">
        <ol className="rk-toc">{sections.map(([t, s], i) => <li key={i}><b>{t}</b><small>{s}</small></li>)}</ol>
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
      <div className="rk-wide"><ChartCard title={`Son ${mv.windowDays} günde rakip fiyat değişimi`} sub="Rakip başına zam ve indirim sayısı (aynı sayfanın önceki güvenilir fiyatına göre)">
        {mv.sources.length ? <SplitBars rows={mv.sources.slice(0, 10).map((s) => ({ label: s.name, a: s.up, b: s.down }))} a={{ name: 'Zam', color: C.warn }} b={{ name: 'İndirim', color: C.info }} /> : <div className="rk-none">Dönemde fiyat değişikliği yok.</div>}
      </ChartCard></div>
    </div>

    <Section no={1} title={sections[0][0]}><ComparisonView rows={rows} /><ComparisonTable rows={rows} /></Section>
    <Section no={2} title={sections[1][0]}><CheapestView rows={data.cheapest.rows} /><CheapestTable rows={data.cheapest.rows} /></Section>
    <Section no={3} title={sections[2][0]} note={data.seller?.defaulted ? 'Satıcı seçilmediği için en çok onaylı eşleşmesi olan rakip kullanıldı. Başka bir satıcı için rapor filtresinden satıcı seçin.' : undefined}>
      {sellerName ? <><SellerView rows={data.seller.rows} /><SellerTable rows={data.seller.rows} /></> : <div className="rk-none">Onaylı eşleşmesi olan rakip bulunmadığından satıcı kıyası yapılamadı.</div>}
    </Section>
    <Section no={4} title={sections[3][0]}><SummaryView data={{ ...data.summary, rows }} /><SummaryTable rows={rows} data={data.summary} compact /></Section>
    <Section no={5} title={sections[4][0]} note={`Dönem: ${dt(data.weekly.meta.from)} → ${dt(data.weekly.meta.to)}. Her uçta o anda geçerli güvenilir gözlem kullanılır.`}><WeeklyView rows={data.weekly.rows} /><WeeklyTable rows={data.weekly.rows} /></Section>
  </div>;
}

function Section({ no, title, note, children }: { no: number; title: string; note?: string; children: React.ReactNode }) {
  return <section className="rk-sec"><h2 className="rk-sec-h"><span>{no}</span>{title}</h2>{note && <div className="sub rk-sec-n">{note}</div>}{children}</section>;
}

function HealthRow({ label, n, sub, info }: { label: string; n: number; sub?: string; info?: boolean }) {
  return <div className="rk-hrow"><span>{label}{sub && <small>{sub}</small>}</span><b style={{ color: n === 0 ? C.good : info ? C.info : C.warn }}>{n}</b></div>;
}
