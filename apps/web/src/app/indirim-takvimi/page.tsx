'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { Shell, useLoad, Err, Loading, Tabs, useMe, can } from '@/components/ui';
import { dt, n } from '@/lib/format';

const WD = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
const dshort = (s: string) => new Date(s + 'T12:00:00').toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' });

function Opportunities() {
  const [days, setDays] = useState('7');
  const { data: d, error, loading } = useLoad(() => api<any>('/marketing/opportunities', { query: { days } }), [days]);
  return <>
    <div className="card sub">
      Rakibin son günlerde <b>indirim yaptığı ve hâlâ sürdürdüğü</b> ürünlerde senin fiyatının durumu. “Karşı kampanya” rakibin TL/kg fiyatına eşitlemektir; maliyet ve en düşük marj girildiyse onun altına inilmez. Bu yalnızca bir öneridir, fiyat kendiliğinden değişmez.
      <div className="row" style={{ marginTop: 8, alignItems: 'center' }}>Son <select value={days} onChange={(e) => setDays(e.target.value)}><option value="3">3 gün</option><option value="7">7 gün</option><option value="14">14 gün</option><option value="30">30 gün</option></select></div>
    </div>
    <Err msg={error} />{!d && <Loading on={loading} />}
    {d && (d.rows.length === 0 ? <div className="card muted">Bu dönemde, eşleşmiş ürünlerinde indirim yapan rakip yok. {d.summary.moves === 0 && 'Sistem indirim hamlelerini taramalarda fiyat düşünce fark eder; veri biriktikçe bu liste dolar.'}</div> :
      <div className="card tw"><h3>{d.summary.behind} üründe rakip daha ucuza indi, {d.summary.ahead} üründe hâlâ öndesin</h3>
        <table><thead><tr><th>Ürün</th><th>Rakip</th><th className="r">Rakip indirimi</th><th className="r">Rakip TL/kg</th><th className="r">Bizim TL/kg</th><th>Öneri</th></tr></thead><tbody>
          {d.rows.map((x: any) => <tr key={x.variantId + x.sourceName}>
            <td><b>{x.productName}</b><div className="sub">{x.sku}</div></td>
            <td>{x.sourceName}<div className="sub">{dt(x.movedAt)}</div></td>
            <td className="r">%{x.rivalDepthPct}</td><td className="r">{n(x.rivalUnit)}</td>
            <td className="r">{n(x.ownUnit)}{x.status === 'behind' && <div className="sub" style={{ color: 'var(--bad)' }}>%{x.gapPct} pahalı</div>}</td>
            <td style={{ minWidth: 260 }}>{x.status === 'ahead' ? <span className="badge b-good">Önde</span> : x.counterPrice ? <><b>{n(x.counterPrice)} TL</b> <span className="sub">(şimdi {n(x.ownPrice)} TL, %{x.counterDiscountPct} indirim)</span></> : <span className="badge b-warn">Fiyatla karşılanamaz</span>}
              <div className="sub">{x.note}</div></td></tr>)}
        </tbody></table></div>)}
  </>;
}

function Calendar() {
  const [days, setDays] = useState('90');
  const { data: d, error, loading } = useLoad(() => api<any>('/marketing/calendar', { query: { days } }), [days]);
  if (!d) return <><Err msg={error} /><Loading on={loading} /></>;
  const mx = Math.max(1, ...d.weekdays);
  return <>
    <div className="card sub">
      Rakiplerin ne zaman, hangi ürünlerde indirim yaptığı. “İndirim hamlesi”: rakip ürününde yeni başlayan indirim ya da fiyatın en az %5 düşmesi. Bir sitenin ilk okunduğu günde zaten var olan indirimler sayılmaz.
      <div className="row" style={{ marginTop: 8, alignItems: 'center' }}>Dönem <select value={days} onChange={(e) => setDays(e.target.value)}><option value="30">Son 30 gün</option><option value="90">Son 90 gün</option><option value="180">Son 180 gün</option></select></div>
      <p style={{ margin: '8px 0 0', color: d.reliable === 'good' ? undefined : 'var(--warn, #b26a00)' }}>
        {d.dataSince ? <>Sistemde <b>{d.dataDays} günlük</b> veri var. </> : 'Henüz fiyat verisi yok. '}
        {d.reliable === 'low' && 'Bu kadar az veriyle hafta günü ve bayram desenleri güvenilir değildir; sadece eğilim olarak bakın. Desenler için en az 4 hafta beklemek iyi olur.'}
        {d.reliable === 'fair' && 'Veri 2–4 hafta. Desenler yaklaşıktır; 4 haftadan sonra daha sağlam olur.'}
      </p>
    </div>
    <div className="grid g2">
      <div className="card"><h3>Hangi gün daha çok indirim var?</h3>
        {d.total === 0 ? <div className="muted">Bu dönemde indirim hamlesi yok.</div> : <>
          {d.weekdays.map((c: number, i: number) => <div key={i} className="row" style={{ alignItems: 'center', gap: 8, margin: '3px 0' }}><span style={{ width: 84 }}>{WD[i]}</span><div style={{ flex: 1, background: '#eef0f5', borderRadius: 4, height: 14 }}><div style={{ width: `${(c / mx) * 100}%`, height: 14, background: '#5b6b8c', borderRadius: 4 }} /></div><span style={{ width: 28, textAlign: 'right' }}>{c}</span></div>)}
          <p className="sub">Toplam {d.total} hamle; en yoğun gün <b>{d.busiestDay}</b>; hafta sonu payı %{d.weekendSharePct}.</p></>}
      </div>
      <div className="card"><h3>Bayram ve özel günlerde</h3>
        {d.season.length === 0 ? <div className="muted">Veri aralığında bir özel gün dönemi yok.</div> : <table><thead><tr><th>Dönem</th><th className="r">Hamle</th><th className="r">Günlük</th><th className="r">Normal gün</th></tr></thead><tbody>
          {d.season.map((p: any) => <tr key={p.id}><td>{p.label}<div className="sub">{dshort(p.windowStart)} – {dshort(p.end)}</div></td><td className="r">{p.moves}</td><td className="r"><b>{p.perDay}</b>{p.ratio !== null && p.ratio >= 1.5 && <div className="sub">normalin {p.ratio} katı</div>}</td><td className="r">{p.normalPerDay ?? '—'}</td></tr>)}</tbody></table>}
        <p className="sub">“Günlük”: o dönemde günde ortalama kaç indirim hamlesi olduğu.</p>
      </div>
    </div>
    <div className="card tw"><h3>Rakip bazında</h3>{d.sources.length === 0 ? <div className="muted">Rakip hamlesi yok.</div> :
      <table><thead><tr><th>Rakip</th><th className="r">Hamle</th><th className="r">Ürün</th><th className="r">Ortalama indirim</th><th>En çok hangi gün</th><th>Son hamle</th></tr></thead><tbody>
        {d.sources.map((s: any) => <tr key={s.sourceId}><td>{s.name}</td><td className="r">{s.moves}</td><td className="r">{s.products}</td><td className="r">%{s.avgDepthPct}</td><td>{s.busiestDay ?? '—'}</td><td>{s.lastMoveAt ? dt(s.lastMoveAt) : '—'}</td></tr>)}</tbody></table>}</div>
    <div className="card tw"><h3>Son indirim hamleleri</h3>{d.recent.length === 0 ? <div className="muted">Yok.</div> :
      <table><thead><tr><th>Zaman</th><th>Rakip</th><th>Ürün</th><th className="r">İndirim</th><th className="r">Eski → yeni fiyat</th></tr></thead><tbody>
        {d.recent.map((m: any) => <tr key={m.id}><td className="nowrap">{dt(m.at)}</td><td>{m.sourceName}</td><td>{m.title}</td><td className="r">%{m.depthPct}</td><td className="r">{m.oldPrice ? n(m.oldPrice) : '—'} → {m.newPrice ? n(m.newPrice) : '—'} TL</td></tr>)}</tbody></table>}</div>
  </>;
}

function Gate() {
  const me = useMe(); const [tab, setTab] = useState('opp');
  if (!can(me, 'marketing:read')) return <div className="card muted">Bu sayfa şimdilik yalnızca sistem yöneticisine açıktır.</div>;
  return <><Tabs tabs={[['opp', 'Fırsat önerisi'], ['cal', 'İndirim takvimi']]} value={tab} onChange={setTab} />{tab === 'opp' ? <Opportunities /> : <Calendar />}</>;
}
export default function Page() { return <Shell title="İndirim takvimi ve fırsatlar" sub="Rakip indirimleri ve karşı kampanya önerileri"><Gate /></Shell>; }
