'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { Shell, useLoad, Err, Loading, Tabs, useMe, can } from '@/components/ui';
import { campaignLink, BASIS, SpecialDayTable } from '@/components/campaigns';
import { ago, dt } from '@/lib/format';

function Inner() {
  const me = useMe(); const [tab, setTab] = useState('active'); const [busy, setBusy] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null); const [onlyMine, setOnlyMine] = useState(false);
  const { data: d, error, loading, reload } = useLoad(() => api<any>('/campaigns'), []);
  const sd = useLoad(() => api<any>('/campaigns/special-days'), []);
  const scan = async (sourceId?: string) => {
    setBusy(sourceId ?? 'all'); setMsg(null);
    try { const r = await api<any>('/campaigns/scan', { method: 'POST', body: sourceId ? { sourceId } : {} }); setMsg(r.scanned ? `${r.scanned} site okundu, ${r.newCount} yeni kampanya bulundu.${r.skipped ? ` ${r.skipped} site yakın zamanda okunduğu için atlandı.` : ''}` : 'Site son 30 dakikada okunduğu için tekrar okunmadı.'); reload(); }
    catch (e: any) { setMsg(e.message); } finally { setBusy(null); }
  };
  if (!d) return <><Err msg={error} /><Loading on={loading} /></>;
  const days: any[] = sd.data?.days ?? [];
  const base = tab === 'ended' ? d.ended : d.active;
  const list = onlyMine ? base.filter((c: any) => c.matched?.length) : base;
  const groups = d.sources.map((s: any) => ({ s, list: list.filter((c: any) => c.sourceId === s.sourceId) })).filter((x: any) => x.list.length);
  return <>
    <div className="card sub">
      Sistem her gün rakip sitelerin ana sayfasındaki kampanyaları okur. Başlığa tıklayınca rakibin kampanya sayfası açılır. Yalnızca indirim, yüzde, “al öde”, hediye ya da ücretsiz kargo gibi somut bir teklifi olanlar kampanya sayılır; logo ve kategori görselleri gösterilmez.
      Görsel afişlerin üzerindeki yazı sunucuda okunur; süslü yazı ya da fotoğraf üstündeki küçük yazılar okunamayabilir, bunlar aşağıda “Okunamayan afişler” altında ayrıca listelenir.
      <div className="row" style={{ marginTop: 8, alignItems: 'center' }}>
        {can(me, 'marketing:scan') && <button className="btn pri" disabled={!!busy} onClick={() => scan()}>{busy === 'all' ? 'Okunuyor…' : 'Şimdi tara'}</button>}
        <span>{d.summary.sourcesScanned}/{d.summary.sourcesTotal} site okundu{d.summary.lastScanAt ? `, son okuma ${ago(d.summary.lastScanAt)}` : ''}.</span>
        <label style={{ marginLeft: 'auto' }}><input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} /> Yalnız karşılaştırdığımız ürünlerde olanlar ({d.summary.matchedCount})</label></div>
      {msg && <p style={{ margin: '8px 0 0' }}>{msg}</p>}
      {d.ocrAvailable === false && <p style={{ margin: '8px 0 0', color: 'var(--warn, #b26a00)' }}>Görsel okuma programı (Tesseract) bu sunucuda kurulu değil; yalnız yazı olarak duran kampanyalar bulunur. Kurmak için sunucuda <code>docker compose up -d --build</code> çalıştırın.</p>}
    </div>
    <Tabs tabs={[['active', `Kampanyalar (${d.active.length})`], ['ended', `Biten (${d.ended.length})`], ['days', `Özel günlere göre (${days.length})`]]} value={tab} onChange={setTab} />
    {tab === 'days' ? <>
      <div className="card sub">Başlığında, açıklamasında ya da afişindeki yazıda özel gün adı (Yılbaşı, Ramazan Bayramı, Kurban Bayramı, Black Friday, Sevgililer Günü, Anneler Günü, Babalar Günü, Cumhuriyet Bayramı, 23 Nisan gibi) geçen kampanyalar, özel güne göre ayrı listelenir. Biten kampanyalar da görünür. Etiket yazıdan çıkarılır; afişin yazısı okunamadıysa o kampanya burada çıkmaz.</div>
      {days.length === 0 ? <div className="card muted">Özel gün adı geçen kampanya henüz bulunmadı.</div> :
        days.map((x: any) => <div className="card tw" key={x.key}><h3>{x.label} kampanyaları <span className="sub">({x.campaigns.length})</span></h3><SpecialDayTable list={x.campaigns} /></div>)}
    </> : groups.length === 0 ? <div className="card muted">{onlyMine ? 'Karşılaştırdığımız ürünleri içeren kampanya bulunamadı.' : tab === 'ended' ? 'Son 14 günde biten kampanya yok.' : 'Gösterilecek kampanya yok.'}</div> :
      groups.map(({ s, list: l }: any) => <div className="card tw" key={s.sourceId}><h3>{s.name} <span className="sub">({l.length})</span></h3>
        <table><thead><tr><th>Kampanya</th><th>Teklif</th><th>Bitiş</th><th>Ürünler</th></tr></thead><tbody>
          {l.map((c: any) => { const link = campaignLink(c); return <tr key={c.id}>
            <td style={{ minWidth: 280 }}><b>{link ? <a href={link} target="_blank" rel="noopener noreferrer">{c.title}</a> : c.title}</b>{c.isNew && <span className="badge b-warn" style={{ marginLeft: 8 }}>Yeni</span>}{c.specialDays?.map((x: any) => <span key={x.key} className="badge" style={{ marginLeft: 8 }}>{x.label}</span>)}
              {c.description && <div className="sub">{c.description}</div>}
              {BASIS[c.textBasis] && <div className="sub">{BASIS[c.textBasis]}</div>}</td>
            <td>{c.offerText ?? '—'}</td>
            <td className="nowrap">{c.endsAt ? new Date(c.endsAt + 'T12:00:00').toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' }) : '—'}</td>
            <td>{c.matched?.length > 0 ? <><span className="badge b-good">Karşılaştırdığımız ürünlerde</span><div className="sub">{c.matched.slice(0, 3).join(', ')}{c.matched.length > 3 ? ` +${c.matched.length - 3}` : ''}</div></> : c.productCount ? <span className="sub">{c.productCount} ürün</span> : '—'}</td></tr>; })}
        </tbody></table></div>)}
    {d.unreadable?.length > 0 && <details className="card"><summary><b>Okunamayan afişler ({d.unreadable.length})</b> <span className="sub">kampanya sayılmadı; merak ediyorsanız açıp bakın</span></summary>
      {d.unreadable.map((u: any, i: number) => <div key={i} style={{ padding: '6px 0', borderTop: '1px solid var(--line, #e7e7ee)' }}>{u.sourceName} · <a href={u.linkUrl ?? u.imageUrl} target="_blank" rel="noopener noreferrer">afişi aç</a> <span className="sub">· {u.reason}</span></div>)}</details>}
    <div className="card tw"><h3>Okuma durumu</h3><table><thead><tr><th>Rakip</th><th>Son okuma</th><th>Sonuç</th><th></th></tr></thead><tbody>
      {d.sources.map((s: any) => <tr key={s.sourceId}><td>{s.name}</td><td>{s.lastScan ? <>{ago(s.lastScan.at)}<div className="sub">{dt(s.lastScan.at)}</div></> : 'Henüz okunmadı'}</td>
        <td>{!s.lastScan ? '—' : s.lastScan.status === 'error' ? <span style={{ color: 'var(--bad)' }}>Okunamadı: {s.lastScan.error}</span> : s.lastScan.status === 'empty' ? 'Sayfada kampanya bulunamadı' : `${s.lastScan.found} kampanya bulundu`}</td>
        <td className="r">{can(me, 'marketing:scan') && <button className="btn sm" disabled={!!busy} onClick={() => scan(s.sourceId)}>{busy === s.sourceId ? 'Okunuyor…' : 'Şimdi tara'}</button>}</td></tr>)}
    </tbody></table></div>
  </>;
}
function Gate() { const me = useMe(); return can(me, 'marketing:read') ? <Inner /> : <div className="card muted">Bu sayfa şimdilik yalnızca sistem yöneticisine açıktır.</div>; }
export default function Page() { return <Shell title="Rakip kampanyaları" sub="Rakip sitelerin ana sayfasında görünen kampanyalar"><Gate /></Shell>; }
