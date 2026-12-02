'use client';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { Shell, useLoad, Err, Loading, Tabs, LinkBadge, useMe, can } from '@/components/ui';
import { tl, pack } from '@/lib/format';
import { ReassignModal } from '@/components/reassign-modal';
import { ExportButtons } from '@/components/export-buttons';
import { DiscoveryTab } from '@/components/discovery-tab';

function Mismatches({ m }: { m: any[] }) { return m?.length ? <ul style={{ margin: 0, paddingLeft: 16 }}>{m.map((x, i) => <li key={i} style={{ color: x.severity === 'high' ? 'var(--bad)' : 'var(--warn)' }}>{x.field}: {x.ours} ≠ {x.theirs}</li>)}</ul> : <span className="muted">Çelişki yok</span>; }

function Inner() {
  const me = useMe(); const sp = useSearchParams(); const [tab, setTab] = useState(sp.get('tab') ?? 'pending'); const [msg, setMsg] = useState<string | null>(null); const [info, setInfo] = useState<string | null>(null);
  const links = useLoad(() => api<any[]>('/links', { query: { status: tab === 'done' ? 'approved,rejected,invalidated' : 'review,suggested' } }), [tab]);
  const un = useLoad(() => api<any>('/unmatched'), []); const disc = useLoad(() => api<any>('/discovery'), []);
  const [fix, setFix] = useState<any>(null); const [rev, setRev] = useState(0);
  const [sel, setSel] = useState<Set<string>>(new Set()); const [minScore, setMinScore] = useState('90');
  const toggle = (id: string) => setSel((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const clean = (links.data ?? []).filter((l: any) => !l.mismatches?.length);
  const selectClean = (min: number) => setSel(new Set(clean.filter((l: any) => min <= 0 || Number(l.score ?? 0) * 100 >= min).map((l: any) => l.id)));
  const bulk = () => act(async () => { if (!window.confirm(`${sel.size} eşleşme onaylanacak. Uyuşmazlık uyarılı kayıtlar sunucuda otomatik atlanır. Devam edilsin mi?`)) return; const r: any = await api('/links/bulk-approve', { method: 'POST', body: { ids: [...sel] } }); setSel(new Set()); setInfo(`${r.approved} eşleşme onaylandı${r.skippedMismatch ? `, ${r.skippedMismatch} uyuşmazlık uyarılı olduğu için atlandı (tek tek gerekçeyle onaylayın)` : ''}${r.skippedOther ? `, ${r.skippedOther} kayıt zaten işlenmişti` : ''}.`); });
  const act = async (fn: () => Promise<any>) => { setMsg(null); setInfo(null); try { await fn(); links.reload(); un.reload(); disc.reload(); } catch (e: any) { setMsg(e.message); } };
  const approve = (l: any) => act(async () => { let note: string | undefined; if (l.mismatches?.length) { note = window.prompt('Bu eşleşmede uyuşmazlık var. Onay gerekçesini yazın:') ?? undefined; if (!note) throw new Error('Gerekçe girilmedi; onay verilmedi.'); } await api(`/links/${l.id}/status`, { method: 'POST', body: { status: 'approved', note } }); });
  return <>
    <Err msg={msg} />{info && <div className="ok">{info}</div>}
    <Tabs value={tab} onChange={setTab} tabs={[['pending', `Onay bekleyenler${links.data && tab === 'pending' ? ` (${links.data.length})` : ''}`], ['discovery', `Yeni ürünler${disc.data?.newCount ? ` (${disc.data.newCount} yeni)` : ''}`], ['unmatched', `Eşleşmeyenler${un.data ? ` (${un.data.variants.length + un.data.competitorProducts.length})` : ''}`], ['done', 'Karara bağlananlar']]} />
    {tab !== 'discovery' && <div className="row" style={{ justifyContent: 'flex-end', marginBottom: 8 }}>{tab === 'unmatched' ? <><span className="sub">Ragyu ürünleri:</span><ExportButtons size="sm" path="/export/unmatched-ragyu" /><span className="sub">Rakip ürünleri:</span><ExportButtons size="sm" path="/export/unmatched-rakip" /></> : <ExportButtons size="sm" path="/export/links" query={{ tab }} />}</div>}
    {tab === 'discovery' ? <DiscoveryTab key={rev} onPick={(cp) => setFix({ cp })} onChanged={() => { links.reload(); un.reload(); disc.reload(); }} />
    : tab === 'unmatched' ? <>
      <div className="row" style={{ marginBottom: 10 }}>{can(me, 'match:write') && <button className="btn pri" onClick={() => act(async () => { const r: any = await api('/matching/suggest', { method: 'POST' }); setInfo(`${r.created} eşleşme önerisi üretildi. Öneriler insan onayı bekler.`); })}>Benzerlikle öneri üret</button>}</div>
      <div className="grid g2">
        <div className="card"><h3>Onaylı rakibi olmayan Ragyu ürünleri ({un.data?.variants.length ?? 0})</h3><div className="tw"><table><tbody>{(un.data?.variants ?? []).map((v: any) => <tr key={v.variant_id}><td><a href={`/urunler/${v.product_id}`}>{v.name}</a><div className="sub">{v.sku} · {pack(v.pack_qty, v.pack_unit)}</div></td><td className="r">{v.pending_count > 0 ? <span className="badge b-warn">{v.pending_count} bekliyor</span> : <a className="btn sm" href={`/urunler/${v.product_id}`}>URL ekle</a>}</td></tr>)}</tbody></table></div></div>
        <div className="card"><h3>Ragyu ürününe bağlanmamış rakip ürünleri ({un.data?.competitorProducts.length ?? 0})</h3><div className="tw"><table><tbody>{(un.data?.competitorProducts ?? []).map((c: any) => <tr key={c.id}><td>{c.title}<div className="sub">{c.source_name} · {tl(c.last_unit_price)}/kg</div></td><td className="r">{can(me, 'match:write') && <button className="btn sm" onClick={() => setFix({ cp: c })}>Eşleştir</button>}</td></tr>)}</tbody></table></div></div>
      </div></>
    : <>{tab === 'pending' && can(me, 'match:approve') && <div className="row" style={{ marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
        <button className="btn sm" onClick={() => selectClean(0)}>Uyuşmazlık uyarısı olmayanları seç ({clean.length})</button>
        <span className="nowrap">Benzerlik ≥ %<input value={minScore} onChange={(e) => setMinScore(e.target.value.replace(/\D/g, ''))} style={{ width: 52 }} inputMode="numeric" /> <button className="btn sm" onClick={() => selectClean(Number(minScore) || 0)}>ve uyarısızları seç</button></span>
        <button className="btn sm" disabled={!sel.size} onClick={() => setSel(new Set())}>Seçimi temizle</button>
        <button className="btn sm pri" disabled={!sel.size} onClick={bulk}>Seçilenleri onayla ({sel.size})</button>
        <span className="sub">Toplu onay isteğe bağlıdır; tek tek onay aynen çalışır. Uyuşmazlık uyarılı kayıtlar toplu onaya girmez.</span></div>}
      <div className="card tw"><Loading on={links.loading && !links.data} /><table><thead><tr>{tab === 'pending' && can(me, 'match:approve') && <th></th>}<th>Ragyu ürünü</th><th>Rakip ürünü</th><th>Durum</th><th>Uyuşmazlık</th><th>Kaynak</th><th></th></tr></thead><tbody>
      {(links.data ?? []).map((l: any) => <tr key={l.id}>{tab === 'pending' && can(me, 'match:approve') && <td><input type="checkbox" checked={sel.has(l.id)} disabled={!!l.mismatches?.length} title={l.mismatches?.length ? 'Uyuşmazlık uyarılı: toplu onaya girmez' : ''} onChange={() => toggle(l.id)} /></td>}<td><b>{l.product_name}</b><div className="sub">{l.sku} · {pack(l.pack_qty, l.pack_unit)}</div></td><td>{l.competitor_title}<div className="sub">{l.source_name}{l.last_unit_price ? ` · ${tl(l.last_unit_price)}/kg` : ''}</div></td><td><LinkBadge s={l.status} />{l.score && <div className="sub">benzerlik {Math.round(Number(l.score) * 100)}%</div>}{l.reviewed_by_name && <div className="sub">{l.reviewed_by_name}</div>}</td><td><Mismatches m={l.mismatches} /></td><td>{l.origin === 'manual' ? 'elle' : 'otomatik öneri'}</td>
        <td className="r nowrap">{tab === 'pending' && <>{can(me, 'match:approve') && <button className="btn sm pri" onClick={() => approve(l)}>Onayla</button>} {can(me, 'match:write') && <><button className="btn sm" onClick={() => act(() => api(`/links/${l.id}/status`, { method: 'POST', body: { status: 'rejected' } }))}>Reddet</button> <button className="btn sm" onClick={() => setFix({ link: l })}>Düzelt</button></>}</>}
          {tab === 'done' && can(me, 'match:write') && <button className="btn sm" onClick={() => setFix({ link: l })}>Eşleşmeyi değiştir</button>} {tab === 'done' && l.status === 'approved' && can(me, 'match:approve') && <button className="btn sm danger" onClick={() => act(() => api(`/links/${l.id}/status`, { method: 'POST', body: { status: 'invalidated', note: 'Geçersiz kılındı' } }))}>Geçersiz kıl</button>}{tab === 'done' && (l.status === 'rejected' || l.status === 'invalidated') && can(me, 'match:write') && <button className="btn sm" title="Eşleşmeyi tekrar inceleme listesine alır; onay yine onay yetkilisindedir" onClick={() => act(() => api(`/links/${l.id}/status`, { method: 'POST', body: { status: 'review', note: 'İncelemeye geri alındı' } }))}>İncelemeye geri al</button>}</td></tr>)}
      {links.data?.length === 0 && <tr><td colSpan={7} className="muted">Kayıt yok.</td></tr>}</tbody></table></div></>}
    {fix && <ReassignModal link={fix.link} cp={fix.cp} onClose={() => setFix(null)} onDone={(m) => { setFix(null); setInfo(m); setRev(rev + 1); links.reload(); un.reload(); disc.reload(); }} />}
  </>;
}
export default function Page() { return <Shell title="Eşleşmeler" sub="Otomatik öneriler ve elle girilen eşleşmeler insan onayı olmadan güvenilir kıyasa girmez."><Suspense fallback={null}><Inner /></Suspense></Shell>; }
