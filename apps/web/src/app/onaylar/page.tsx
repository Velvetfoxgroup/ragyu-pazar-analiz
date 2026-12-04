'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { Shell, useLoad, Err, Loading, Tabs } from '@/components/ui';
import { dt } from '@/lib/format';

const ST: Record<string, [string, string]> = { pending: ['Onay bekliyor', 'b-warn'], approved: ['Onaylandı', 'b-good'], rejected: ['Reddedildi', 'b-bad'], failed: ['Uygulanamadı', 'b-bad'] };

function Detail({ r }: { r: any }) {
  const p = r.payload ?? {};
  if (r.kind === 'source_create') return <span className="sub">{p.name} · {p.domain} · adaptör: {p.adapterKey} · her {p.checkIntervalMinutes} dk</span>;
  if (r.kind === 'source_update') return <span className="sub">{Object.entries(p.changes ?? {}).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(' · ')}</span>;
  return null;
}

function Inner() {
  const [tab, setTab] = useState('pending'); const [msg, setMsg] = useState<string | null>(null); const [busy, setBusy] = useState<string | null>(null);
  const { data, error, loading, reload } = useLoad(() => api<any>('/approvals', { query: { status: tab === 'pending' ? 'pending' : 'approved,rejected,failed' } }), [tab]);
  const decide = async (id: string, d: 'approve' | 'reject') => {
    let note: string | undefined;
    if (d === 'reject') { const x = prompt('Red gerekçesi (isteğe bağlı):'); if (x === null) return; note = x || undefined; }
    else if (!confirm('Bu istek onaylanıp hemen uygulansın mı?')) return;
    setBusy(id); setMsg(null);
    try { await api(`/approvals/${id}/${d}`, { method: 'POST', body: { note } }); reload(); } catch (x: any) { setMsg(x.message); reload(); } finally { setBusy(null); }
  };
  return <>
    <Tabs value={tab} onChange={setTab} tabs={[['pending', 'Bekleyenler'], ['done', 'Sonuçlananlar']]} />
    <Err msg={error ?? msg} /><Loading on={loading && !data} />
    {data && <div className="card tw">
      <p className="sub">{data.canDecide ? 'Çalışanların onaya gönderdiği işlemler burada görünür. Onaylarsanız işlem hemen uygulanır.' : `Onaya gönderdiğiniz işlemler ve durumları burada görünür. Toplu tarama günde ${data.dailyLimit} kez doğrudan yapılabilir; fazlası buraya düşer.`}</p>
      <table><thead><tr><th>Tarih</th><th>İstek</th><th>İsteyen</th><th>Durum</th><th></th></tr></thead><tbody>
        {data.rows.map((r: any) => <tr key={r.id}><td className="nowrap">{dt(r.created_at)}</td><td><b>{r.kindLabel}</b><div>{r.summary}</div><Detail r={r} />{r.decision_note && <div className="sub">Not: {r.decision_note}</div>}{r.status === 'failed' && <div className="sub">{r.result?.error}</div>}</td>
          <td>{r.requested_name}</td><td><span className={`badge ${ST[r.status]?.[1] ?? ''}`}>{ST[r.status]?.[0] ?? r.status}</span>{r.decided_name && <div className="sub">{r.decided_name} · {dt(r.decided_at)}</div>}</td>
          <td className="r nowrap">{r.status === 'pending' && data.canDecide && <><button className="btn sm pri" disabled={busy === r.id} onClick={() => decide(r.id, 'approve')}>Onayla</button> <button className="btn sm" disabled={busy === r.id} onClick={() => decide(r.id, 'reject')}>Reddet</button></>}</td></tr>)}
        {data.rows.length === 0 && <tr><td colSpan={5} className="muted">{tab === 'pending' ? 'Onay bekleyen istek yok.' : 'Henüz sonuçlanmış istek yok.'}</td></tr>}
      </tbody></table></div>}
  </>;
}
export default function Page() { return <Shell title="Onay istekleri" sub="Yeni kaynak, kaynak ayarı ve günlük sınırı aşan toplu tarama istekleri sistem yöneticisi onayından geçer"><Inner /></Shell>; }
