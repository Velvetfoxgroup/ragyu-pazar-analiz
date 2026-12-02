/** Kategori raporu: kategori bazında Ragyu'nun rakip ortalamasına göre ortalama fiyat farkı. Ekranda ve PDF'te aynıdır. */
import { useMemo } from 'react';
import { buildCategoryInsights, fmtPct, type CategoryRow } from '@/lib/report-insights';
import { C, Kpi, KpiRow, ChartCard, DivergingBars, Insights, StackedShare, HeatLegend, heatBg } from '@/components/report-kit';
import { pct } from '@/lib/format';

export function CategoryView({ data }: { rows: any[]; data: any }) {
  const cats: CategoryRow[] = data.categories ?? []; const sources: { sourceId: string; name: string }[] = data.sources ?? []; const o: CategoryRow = data.overall;
  const insights = useMemo(() => buildCategoryInsights(data), [data]);
  const withDiff = cats.filter((c) => c.avgDiffPct !== null);
  const pricierCats = withDiff.filter((c) => Number(c.avgDiffPct) > 0.05).length; const cheaperCats = withDiff.filter((c) => Number(c.avgDiffPct) < -0.05).length;
  const ov = o.avgDiffPct === null ? null : Number(o.avgDiffPct);
  return <div className="rk-view">
    <KpiRow>
      <Kpi label="Kategori" value={cats.length} hint={`${o.products} ürün`} />
      <Kpi label="Genel ortalama fark" value={ov === null ? '—' : pct(ov)} tone={ov === null ? undefined : ov > 0.05 ? 'bad' : ov < -0.05 ? 'good' : 'info'} hint="rakip ortalamasına göre" />
      <Kpi label="Rakipten pahalı kategori" value={pricierCats} tone="bad" hint="ortalama farkı + olan" />
      <Kpi label="Rakipten ucuz kategori" value={cheaperCats} tone="good" hint="ortalama farkı − olan" />
    </KpiRow>
    {withDiff.length > 0 && <div className="rk-charts">
      <ChartCard title="Kategoriye göre ortalama fiyat farkı" sub="Rakip ortalamasına göre (kırmızı: Ragyu pahalı, yeşil: ucuz)">
        <DivergingBars rows={withDiff.map((c) => ({ label: c.name, sub: `${c.compared} ürün`, value: Math.round(Number(c.avgDiffPct) * 10) / 10 }))} format={fmtPct} />
      </ChartCard>
      <ChartCard title="Kategorilerde fiyat konumu dağılımı" sub="Kıyaslanan ürün sayısı">
        <StackedShare parts={[{ label: 'Rakipten ucuz', value: o.cheaper, color: C.good }, { label: 'Aynı seviyede', value: o.equal, color: C.info }, { label: 'Rakipten pahalı', value: o.pricier, color: C.bad }]} />
      </ChartCard>
    </div>}
    <section className="card tw rk-table"><h3>Kategori tablosu</h3>
      <div className="sub" style={{ marginBottom: 6 }}>Ortalama fark: kategorideki ürün bazlı farkların ortalaması (+ Ragyu pahalı, − ucuz). Rakip sütunları: o rakiple kıyaslanan ürünlerde ortalama fark.</div>
      <HeatLegend />
      <table><thead><tr><th>Kategori</th><th className="r">Ürün</th><th className="r">Kıyaslanan</th><th className="r">Ucuz / aynı / pahalı</th><th className="r">Ort. fark (rakip ort.)</th><th className="r">Ort. fark (en düşük)</th>{sources.map((s) => <th key={s.sourceId} className="r">{s.name}</th>)}</tr></thead>
        <tbody>{[...cats, { ...o, name: 'Tümü' }].map((c, i, all) => { const last = i === all.length - 1; const v = c.avgDiffPct === null ? null : Number(c.avgDiffPct); return <tr key={c.name} style={last ? { fontWeight: 600 } : undefined}>
          <td><b>{c.name}</b></td><td className="r">{c.products}</td><td className="r">{c.compared}</td><td className="r">{c.cheaper} / {c.equal} / {c.pricier}</td>
          <td className="r" style={{ background: heatBg(v) }}><b>{v === null ? '—' : pct(v)}</b></td><td className="r">{c.avgDiffMinPct === null ? '—' : pct(c.avgDiffMinPct)}</td>
          {sources.map((s) => { const x = c.sources.find((y) => y.sourceId === s.sourceId); const sv = x?.avgDiffPct == null ? null : Number(x.avgDiffPct); return <td key={s.sourceId} className="r" style={{ background: heatBg(sv) }}>{sv === null ? <span className="muted">·</span> : <>{pct(sv)}<div className="sub">{x!.n} ürün</div></>}</td>; })}</tr>; })}</tbody></table>
    </section>
    <Insights items={insights} />
  </div>;
}
