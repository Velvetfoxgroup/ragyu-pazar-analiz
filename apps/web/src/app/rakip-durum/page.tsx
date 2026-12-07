'use client';
import { useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { Shell, useLoad, Err, Loading, Tabs, useMe, can } from '@/components/ui';
import { dt, ago, n } from '@/lib/format';

function StockOuts() {
  const { data: d, error, loading } = useLoad(() => api<any>('/marketing/stock-outs'), []);
  if (!d) return <><Err msg={error} /><Loading on={loading} /></>;
  return <>
    <div className="card sub">Eşleşmiş rakip ürünlerinde stoğu tükenenler. Rakip stokta yokken ürünü öne çıkarmak (reklam, ana sayfa, kampanya) satışı artırabilir. Yalnızca güncel ve onaylı eşleşmeli veriler dikkate alınır.</div>
    {d.rows.length === 0 ? <div className="card muted">Şu an stoğu biten eşleşmiş rakip ürün yok.</div> :
      <div className="card tw"><h3>{d.summary.products} üründe en az bir rakip stokta yok{d.summary.allOut > 0 && <span className="sub"> · {d.summary.allOut} üründe hiçbir rakipte stok yok</span>}</h3>
        <table><thead><tr><th>Ürün</th><th>Stoğu biten rakip</th><th className="r">Stoktaki rakip</th><th className="r">Bizim TL/kg</th><th>Öneri</th></tr></thead><tbody>
          {d.rows.map((x: any) => <tr key={x.variantId}>
            <td><b>{x.productName}</b><div className="sub">{x.sku}</div></td>
            <td>{x.out.map((o: any) => <div key={o.sourceName}>{o.sourceName}{o.since && <span className="sub"> · {ago(o.since)}</span>}</div>)}</td>
            <td className="r">{x.inStockCount === 0 ? <span className="badge b-good">Hiçbiri</span> : x.inStockCount}</td>
            <td className="r">{n(x.ownUnit)}{x.vsInStockPct !== null && <div className="sub">stoktaki en ucuza göre %{x.vsInStockPct}</div>}</td>
            <td style={{ minWidth: 260 }}>{x.hint}</td></tr>)}
        </tbody></table></div>}
  </>;
}

function NewProducts({ onChanged }: { onChanged: () => void }) {
  const me = useMe(); const [all, setAll] = useState(false);
  const { data: d, error, loading, reload } = useLoad(() => api<any>('/marketing/new-products', { query: { all: all ? '1' : '' } }), [all]);
  const mark = async (body: any) => { await api('/marketing/new-products/read', { method: 'POST', body }); reload(); onChanged(); };
  return <>
    <div className="card sub">
      Sisteme yeni giren ve henüz hiçbir Ragyu ürünüyle eşleşmemiş rakip ürünleri haber verir. <b>Sınır:</b> sistem rakip sitelerin ürün listesini kendiliğinden taramaz; bildirim, ürün sisteme (elle ya da ileride otomatik keşifle) girdiği anda oluşur. Dosyayla toplu yüklenen ürünler bildirim üretmez. Ürünü eşleştirmek için <Link href="/eslesmeler">Eşleşmeler → Yeni ürünler</Link>.
      <div className="row" style={{ marginTop: 8, alignItems: 'center' }}><select value={all ? 'all' : 'open'} onChange={(e) => setAll(e.target.value === 'all')}><option value="open">Okunmamış</option><option value="all">Tümü</option></select>
        {can(me, 'marketing:scan') && d?.unread > 0 && <button className="btn sm" onClick={() => mark({ all: true })}>Tümünü okundu yap</button>}</div></div>
    <Err msg={error} />{!d && <Loading on={loading} />}
    {d && (d.rows.length === 0 ? <div className="card muted">{all ? 'Bildirim yok.' : 'Okunmamış yeni ürün bildirimi yok.'}</div> :
      <div className="card tw"><table><thead><tr><th>Zaman</th><th>Rakip</th><th>Ürün</th><th></th></tr></thead><tbody>
        {d.rows.map((x: any) => <tr key={x.id} style={{ fontWeight: x.readAt ? 400 : 600 }}><td className="nowrap">{dt(x.createdAt)}</td><td>{x.sourceName}</td>
          <td>{x.url ? <a href={x.url} target="_blank" rel="noopener noreferrer">{x.title}</a> : x.title}{x.handled && <span className="badge b-mute" style={{ marginLeft: 6 }}>İşlendi</span>}</td>
          <td className="r">{!x.readAt && <button className="btn sm" onClick={() => mark({ ids: [x.id] })}>Okundu</button>}</td></tr>)}
      </tbody></table></div>)}
  </>;
}

const money = (v: number | null) => (v === null ? '—' : `${n(v)} TL`);
function Shipping() {
  const { data: d, error, loading } = useLoad(() => api<any>('/marketing/shipping'), []);
  if (!d) return <><Err msg={error} /><Loading on={loading} /></>;
  const label = (f: string) => (f === 'free_over' ? 'Ücretsiz kargo sınırı' : 'Minimum sepet tutarı');
  return <>
    <div className="card sub">Rakiplerin ana sayfasındaki yazıdan okunan ücretsiz kargo sınırı ve minimum sepet tutarı. <b>Sınır:</b> bilgi yalnızca sayfada yazı olarak geçiyorsa okunur; görselin içindeyse ya da sepet sayfasında saklıysa “Bulunamadı” görünür. Kampanya okuması günde bir çalışır.</div>
    <div className="card tw"><h3>Güncel koşullar</h3><table><thead><tr><th>Rakip</th><th className="r">Ücretsiz kargo sınırı</th><th className="r">Minimum sepet</th><th>Son kontrol</th></tr></thead><tbody>
      {d.sources.map((s: any) => <tr key={s.sourceId}><td>{s.name}</td><td className="r">{s.known ? money(s.freeOver) : <span className="muted">Bulunamadı</span>}</td><td className="r">{s.known ? money(s.minBasket) : <span className="muted">Bulunamadı</span>}</td><td>{s.checkedAt ? ago(s.checkedAt) : 'Henüz okunmadı'}</td></tr>)}</tbody></table></div>
    <div className="card tw"><h3>Değişiklik geçmişi</h3>{d.changes.length === 0 ? <div className="muted">Henüz değişiklik tespit edilmedi. Sistem ilk okuduğu koşulu “değişiklik” saymaz.</div> :
      <table><thead><tr><th>Zaman</th><th>Rakip</th><th>Ne değişti</th><th className="r">Eski</th><th className="r">Yeni</th></tr></thead><tbody>
        {d.changes.map((c: any) => <tr key={c.id}><td className="nowrap">{dt(c.changedAt)}</td><td>{c.sourceName}</td><td>{label(c.field)}</td><td className="r">{money(c.oldValue)}</td><td className="r"><b>{money(c.newValue)}</b></td></tr>)}</tbody></table>}</div>
  </>;
}

function Gate() {
  const me = useMe(); const [tab, setTab] = useState('stock'); const sum = useLoad(() => api<any>('/marketing/summary'), []);
  if (!can(me, 'marketing:read')) return <div className="card muted">Bu sayfa şimdilik yalnızca sistem yöneticisine açıktır.</div>;
  const nn = sum.data?.newProducts ?? 0;
  return <><Tabs tabs={[['stock', 'Stoğu biten rakipler'], ['new', `Yeni rakip ürünler${nn ? ` (${nn})` : ''}`], ['ship', 'Kargo ve sepet koşulları']]} value={tab} onChange={setTab} />
    {tab === 'stock' ? <StockOuts /> : tab === 'new' ? <NewProducts onChanged={sum.reload} /> : <Shipping />}</>;
}
export default function Page() { return <Shell title="Rakip stok, yeni ürün ve kargo" sub="Rakiplerin stok durumu, yeni ürünleri ve kargo koşulları"><Gate /></Shell>; }
