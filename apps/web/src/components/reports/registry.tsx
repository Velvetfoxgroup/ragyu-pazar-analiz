/**
 * PDF/yazdırmaya hazır raporlar. Yeni rapor eklemek için: bir "View" (grafik+yorum) ve isteğe bağlı "Table" yazıp buraya kaydedin;
 * sunucu tarafında yalnızca rapor adını izinli listeye (apps/api/src/report-pdf.ts > PDF_REPORTS) eklemek yeterlidir.
 */
import type { ReactNode } from 'react';
import { PosBadge } from '@/components/ui';
import { tl, pct, pack } from '@/lib/format';
import { ComparisonView } from './comparison-view';
import { OverviewView } from './overview-view';

export interface PrintableReport { title: string; View: (p: { rows: any[]; data: any }) => ReactNode; Table?: (p: { rows: any[] }) => ReactNode }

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

export const PRINTABLE: Record<string, PrintableReport> = {
  overview: { title: 'Genel özet raporu', View: OverviewView },
  comparison: { title: 'Ürün karşılaştırma raporu', View: ComparisonView, Table: ComparisonTable },
};
