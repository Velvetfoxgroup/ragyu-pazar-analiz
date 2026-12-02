'use client';
import { useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { Shell, useLoad, Err, Loading, Tabs, Field, useMe, can } from '@/components/ui';
import { dt, n, pct } from '@/lib/format';

function Rules({ onChanged }: { onChanged: () => void }) {
  const me = useMe(); const rules = useLoad(() => api<any[]>('/price-alert-rules'), []); const src = useLoad(() => api<any>('/sources'), []);
  const [type, setType] = useState('below_own'); const [thr, setThr] = useState('0'); const [dir, setDir] = useState('any'); const [sourceId, setSourceId] = useState(''); const [msg, setMsg] = useState<string | null>(null);
  const edit = can(me, 'alert:resolve');
  const run = async (fn: () => Promise<any>) => { setMsg(null); try { await fn(); rules.reload(); onChanged(); } catch (e: any) { setMsg(e.message); } };
  const body = (o: any = {}) => ({ type, thresholdPct: Number(thr.replace(',', '.')), direction: dir, sourceId: sourceId || null, active: true, ...o });
  return <>
    <div className="card sub">Alarm kuralı, hangi durumda size haber verileceğini belirler. Alarmlar yeni bir tarama fiyat değişimi bulduğunda oluşur. Kural yoksa alarm oluşmaz.</div>
    <Err msg={msg} /><Loading on={rules.loading} />
    {rules.data && <div className="card tw"><h3>Kurallar</h3>{rules.data.length === 0 ? <div className="muted">Henüz kural yok.{edit && <> <button className="btn sm pri" onClick={() => run(async () => { await api('/price-alert-rules', { method: 'POST', body: { type: 'below_own', thresholdPct: 0 } }); await api('/price-alert-rules', { method: 'POST', body: { type: 'change_pct', thresholdPct: 10 } }); })}>Önerilen iki kuralı ekle</button></>}</div> :
      <table><thead><tr><th>Kural</th><th>Kapsam</th><th className="r">Üretilen alarm</th><th>Durum</th><th></th></tr></thead><tbody>{rules.data.map((r: any) => <tr key={r.id}>
        <td>{r.name}</td><td>{r.source_name ?? 'Tüm rakipler'}{r.product_name ? ` · ${r.product_name}` : ''}</td><td className="r">{r.alert_count}</td><td>{r.active ? <span className="badge b-good">Açık</span> : <span className="badge b-mute">Kapalı</span>}</td>
        <td className="r nowrap">{edit && <><button className="btn sm" onClick={() => run(() => api(`/price-alert-rules/${r.id}`, { method: 'PUT', body: { name: r.name, type: r.rule_type, thresholdPct: Number(r.threshold_pct), direction: r.direction, productId: r.product_id, sourceId: r.source_id, active: !r.active } }))}>{r.active ? 'Kapat' : 'Aç'}</button> <button className="btn sm" onClick={() => { if (confirm('Kural silinsin mi? Ürettiği alarmlar da silinir.')) run(() => api(`/price-alert-rules/${r.id}`, { method: 'DELETE' })); }}>Sil</button></>}</td></tr>)}</tbody></table>}</div>}
    {edit && <div className="card"><h3>Yeni kural</h3><div className="row" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
      <Field label="Ne zaman haber verilsin?"><select value={type} onChange={(e) => { setType(e.target.value); setThr(e.target.value === 'below_own' ? '0' : '10'); }}><option value="below_own">Rakip bizim fiyatımızın altına inince</option><option value="change_pct">Rakip fiyatı belirli % değişince</option></select></Field>
      <Field label={type === 'below_own' ? 'Pay (%) — 0: tam altına inince' : 'Değişim eşiği (%)'}><input style={{ width: 90 }} value={thr} onChange={(e) => setThr(e.target.value)} inputMode="decimal" /></Field>
      {type === 'change_pct' && <Field label="Yön"><select value={dir} onChange={(e) => setDir(e.target.value)}><option value="any">Zam veya indirim</option><option value="down">Yalnız indirim</option><option value="up">Yalnız zam</option></select></Field>}
      <Field label="Rakip"><select value={sourceId} onChange={(e) => setSourceId(e.target.value)}><option value="">Tüm rakipler</option>{(src.data?.sources ?? []).map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
      <button className="btn pri" onClick={() => run(() => api('/price-alert-rules', { method: 'POST', body: body() }))}>Kuralı ekle</button></div>
      <p className="sub">Not: “Rakip bizim fiyatımızın altına inince” için ürünün onaylı bir eşleşmesi ve Ragyu fiyatı olmalıdır. Aynı durum için alarm yalnızca geçiş anında bir kez oluşur.</p></div>}
  </>;
}

function Alerts({ onChanged }: { onChanged: () => void }) {
  const me = useMe(); const [st, setSt] = useState('open'); const { data, error, loading, reload } = useLoad(() => api<any>('/price-alerts', { query: { status: st === 'all' ? '' : st } }), [st]);
  const [msg, setMsg] = useState<string | null>(null);
  const mark = async (b: any) => { setMsg(null); try { await api('/price-alerts/read', { method: 'POST', body: b }); reload(); onChanged(); } catch (e: any) { setMsg(e.message); } };
  return <>
    <div className="row" style={{ alignItems: 'center', marginBottom: 10 }}>
      <select value={st} onChange={(e) => setSt(e.target.value)}><option value="open">Okunmamış</option><option value="all">Tümü</option><option value="read">Okunmuş</option></select>
      {can(me, 'alert:resolve') && <button className="btn sm" onClick={() => mark({ all: true })}>Tümünü okundu yap</button>}<Loading on={loading} /></div>
    <Err msg={error ?? msg} />
    {data && (data.rows.length === 0 ? <div className="card muted">{st === 'open' ? 'Okunmamış alarm yok. Kural eklemediyseniz “Kurallar” sekmesinden ekleyin.' : 'Alarm yok.'}</div> :
      <div className="card tw"><table><thead><tr><th>Zaman</th><th>Alarm</th><th className="r">Rakip TL</th><th className="r">Bizim TL</th><th className="r">Fark</th><th></th></tr></thead><tbody>{data.rows.map((a: any) => <tr key={a.id} style={{ fontWeight: a.status === 'open' ? 600 : 400 }}>
        <td className="nowrap">{dt(a.created_at)}</td><td>{a.message}{a.product_code && <div className="sub"><Link href={`/urunler?q=${encodeURIComponent(a.product_code)}`}>Ürüne git</Link></div>}</td>
        <td className="r">{n(a.comp_new_unit)}</td><td className="r">{a.own_unit ? n(a.own_unit) : '—'}</td><td className="r">{pct(a.diff_pct)}</td>
        <td className="r">{a.status === 'open' && can(me, 'alert:resolve') && <button className="btn sm" onClick={() => mark({ ids: [a.id] })}>Okundu</button>}</td></tr>)}</tbody></table></div>)}
  </>;
}

function Inner() {
  const [tab, setTab] = useState('alerts'); const [k, setK] = useState(0);
  return <><Tabs tabs={[['alerts', 'Alarmlar'], ['rules', 'Kurallar']]} value={tab} onChange={setTab} />{tab === 'alerts' ? <Alerts key={k} onChanged={() => setK(k)} /> : <Rules onChanged={() => setK(k + 1)} />}</>;
}
export default function Page() { return <Shell title="Fiyat alarmları" sub="Rakip fiyatı bizim fiyatımızın altına inince veya belirli bir oranda değişince haber verir"><Inner /></Shell>; }
