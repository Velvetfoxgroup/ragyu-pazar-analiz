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
import { MarketingView } from './marketing-view';
import { TopDiscountsView } from '@/components/top-discounts';
import { ComparisonTable, CheapestTable, SellerTable, SummaryTable, WeeklyTable } from './report-tables';
import { dt } from '@/lib/format';

export const OVERVIEW_PARTS = [['comparison', 'Ürün karşılaştırma'], ['cheapest', 'En ucuz satıcılar'], ['seller', 'Seçilen satıcıyla kıyas'], ['summary', 'Fiyat özeti'], ['weekly', 'Dönemsel fiyat değişimi'], ['topdiscounts', 'En çok indirim uygulanan ürünler']] as const;
export type OverviewPart = (typeof OVERVIEW_PARTS)[number][0] | 'marketing';
/** Pazarlama özeti bölümü: yalnızca yanıtta `marketing` verisi varsa (şimdilik sistem yöneticisi) bulunur. */
export const MARKETING_PART = ['marketing', 'Pazarlama özeti'] as const;
export const overviewParts = (withMarketing: boolean): readonly (readonly [OverviewPart, string])[] => (withMarketing ? [...OVERVIEW_PARTS, MARKETING_PART] : OVERVIEW_PARTS);
/** "sections" parametresi (virgülle ayrılmış bölüm anahtarları) → seçili bölümler. Boş/geçersizse beşi de seçilir (en az bir bölüm zorunlu). */
export function parseSections(v?: string | null, withMarketing = false): OverviewPart[] {
  const all = overviewParts(withMarketing).map((p) => p[0]);
  const want = new Set((v ?? '').split(',').map((x) => x.trim())); const out = all.filter((k) => want.has(k));
  return out.length ? out : all;
}

export function OverviewView({ rows, data }: { rows: any[]; data: OverviewData & { cheapest: any; sellers: { sourceId: string; name: string; rows: any[] }[]; sellerDefaulted: boolean; summary: any; weekly: any; sections?: string[]; marketing?: any; topDiscounts?: any } }) {
  const m = useMemo(() => buildComparisonModel(rows), [rows]);
  const insights = useMemo(() => buildOverviewInsights(m, data), [m, data]);
  const { inventory: inv, movers: mv, health: h } = data; const k = m.compared.length;
  const issues = healthIssueCount(h);
  const sellers = data.sellers ?? []; const sellerNames = sellers.map((x) => x.name).join(', ');
  const parts = overviewParts(!!data.marketing); const picked = new Set(data.sections?.length ? data.sections : parts.map((p) => p[0]));
  const subs: Record<string, string> = { comparison: `${rows.length} ürün`, cheapest: 'ürün başına en ucuz 5 güvenilir rakip',
    seller: `${data.sellerDefaulted ? 'satıcı seçilmedi, en çok eşleşmesi olan rakip kullanıldı' : sellers.length > 1 ? `${sellers.length} seçilen satıcı` : 'seçilen satıcı'}`, summary: 'dağılım, kapsam ve fiyat aralığı', weekly: `${dt(data.weekly.meta.from)} → ${dt(data.weekly.meta.to)}`, marketing: 'kampanyalar, fiyat değişimleri ve fırsatlar tek sayfada' };
  // Yalnızca seçilen bölümler; numaralar seçilenlere göre sıralanır (içindekiler ve bölüm başlıkları aynı listeden gelir).
  const sections = parts.filter(([k]) => picked.has(k)).map(([k, label], i) => ({ key: k, no: i + 1, title: k === 'seller' && sellerNames ? `${label}: ${sellerNames}` : label, sub: subs[k] }));
  const has = (k: OverviewPart) => sections.find((x) => x.key === k);
  return <div className="rk-view">
    <KpiRow>
      <Kpi label="İzlenen ürün" value={inv.products} hint={`${k} tanesinde güvenilir kıyas var`} />
      <Kpi label="Rakip kaynak" value={inv.sources} hint={`${inv.trackedUrls} aktif sayfa · ${inv.approvedLinks} onaylı eşleşme`} />
      <Kpi label={`Son ${mv.windowDays} gün fiyat değişimi`} value={mv.changed} tone={mv.changed ? 'info' : undefined} hint={`${mv.up} zam · ${mv.down} indirim`} />
      <Kpi label="Veri sağlığı sorunu" value={issues} tone={issues ? 'warn' : 'good'} hint={issues ? 'aşağıdaki bölüme bakın' : 'sorun yok'} />
    </KpiRow>
    <div style={{ marginBottom: 14 }}><Insights items={insights} /></div>
    <div className="rk-charts">
      <ChartCard title="İçindekiler" sub={`Bu rapor, ${sections.length === parts.length ? (parts.length === 5 ? 'beş raporun' : 'tüm raporların') : `seçilen ${sections.length} raporun`} konsolide halidir; her bölüm yeni sayfada başlar`}>
        <ol className="rk-toc">{sections.map((x) => <li key={x.key}><b>{x.title}</b><small>{x.sub}</small></li>)}</ol>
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

    {has('comparison') && <Section no={has('comparison')!.no} title={has('comparison')!.title}><ComparisonView rows={rows} /><ComparisonTable rows={rows} /></Section>}
    {has('cheapest') && <Section no={has('cheapest')!.no} title={has('cheapest')!.title}><CheapestView rows={data.cheapest.rows} /><CheapestTable rows={data.cheapest.rows} /></Section>}
    {has('seller') && <Section no={has('seller')!.no} title={has('seller')!.title} note={data.sellerDefaulted ? 'Satıcı seçilmediği için en çok onaylı eşleşmesi olan rakip kullanıldı. Başka satıcılar için rapor filtresinden satıcıları işaretleyin.' : undefined}>
      {sellers.length ? sellers.map((sl, i) => <div key={sl.sourceId} className={i ? 'rk-seller-next' : undefined}>{sellers.length > 1 && <h3 className="rk-seller-h">{sl.name}</h3>}<SellerView rows={sl.rows} /><SellerTable rows={sl.rows} /></div>)
        : <div className="rk-none">Onaylı eşleşmesi olan rakip bulunmadığından satıcı kıyası yapılamadı.</div>}
    </Section>}
    {has('summary') && <Section no={has('summary')!.no} title={has('summary')!.title}><SummaryView data={{ ...data.summary, rows }} /><SummaryTable rows={rows} data={data.summary} compact /></Section>}
    {has('weekly') && <Section no={has('weekly')!.no} title={has('weekly')!.title} note={`Dönem: ${dt(data.weekly.meta.from)} → ${dt(data.weekly.meta.to)}. Her uçta o anda geçerli güvenilir gözlem kullanılır.`}><WeeklyView rows={data.weekly.rows} /><WeeklyTable rows={data.weekly.rows} /></Section>}
    {has('topdiscounts') && data.topDiscounts && <Section no={has('topdiscounts')!.no} title={has('topdiscounts')!.title} note={`Son ${data.topDiscounts.windowDays} gün.`}><TopDiscountsView data={data.topDiscounts} compact /></Section>}
    {has('marketing') && data.marketing && <Section no={has('marketing')!.no} title={has('marketing')!.title} note={`Dönem: ${dt(data.marketing.meta.from)} → ${dt(data.marketing.meta.to)}.`}><MarketingView data={data.marketing} /></Section>}
  </div>;
}

function Section({ no, title, note, children }: { no: number; title: string; note?: string; children: React.ReactNode }) {
  return <section className="rk-sec"><h2 className="rk-sec-h"><span>{no}</span>{title}</h2>{note && <div className="sub rk-sec-n">{note}</div>}{children}</section>;
}

function HealthRow({ label, n, sub, info }: { label: string; n: number; sub?: string; info?: boolean }) {
  return <div className="rk-hrow"><span>{label}{sub && <small>{sub}</small>}</span><b style={{ color: n === 0 ? C.good : info ? C.info : C.warn }}>{n}</b></div>;
}
