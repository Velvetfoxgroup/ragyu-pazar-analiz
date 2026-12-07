'use client';
import { useState } from 'react';
import { api, downloadFile } from '@/lib/api';
import { ExportButtons } from '@/components/export-buttons';
import { t } from '@/lib/i18n';
import { Shell, useLoad, Err, Loading, Tabs, PosBadge, useMe, can } from '@/components/ui';
import { tl, pct, n, dt, pack } from '@/lib/format';
import { ComparisonView } from '@/components/reports/comparison-view';
import { CheapestView } from '@/components/reports/cheapest-view';
import { SellerView } from '@/components/reports/seller-view';
import { SummaryView } from '@/components/reports/summary-view';
import { WeeklyView } from '@/components/reports/weekly-view';
import { HeatmapView } from '@/components/reports/heatmap-view';
import { CategoryView } from '@/components/reports/category-view';
import { OverviewView, overviewParts } from '@/components/reports/overview-view';
import { ReportKitStyle } from '@/components/report-kit';
import { MarketingView } from '@/components/reports/marketing-view';

const PDF_TABS = ['overview', 'marketing', 'comparison', 'heatmap', 'categories', 'cheapest', 'seller', 'summary', 'weekly'];  // PDF çıktısı hazır olan sekmeler (apps/web/src/components/reports/registry.tsx)

function Inner() {
  const me = useMe(); const mkt = can(me, 'marketing:read'); const PARTS = overviewParts(mkt);
  const [tab, setTab] = useState('overview'); const [category, setCategory] = useState(''); const [q, setQ] = useState(''); const [stock, setStock] = useState('in'); const [ship, setShip] = useState(false); const [basis, setBasis] = useState('sale');
  const [seller, setSeller] = useState(''); const [sellerIds, setSellerIds] = useState<string[]>([]); const [secs, setSecs] = useState<string[]>(PARTS.map((p) => p[0])); const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const [pdfBusy, setPdfBusy] = useState(false); const [pdfErr, setPdfErr] = useState('');
  const cats = useLoad(() => api<string[]>('/categories'), []); const src = useLoad(() => api<any>('/sources'), []);
  const f: Record<string, any> = { category, q, stock, includeShipping: ship ? '1' : '', priceBasis: basis === 'list' ? 'list' : '', sellerSourceId: tab === 'overview' ? '' : seller, sellerSourceIds: tab === 'overview' ? sellerIds.join(',') : '', from: from ? new Date(from).toISOString() : '', to: to ? new Date(to + 'T23:59:59').toISOString() : '' };
  const sales = tab === 'sales'; const needSeller = tab === 'seller' && !seller;
  // Yanıt hangi sekme için alındıysa onunla etiketlenir: sekme değişince önceki sekmenin verisi yeni sekmenin tablosuna verilmez.
  const { data, error, loading } = useLoad(async () => ({ tab, payload: sales ? await api('/reports/sales-performance') : needSeller ? null : await api(`/reports/${tab}`, { query: f }) }), [tab, JSON.stringify(f)]);
  const d: any = data && (data as any).tab === tab ? (data as any).payload : null;
  return <>
    <Tabs value={tab} onChange={setTab} tabs={[['overview', t('reports.overview')], ['comparison', t('reports.comparison')], ['heatmap', t('reports.heatmap')], ['categories', t('reports.categories')], ['cheapest', t('reports.cheapest')], ['seller', t('reports.seller')], ['summary', t('reports.summary')], ['weekly', t('reports.weekly')], ...(mkt ? [['marketing', 'Haftalık pazarlama özeti']] : []), ['sales', t('reports.sales')]] as [string, string][]} />
    {!sales && <div className="card"><div className="row">
      <div><label>Ürün</label><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ad / kod" /></div>
      <div><label>Kategori</label><select value={category} onChange={(e) => setCategory(e.target.value)}><option value="">Tümü</option>{(cats.data ?? []).map((c) => <option key={c}>{c}</option>)}</select></div>
      {tab === 'seller' && <div><label>Satıcı</label><select value={seller} onChange={(e) => setSeller(e.target.value)}><option value="">Seçin…</option>{(src.data?.sources ?? []).map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>}
      {(tab === 'weekly' || tab === 'overview' || tab === 'marketing') && <><div><label>Başlangıç</label><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div><div><label>Bitiş</label><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div></>}
      <div><label>Stok</label><select value={stock} onChange={(e) => setStock(e.target.value)}><option value="in">Stokta olanlar</option><option value="all">Tümü</option><option value="out">Stokta olmayanlar</option></select></div>
      <div><label>Fiyat esası</label><select value={basis} onChange={(e) => setBasis(e.target.value)}><option value="sale">İndirimli (satış) fiyatı</option><option value="list">Liste fiyatı</option></select></div>
      <label style={{ display: 'flex', gap: 6, alignItems: 'center', margin: 0 }}><input type="checkbox" checked={ship} onChange={(e) => setShip(e.target.checked)} /> Kargo dahil</label>
      <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
        {PDF_TABS.includes(tab) && !needSeller && <button className="btn pri" disabled={pdfBusy} onClick={async () => { setPdfBusy(true); setPdfErr(''); try { await downloadFile(`/reports/${tab}`, { ...f, ...(tab === 'overview' ? { sections: secs.length === PARTS.length ? '' : secs.join(',') } : {}), format: 'pdf' }, `${tab}.pdf`); } catch (e: any) { setPdfErr(e.message); } finally { setPdfBusy(false); } }}>{pdfBusy ? 'PDF hazırlanıyor…' : 'PDF indir'}</button>}
        {tab !== 'overview' && tab !== 'marketing' && !needSeller && <ExportButtons path={`/reports/${tab}`} query={f} />}</span></div></div>}
    {tab === 'overview' && <div className="card"><div style={{ fontWeight: 600, marginBottom: 6 }}>PDF’e dahil edilecek bölümler</div>
      <div className="row" style={{ gap: 14, flexWrap: 'wrap' }}>{PARTS.map(([k, label]) => <label key={k} style={{ display: 'flex', gap: 6, alignItems: 'center', margin: 0 }}><input type="checkbox" checked={secs.includes(k)} onChange={(e) => setSecs((cur) => e.target.checked ? PARTS.map((p) => p[0]).filter((x) => cur.includes(x) || x === k) : cur.length > 1 ? cur.filter((x) => x !== k) : cur)} />{label}</label>)}</div>
      {secs.length === 1 && <div className="sub" style={{ marginTop: 4 }}>En az bir bölüm seçili kalmalıdır.</div>}
      {secs.includes('seller') && <div style={{ marginTop: 12 }}><div style={{ fontWeight: 600, marginBottom: 6 }}>“Seçilen satıcıyla kıyas” bölümüne girecek satıcılar <span className="sub">(hiçbiri işaretli değilse en çok eşleşmesi olan satıcı otomatik kullanılır)</span></div>
        <div className="row" style={{ gap: 14, flexWrap: 'wrap' }}>{(src.data?.sources ?? []).map((s: any) => <label key={s.id} style={{ display: 'flex', gap: 6, alignItems: 'center', margin: 0 }}><input type="checkbox" checked={sellerIds.includes(s.id)} onChange={(e) => setSellerIds((cur) => e.target.checked ? [...cur, s.id] : cur.filter((x) => x !== s.id))} />{s.name}</label>)}</div>
        {sellerIds.length > 0 && <button className="btn" style={{ marginTop: 8 }} onClick={() => setSellerIds([])}>Seçimi temizle (otomatik)</button>}</div>}
    </div>}
    <Err msg={pdfErr} />
    <Err msg={error} /><Loading on={loading || !(data && (data as any).tab === tab)} />
    {needSeller && <div className="note">Kıyaslamak için bir satıcı seçin.</div>}
    {d && !sales && d.meta && <div className="note" style={{ fontSize: 13 }}><b>Hesap kuralı:</b> {d.meta.formula} · Fiyat esası: <b>{d.meta.priceBasis}</b> · Kargo: <b>{d.meta.shippingIncluded ? 'dahil (bilinen kargo ücretleri eklendi)' : 'hariç'}</b> · Geçerlilik anı: {dt(d.meta.asOf)}</div>}
    {sales && d && <div className="warnbox"><b>Satış verisi yok.</b> {d.message}</div>}
    {d && tab === 'overview' && <><ReportKitStyle /><OverviewView rows={d.rows} data={{ ...d, sections: secs }} /></>}
    {d && tab === 'marketing' && <><ReportKitStyle /><MarketingView data={d} /></>}
    {d && tab === 'comparison' && <><ReportKitStyle /><ComparisonView rows={d.rows} /></>}
    {d && tab === 'comparison' && <div className="card tw"><table><thead><tr><th>Ürün</th><th>Paket</th><th className="r">Ragyu TL/kg</th><th>Konum</th><th className="r">En düşük</th><th className="r">Ort.</th><th className="r">Fark</th><th>Teklifler (güvenilir)</th><th>Dışlananlar</th></tr></thead><tbody>
      {d.rows.map((r: any) => <tr key={r.variantId}><td><b>{r.name}</b><div className="sub">{r.code}</div></td><td>{pack(r.packQty, r.packUnit)}</td><td className="r">{tl(r.ownUnitPrice)}{r.ownPriceApprox && <div><span className="badge b-warn" title="Aralıklı gramaj: fiyat bir adedin fiyatı, kg karşılığı orta ağırlıktan tahmin edildi">tahmini</span></div>}</td><td><PosBadge k={r.position.key} /></td><td className="r">{tl(r.stats.min)}<div className="sub">{r.stats.minSource}</div></td><td className="r">{tl(r.stats.avg)}</td><td className="r">{pct(r.position.diffPct)}</td>
        <td><details><summary>{r.stats.count} teklif</summary>{r.offers.filter((o: any) => o.eligible).map((o: any) => <div key={o.linkId} className="sub">{o.sourceName}: {tl(o.unitPrice)}</div>)}</details></td><td>{r.offers.filter((o: any) => !o.eligible).length > 0 && <details><summary>{r.offers.filter((o: any) => !o.eligible).length}</summary>{r.offers.filter((o: any) => !o.eligible).map((o: any) => <div key={o.linkId} className="sub">{o.sourceName}: {o.excludedLabel}</div>)}</details>}</td></tr>)}</tbody></table></div>}
    {d && tab === 'heatmap' && <><ReportKitStyle /><HeatmapView rows={d.rows} data={d} /></>}
    {d && tab === 'categories' && <><ReportKitStyle /><CategoryView rows={[]} data={d} /></>}
    {d && tab === 'cheapest' && <><ReportKitStyle /><CheapestView rows={d.rows} /></>}
    {d && tab === 'cheapest' && <div className="card tw"><table><thead><tr><th>Ürün</th><th className="r">Ragyu</th><th>En ucuz 5 güvenilir satıcı (TL/kg)</th><th>Dışlanan</th></tr></thead><tbody>{d.rows.map((r: any) => <tr key={r.variantId}><td><b>{r.name}</b><div className="sub">{pack(r.packQty, r.packUnit)}</div></td><td className="r">{tl(r.ownUnitPrice)}{r.ownPriceApprox && <div><span className="badge b-warn" title="Aralıklı gramaj: fiyat bir adedin fiyatı, kg karşılığı orta ağırlıktan tahmin edildi">tahmini</span></div>}</td><td>{r.top.map((o: any, i: number) => <div key={o.linkId}>{i + 1}. {o.sourceName} <b>{tl(o.unitPrice)}</b></div>)}{r.top.length === 0 && <span className="muted">güvenilir teklif yok</span>}</td><td>{r.excludedCount || ''}</td></tr>)}</tbody></table></div>}
    {d && tab === 'seller' && <><ReportKitStyle /><SellerView rows={d.rows} /></>}
    {d && tab === 'seller' && <div className="card tw"><table><thead><tr><th>Ürün</th><th className="r">Ragyu TL/kg</th><th>Satıcı ürünü</th><th className="r">Satıcı TL/kg</th><th className="r">Fark</th><th>Sonuç</th></tr></thead><tbody>{d.rows.map((r: any) => <tr key={r.variantId}><td><b>{r.name}</b></td><td className="r">{tl(r.ownUnitPrice)}{r.ownPriceApprox && <div><span className="badge b-warn" title="Aralıklı gramaj: fiyat bir adedin fiyatı, kg karşılığı orta ağırlıktan tahmin edildi">tahmini</span></div>}</td><td>{r.offer.title}{r.offer.excludedLabel && <div><span className="badge b-warn">{r.offer.excludedLabel}</span></div>}</td><td className="r">{tl(r.offer.unitPrice)}</td><td className="r">{r.diffAbs ? `${tl(r.diffAbs)} (${pct(r.diffPct)})` : '—'}</td><td>{r.verdict}</td></tr>)}{d.rows.length === 0 && <tr><td colSpan={6} className="muted">Bu satıcı ile eşleşmiş ürün yok.</td></tr>}</tbody></table></div>}
    {d && tab === 'summary' && <><ReportKitStyle /><SummaryView rows={d.rows} data={d} /></>}
    {d && tab === 'summary' && <><div className="card"><h3>Konum dağılımı ({d.total} ürün)</h3><div className="chips">{Object.entries(d.distribution).map(([k, v]: any) => <span key={k} className="chip">{t('pos.' + k)} <b>{v}</b></span>)}</div></div>
      <div className="card tw"><h3>Rakip bazında</h3><table><thead><tr><th>Rakip</th><th className="r">Onaylı eşleşme</th><th className="r">Güvenilir teklif</th><th className="r">Benden ucuz</th><th className="r">Kapsam</th></tr></thead><tbody>{d.sources.map((s: any) => <tr key={s.sourceId}><td>{s.name}</td><td className="r">{s.matched}</td><td className="r">{s.reliable}</td><td className="r">{s.cheaperThanMeCount}</td><td className="r">%{s.coveragePct}</td></tr>)}</tbody></table></div>
      <div className="card tw"><table><thead><tr><th>Ürün</th><th className="r">Ragyu</th><th className="r">Min</th><th className="r">Ort.</th><th className="r">Medyan</th><th className="r">Maks</th><th className="r">Teklif</th><th>Konum</th></tr></thead><tbody>{d.rows.map((r: any) => <tr key={r.variantId}><td>{r.name}<div className="sub">{pack(r.packQty, r.packUnit)}</div></td><td className="r">{tl(r.ownUnitPrice)}{r.ownPriceApprox && <div><span className="badge b-warn" title="Aralıklı gramaj: fiyat bir adedin fiyatı, kg karşılığı orta ağırlıktan tahmin edildi">tahmini</span></div>}</td><td className="r">{tl(r.stats.min)}</td><td className="r">{tl(r.stats.avg)}</td><td className="r">{tl(r.stats.median)}</td><td className="r">{tl(r.stats.max)}</td><td className="r">{r.stats.count}</td><td><PosBadge k={r.position.key} /></td></tr>)}</tbody></table></div></>}
    {d && tab === 'weekly' && <><ReportKitStyle /><WeeklyView rows={d.rows} /></>}
    {d && tab === 'weekly' && <div className="card tw"><div className="sub" style={{ marginBottom: 8 }}>Dönem: {dt(d.meta.from)} → {dt(d.meta.to)}. Her uçta o anda geçerli güvenilir gözlem kullanılır.</div><table><thead><tr><th>Ürün</th><th>Rakip</th><th className="r">Başlangıç</th><th className="r">Bitiş</th><th className="r">Değişim</th><th>Not</th></tr></thead><tbody>{d.rows.flatMap((r: any) => r.changes.map((c: any, i: number) => <tr key={r.variantId + i}><td>{i === 0 ? <b>{r.name}</b> : ''}{i === 0 && r.ownChangePct && <div className="sub">Ragyu {pct(r.ownChangePct)}</div>}</td><td>{c.sourceName}</td><td className="r">{n(c.startUnitPrice)}</td><td className="r">{n(c.endUnitPrice)}</td><td className="r" style={{ color: Number(c.changePct) > 0 ? 'var(--bad)' : Number(c.changePct) < 0 ? 'var(--good)' : undefined }}>{c.changePct !== null ? `${pct(c.changePct)}` : '—'}</td><td className="sub">{c.note}</td></tr>))}{d.rows.length === 0 && <tr><td colSpan={6} className="muted">Dönemde karşılaştırılabilir veri yok.</td></tr>}</tbody></table></div>}
  </>;
}
export default function Page() { return <Shell title="Raporlar" sub="Her rapor Excel veya CSV olarak indirilebilir; hesaba katılan ve dışlanan teklifler görülebilir."><Inner /></Shell>; }
