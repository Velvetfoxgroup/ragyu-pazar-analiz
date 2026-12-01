/**
 * PDF/yazdırmaya hazır raporlar. Yeni rapor eklemek için: bir "View" (grafik+yorum) ve isteğe bağlı "Table" yazıp buraya kaydedin;
 * sunucu tarafında yalnızca rapor adını izinli listeye (apps/api/src/report-pdf.ts > PDF_REPORTS) eklemek yeterlidir.
 */
import type { ReactNode } from 'react';
import { PosBadge } from '@/components/ui';
import { tl, pct, n, dt, pack } from '@/lib/format';
import { ComparisonView } from './comparison-view';
import { OverviewView } from './overview-view';
import { CheapestView } from './cheapest-view';
import { SellerView } from './seller-view';
import { SummaryView } from './summary-view';
import { WeeklyView } from './weekly-view';

export interface PrintableReport { title: string; View: (p: { rows: any[]; data: any }) => ReactNode; Table?: (p: { rows: any[]; data: any }) => ReactNode; /** Başlığın altına yazılan ek satır (ör. seçilen satıcı, dönem). */ subtitle?: (data: any) => string }

function ComparisonTable({ rows }: { rows: any[] }) {
  const list = rows.filter((r) => r.position.key !== 'none').sort((a, b) => Number(b.position.avgDiffPct ?? -1e9) - Number(a.position.avgDiffPct ?? -1e9));
  const skipped = rows.length - list.length;
  return <section className="card tw rk-table"><h3>Ürün karşılaştırma tablosu</h3>
    <div className="sub" style={{ marginBottom: 6 }}>Rakip ortalamasına göre farka göre sıralı (en pahalıdan en ucuza). {skipped > 0 && `${skipped} ürün güvenilir rakip teklifi olmadığı için tabloya alınmadı.`}</div>
    <table><thead><tr><th>Ürün</th><th>Paket</th><th>Kategori</th><th className="r">Ragyu TL/kg</th><th>Konum</th><th className="r">En düşük</th><th className="r">Ort.</th><th className="r">Ort.’a göre</th><th className="r">Teklif</th></tr></thead>
      <tbody>{list.map((r) => <tr key={r.variantId}><td><b>{r.name}</b> <span className="sub">{r.code}</span></td><td>{pack(r.packQty, r.packUnit)}</td><td>{r.category ?? '—'}</td><td className="r">{tl(r.ownUnitPrice)}{r.ownPriceApprox ? ' *' : ''}</td><td><PosBadge k={r.position.key} /></td><td className="r nowrap">{tl(r.stats.min)} <span className="sub">{r.stats.minSource}</span></td><td className="r">{tl(r.stats.avg)}</td><td className="r">{pct(r.position.avgDiffPct)}</td><td className="r">{r.stats.count}</td></tr>)}</tbody></table>
    {list.some((r) => r.ownPriceApprox) && <div className="sub" style={{ marginTop: 6 }}>* Aralıklı gramajlı ürün: kg fiyatı orta ağırlıktan tahmin edilmiştir.</div>}
  </section>;
}

const APPROX = <span title="Aralıklı gramajlı ürün: kg fiyatı orta ağırlıktan tahmin edilmiştir."> *</span>;

function CheapestTable({ rows }: { rows: any[] }) {
  const list = rows.filter((r) => r.top?.length);
  return <section className="card tw rk-table"><h3>En ucuz satıcılar tablosu</h3>
    <div className="sub" style={{ marginBottom: 6 }}>Her ürün için en ucuz güvenilir rakip teklifleri (TL/kg). {rows.length - list.length > 0 && `${rows.length - list.length} ürün güvenilir teklif olmadığı için tabloya alınmadı.`}</div>
    <table><thead><tr><th>Ürün</th><th>Paket</th><th className="r">Ragyu TL/kg</th><th>En ucuz güvenilir satıcılar</th><th className="r">Dışlanan</th></tr></thead>
      <tbody>{list.map((r) => <tr key={r.variantId}><td><b>{r.name}</b> <span className="sub">{r.code}</span></td><td>{pack(r.packQty, r.packUnit)}</td><td className="r">{tl(r.ownUnitPrice)}{r.ownPriceApprox && APPROX}</td>
        <td>{r.top.map((o: any, i: number) => <div key={o.linkId}>{i + 1}. {o.sourceName} <b>{tl(o.unitPrice)}</b></div>)}</td><td className="r">{r.excludedCount || ''}</td></tr>)}</tbody></table>
  </section>;
}

function SellerTable({ rows }: { rows: any[] }) {
  const list = [...rows].sort((a, b) => Number(b.diffPct ?? -1e9) - Number(a.diffPct ?? -1e9));
  return <section className="card tw rk-table"><h3>Satıcı kıyas tablosu</h3>
    <div className="sub" style={{ marginBottom: 6 }}>Fark = (Ragyu − satıcı) ÷ satıcı; en pahalıdan en ucuza sıralı.</div>
    <table><thead><tr><th>Ürün</th><th className="r">Ragyu TL/kg</th><th>Satıcı ürünü</th><th className="r">Satıcı TL/kg</th><th className="r">Fark</th><th>Sonuç</th></tr></thead>
      <tbody>{list.map((r) => <tr key={r.variantId}><td><b>{r.name}</b></td><td className="r">{tl(r.ownUnitPrice)}{r.ownPriceApprox && APPROX}</td><td>{r.offer.title}{r.offer.excludedLabel && <div className="sub">{r.offer.excludedLabel}</div>}</td><td className="r">{tl(r.offer.unitPrice)}</td><td className="r">{r.diffAbs ? `${tl(r.diffAbs)} (${pct(r.diffPct)})` : '—'}</td><td>{r.verdict}</td></tr>)}</tbody></table>
  </section>;
}

function SummaryTable({ rows, data }: { rows: any[]; data: any }) {
  return <>
    <section className="card tw rk-table"><h3>Rakip bazında</h3>
      <table><thead><tr><th>Rakip</th><th className="r">Onaylı eşleşme</th><th className="r">Güvenilir teklif</th><th className="r">Benden ucuz</th><th className="r">Kapsam</th></tr></thead>
        <tbody>{(data.sources ?? []).map((s: any) => <tr key={s.sourceId}><td>{s.name}</td><td className="r">{s.matched}</td><td className="r">{s.reliable}</td><td className="r">{s.cheaperThanMeCount}</td><td className="r">%{s.coveragePct}</td></tr>)}</tbody></table></section>
    <section className="card tw rk-table"><h3>Ürün bazında fiyat özeti (TL/kg)</h3>
      <table><thead><tr><th>Ürün</th><th className="r">Ragyu</th><th className="r">Min</th><th className="r">Ort.</th><th className="r">Medyan</th><th className="r">Maks</th><th className="r">Teklif</th><th>Konum</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.variantId}><td>{r.name} <span className="sub">{pack(r.packQty, r.packUnit)}</span></td><td className="r">{tl(r.ownUnitPrice)}{r.ownPriceApprox && APPROX}</td><td className="r">{tl(r.stats.min)}</td><td className="r">{tl(r.stats.avg)}</td><td className="r">{tl(r.stats.median)}</td><td className="r">{tl(r.stats.max)}</td><td className="r">{r.stats.count}</td><td><PosBadge k={r.position.key} /></td></tr>)}</tbody></table></section>
  </>;
}

function WeeklyTable({ rows }: { rows: any[] }) {
  return <section className="card tw rk-table"><h3>Fiyat değişimi tablosu</h3>
    <table><thead><tr><th>Ürün</th><th>Rakip</th><th className="r">Başlangıç</th><th className="r">Bitiş</th><th className="r">Değişim</th><th>Not</th></tr></thead>
      <tbody>{rows.flatMap((r) => r.changes.map((c: any, i: number) => <tr key={r.variantId + i}><td>{i === 0 ? <b>{r.name}</b> : ''}{i === 0 && r.ownChangePct && <div className="sub">Ragyu {pct(r.ownChangePct)}</div>}</td><td>{c.sourceName}</td><td className="r">{n(c.startUnitPrice)}</td><td className="r">{n(c.endUnitPrice)}</td><td className="r">{c.changePct !== null ? pct(c.changePct) : '—'}</td><td className="sub">{c.note}</td></tr>))}</tbody></table>
  </section>;
}

export const PRINTABLE: Record<string, PrintableReport> = {
  overview: { title: 'Genel özet raporu', View: OverviewView },
  cheapest: { title: 'En ucuz satıcılar raporu', View: CheapestView, Table: CheapestTable },
  seller: { title: 'Seçilen satıcıyla kıyas raporu', View: SellerView, Table: SellerTable, subtitle: (d) => (d.rows[0]?.offer?.sourceName ? `Kıyaslanan satıcı: ${d.rows[0].offer.sourceName}` : '') },
  summary: { title: 'Fiyat özeti raporu', View: SummaryView, Table: SummaryTable },
  weekly: { title: 'Dönemsel fiyat değişimi raporu', View: WeeklyView, Table: WeeklyTable, subtitle: (d) => `Dönem: ${dt(d.meta.from)} → ${dt(d.meta.to)}` },
  comparison: { title: 'Ürün karşılaştırma raporu', View: ComparisonView, Table: ComparisonTable },
};
