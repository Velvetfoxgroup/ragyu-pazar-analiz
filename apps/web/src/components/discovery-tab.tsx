'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { Err, Loading, useLoad, useMe, can } from '@/components/ui';
import { ExportButtons } from '@/components/export-buttons';
import { tl, pack, dt } from '@/lib/format';

/**
 * Yeni ürün keşfi: hiçbir Ragyu ürününe bağlanmamış rakip ürünleri, en benzer Ragyu ürünü önerileriyle.
 * "Eşleştir" yalnızca onay bekleyen eşleşme açar; onay "Onay bekleyenler" sekmesinde yetkilidedir.
 */
export function DiscoveryTab({ onPick, onChanged }: { onPick: (cp: any) => void; onChanged: () => void }) {
  const me = useMe(); const [days, setDays] = useState('all'); const [sourceId, setSourceId] = useState(''); const [dismissed, setDismissed] = useState(false);
  const src = useLoad(() => api<any>('/sources'), []);
  const { data, error, loading, reload } = useLoad(() => api<any>('/discovery', { query: { days, sourceId, dismissed: dismissed ? '1' : '' } }), [days, sourceId, dismissed]);
  const [msg, setMsg] = useState<string | null>(null); const [info, setInfo] = useState<string | null>(null);
  const act = async (fn: () => Promise<any>, ok?: string) => { setMsg(null); setInfo(null); try { await fn(); if (ok) setInfo(ok); reload(); onChanged(); } catch (e: any) { setMsg(e.message); } };
  const write = can(me, 'match:write');
  return <>
    <Err msg={msg} />{info && <div className="ok">{info}</div>}
    <div className="note">Sisteme girmiş ama hiçbir Ragyu ürününe bağlanmamış rakip ürünleri. Her ürün için en benzer Ragyu ürünleri önerilir; “Eşleştir” dediğinizde eşleşme <b>onay bekleyenlere</b> düşer, onay ayrıca verilir. Bu liste rakip sitelerin ürün sayfalarını kendiliğinden gezmez; yalnızca eklenen/yüklenen bağlantılardan gelen ürünleri gösterir.</div>
    <div className="card"><div className="row">
      <div><label>Ne zaman girdi</label><select value={days} onChange={(e) => setDays(e.target.value)}><option value="7">Son 7 gün</option><option value="30">Son 30 gün</option><option value="all">Tümü</option></select></div>
      <div><label>Rakip</label><select value={sourceId} onChange={(e) => setSourceId(e.target.value)}><option value="">Tümü</option>{(src.data?.sources ?? []).map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
      <label style={{ display: 'flex', gap: 6, alignItems: 'center', margin: 0 }}><input type="checkbox" checked={dismissed} onChange={(e) => setDismissed(e.target.checked)} /> Yok sayılanları göster</label>
      <span style={{ marginLeft: 'auto' }}><ExportButtons path="/export/discovery" /></span></div></div>
    <Loading on={loading && !data} /><Err msg={error} />
    {data && <div className="card tw"><div className="sub" style={{ marginBottom: 6 }}>{data.total} ürün{data.newCount > 0 && !dismissed ? ` · son ${data.newDays} günde girenler: ${data.newCount}` : ''}</div>
      <table><thead><tr><th>Rakip ürünü</th><th>Önerilen Ragyu ürünleri</th><th></th></tr></thead><tbody>
        {data.items.map((c: any) => <tr key={c.id}>
          <td><b>{c.title}</b> {c.isNew && <span className="badge b-info">yeni</span>}<div className="sub">{c.sourceName} · {c.lastUnitPrice ? `${tl(c.lastUnitPrice)}/kg` : 'fiyat yok'} · {dt(c.createdAt)}</div>{c.url && <div className="sub trunc" title={c.url}>{c.url}</div>}</td>
          <td>{c.suggestions.length === 0 ? <span className="muted">Benzer Ragyu ürünü bulunamadı</span> : c.suggestions.map((s: any) => <div key={s.variantId} style={{ marginBottom: 6 }}>
            <b>{s.productName}</b> <span className="sub">{pack(s.packQty, s.packUnit)} · benzerlik %{s.score}</span>
            {s.mismatches.length > 0 && <div className="sub" style={{ color: 'var(--warn)' }}>Uyuşmazlık: {s.mismatches.map((m: any) => `${m.field}: ${m.ours} ≠ ${m.theirs}`).join('; ')}</div>}
            {write && !c.dismissed && <> <button className="btn sm pri" onClick={() => act(() => api('/links', { method: 'POST', body: { variantId: s.variantId, competitorProductId: c.id } }), `“${c.title}” için eşleşme açıldı; “Onay bekleyenler” sekmesinde onay bekliyor.`)}>Eşleştir</button></>}
          </div>)}</td>
          <td className="r nowrap">{write && !c.dismissed && <><button className="btn sm" onClick={() => onPick({ id: c.id, title: c.title, source_name: c.sourceName, last_unit_price: c.lastUnitPrice })}>Başka ürünle eşleştir</button> <button className="btn sm" title="Listeden kaldırır; silmez, “Yok sayılanları göster” ile geri alınır" onClick={() => act(() => api(`/discovery/${c.id}/dismiss`, { method: 'POST', body: { dismissed: true } }))}>Yok say</button></>}
            {write && c.dismissed && <button className="btn sm" onClick={() => act(() => api(`/discovery/${c.id}/dismiss`, { method: 'POST', body: { dismissed: false } }))}>Geri al</button>}</td></tr>)}
        {data.items.length === 0 && <tr><td colSpan={3} className="muted">Eşleştirilmeyi bekleyen yeni rakip ürünü yok.</td></tr>}</tbody></table></div>}
  </>;
}
