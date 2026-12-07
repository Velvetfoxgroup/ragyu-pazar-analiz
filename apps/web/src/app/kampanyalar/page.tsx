'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { Shell, useLoad, Err, Loading, Tabs, useMe, can } from '@/components/ui';
import { CampaignRow } from '@/components/campaigns';
import { ago, dt } from '@/lib/format';

function Inner() {
  const me = useMe(); const [tab, setTab] = useState('active'); const [busy, setBusy] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null);
  const { data: d, error, loading, reload } = useLoad(() => api<any>('/campaigns'), []);
  const scan = async (sourceId?: string) => {
    setBusy(sourceId ?? 'all'); setMsg(null);
    try { const r = await api<any>('/campaigns/scan', { method: 'POST', body: sourceId ? { sourceId } : {} }); setMsg(r.scanned ? `${r.scanned} site okundu, ${r.newCount} yeni kampanya bulundu.${r.skipped ? ` ${r.skipped} site yakın zamanda okunduğu için atlandı.` : ''}` : 'Site son 30 dakikada okunduğu için tekrar okunmadı.'); reload(); }
    catch (e: any) { setMsg(e.message); } finally { setBusy(null); }
  };
  if (!d) return <><Err msg={error} /><Loading on={loading} /></>;
  const camp = d.active.filter((c: any) => c.kind === 'kampanya'); const banners = d.active.filter((c: any) => c.kind === 'afis');
  const bySource = (list: any[]) => d.sources.map((s: any) => ({ s, list: list.filter((c) => c.sourceId === s.sourceId) })).filter((x: any) => x.list.length);
  const list = tab === 'ended' ? d.ended : tab === 'banners' ? banners : camp;
  const groups = bySource(list);
  return <>
    <div className="card sub">
      Sistem her gün rakip sitelerin ana sayfasındaki afiş ve duyuruları okur. <b>Sınır:</b> görselin içine yazılmış yazı okunamaz. Bu durumda başlık, bağlantı adresinden çıkarılır (satırda “başlık bağlantı adresinden alındı” yazar) ve indirim oranı eksik olabilir. Her satırdaki başlığa tıklayarak rakibin sayfasını açıp kontrol edin.
      <div className="row" style={{ marginTop: 8, alignItems: 'center' }}>
        {can(me, 'marketing:scan') && <button className="btn pri" disabled={!!busy} onClick={() => scan()}>{busy === 'all' ? 'Okunuyor…' : 'Şimdi tara'}</button>}
        <span>{d.summary.sourcesScanned}/{d.summary.sourcesTotal} site okundu{d.summary.lastScanAt ? `, son okuma ${ago(d.summary.lastScanAt)}` : ''}.</span></div>
      {msg && <p style={{ margin: '8px 0 0' }}>{msg}</p>}
    </div>
    <Tabs tabs={[['active', `Kampanyalar (${camp.length})`], ['banners', `Tanıtım afişleri (${banners.length})`], ['ended', `Biten (${d.ended.length})`]]} value={tab} onChange={setTab} />
    {tab === 'banners' && <p className="sub">İçinde indirim sözcüğü bulunmayan afişler. Görselin içinde kampanya yazıyor olabilir; merak ettiğiniz afişin başlığına tıklayın.</p>}
    {groups.length === 0 ? <div className="card muted">{tab === 'ended' ? 'Son 14 günde biten kampanya yok.' : 'Gösterilecek kampanya yok.'}</div> :
      groups.map(({ s, list: l }: any) => <div className="card" key={s.sourceId}><h3>{s.name} <span className="sub">({l.length})</span></h3>{l.map((c: any) => <CampaignRow key={c.id} c={c} />)}</div>)}
    <div className="card tw"><h3>Okuma durumu</h3><table><thead><tr><th>Rakip</th><th>Son okuma</th><th>Sonuç</th><th></th></tr></thead><tbody>
      {d.sources.map((s: any) => <tr key={s.sourceId}><td>{s.name}</td><td>{s.lastScan ? <>{ago(s.lastScan.at)}<div className="sub">{dt(s.lastScan.at)}</div></> : 'Henüz okunmadı'}</td>
        <td>{!s.lastScan ? '—' : s.lastScan.status === 'error' ? <span style={{ color: 'var(--bad)' }}>Okunamadı: {s.lastScan.error}</span> : s.lastScan.status === 'empty' ? 'Sayfada kampanya bulunamadı' : `${s.lastScan.found} kayıt bulundu`}</td>
        <td className="r">{can(me, 'marketing:scan') && <button className="btn sm" disabled={!!busy} onClick={() => scan(s.sourceId)}>{busy === s.sourceId ? 'Okunuyor…' : 'Şimdi tara'}</button>}</td></tr>)}
    </tbody></table></div>
  </>;
}
function Gate() { const me = useMe(); return can(me, 'marketing:read') ? <Inner /> : <div className="card muted">Bu sayfa şimdilik yalnızca sistem yöneticisine açıktır.</div>; }
export default function Page() { return <Shell title="Rakip kampanyaları" sub="Rakip sitelerin ana sayfasında görünen kampanyalar"><Gate /></Shell>; }
