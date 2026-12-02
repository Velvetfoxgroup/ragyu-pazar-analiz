/** Fiyat ısı haritası: satırlar Ragyu ürünleri, sütunlar rakipler. Ekranda ve PDF'te aynıdır. */
import { Kpi, KpiRow, Insights, HeatLegend, heatBg } from '@/components/report-kit';
import { fmtPct } from '@/lib/report-insights';
import { PosBadge } from '@/components/ui';
import { n, pct, tl, pack } from '@/lib/format';

export function HeatmapView({ data }: { rows: any[]; data: any }) {
  const sources: any[] = data.sources ?? []; const rows: any[] = data.rows ?? [];
  const cells = rows.reduce((a, r) => a + Object.keys(r.cells).length, 0);
  const pricier = sources.reduce((a, s) => a + s.ragyuPricier, 0); const cheaper = sources.reduce((a, s) => a + s.ragyuCheaper, 0);
  const share = (x: number) => (cells ? fmtPct((x / cells) * 100) : '—');
  const worst = [...sources].filter((s) => s.avgDiffPct !== null).sort((a, b) => Number(b.avgDiffPct) - Number(a.avgDiffPct));
  const insights: string[] = [];
  if (!rows.length) insights.push('Güvenilir rakip teklifi olan ürün bulunmadığından bu filtrelerle ısı haritası çıkarılamadı.');
  else {
    insights.push(`${rows.length} ürün ve ${sources.length} rakipte ${cells} güvenilir fiyat kıyaslandı: ${cells ? share(pricier) : ''} oranında Ragyu daha pahalı, ${share(cheaper)} oranında daha ucuz.`);
    if (worst.length > 1) insights.push(`Ragyu’nun ortalamada en pahalı kaldığı rakip ${worst[0].name} (${Number(worst[0].avgDiffPct) >= 0 ? '+' : '−'}${fmtPct(Number(worst[0].avgDiffPct))}); en avantajlı olduğu rakip ${worst[worst.length - 1].name} (${Number(worst[worst.length - 1].avgDiffPct) >= 0 ? '+' : '−'}${fmtPct(Number(worst[worst.length - 1].avgDiffPct))}).`);
    if (data.skipped) insights.push(`${data.skipped} üründe güvenilir rakip teklifi olmadığından haritaya alınmadı.`);
  }
  return <div className="rk-view">
    <KpiRow>
      <Kpi label="Haritadaki ürün" value={rows.length} hint={data.skipped ? `${data.skipped} ürün teklifsiz` : `toplam ${data.total} ürün`} />
      <Kpi label="Rakip sütunu" value={sources.length} hint={`${cells} fiyat karşılaştırıldı`} />
      <Kpi label="Ragyu daha pahalı" value={pricier} tone="bad" hint={`${share(pricier)} hücre`} />
      <Kpi label="Ragyu daha ucuz" value={cheaper} tone="good" hint={`${share(cheaper)} hücre`} />
    </KpiRow>
    {rows.length > 0 && <section className="card tw rk-table rk-heat">
      <h3>Ürün × rakip fiyat farkı</h3>
      <div className="sub" style={{ marginBottom: 6 }}>Her hücrede rakibin TL/kg fiyatı ve Ragyu’nun o rakibe göre yüzde farkı yazar. Renk yalnızca fark yönünü gösterir; rakamlar her zaman yazılıdır. Boş hücre: o rakipte güvenilir teklif yok.</div>
      <HeatLegend />
      <table><thead><tr><th>Ürün</th><th className="r">Ragyu TL/kg</th>{sources.map((s) => <th key={s.sourceId} className="r">{s.name}</th>)}</tr></thead>
        <tbody>
          <tr className="rk-heat-avg"><td><b>Rakip bazında ortalama fark</b><div className="sub">kıyaslanan ürünlerin ortalaması</div></td><td />{sources.map((s) => { const v = s.avgDiffPct === null ? null : Number(s.avgDiffPct); return <td key={s.sourceId} className="r" style={{ background: heatBg(v) }}><b>{v === null ? '—' : pct(v)}</b><div className="sub">{s.n} ürün</div></td>; })}</tr>
          {rows.map((r) => <tr key={r.variantId}>
            <td><b>{r.name}</b> <span className="sub">{pack(r.packQty, r.packUnit)}</span><div className="sub">{r.category ?? '—'} · <PosBadge k={r.position.key} /></div></td>
            <td className="r">{tl(r.ownUnitPrice)}{r.ownPriceApprox ? ' *' : ''}</td>
            {sources.map((s) => { const c = r.cells[s.sourceId]; if (!c) return <td key={s.sourceId} className="r muted">·</td>; const v = c.diffPct === null ? null : Number(c.diffPct); return <td key={s.sourceId} className="r" style={{ background: heatBg(v) }}><b>{v === null ? '—' : pct(v)}</b><div className="sub">{n(c.unitPrice)}</div></td>; })}
          </tr>)}
        </tbody></table>
      {rows.some((r) => r.ownPriceApprox) && <div className="sub" style={{ marginTop: 6 }}>* Aralıklı gramajlı ürün: Ragyu kg fiyatı orta ağırlıktan tahmin edilmiştir.</div>}
    </section>}
    <Insights items={insights} />
  </div>;
}
