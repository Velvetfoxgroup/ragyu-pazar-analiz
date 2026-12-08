'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useLoad, Err, Loading } from '@/components/ui';
import { dt, n } from '@/lib/format';

/** Sade tablolar: sektörde en çok indirime giden ürünler, rakip bazında özet, kategori özeti ve rakip-ürün listesi. */
export function TopDiscountsView({ data: d, compact }: { data: any; compact?: boolean }) {
  const lim = compact ? 8 : 30;
  if (!d.total) return <div className="muted">Bu dönemde kayıtlı indirim hamlesi yok. Sistem, taramalarda bir ürünün fiyatı en az %5 düştüğünde ya da yeni indirim başladığında bunu kaydeder; veri biriktikçe liste dolar.</div>;
  return <>
    {d.partial && <p className="sub">Sistemde {d.dataDays} günlük veri var; seçilen dönemin tamamı henüz dolmadı, sayılar eksik olabilir.</p>}
    <h4 style={{ margin: '10px 0 4px' }}>Sektörde en çok indirime giden ürünler</h4>
    <div className="tw"><table><thead><tr><th>Ürün</th><th>İndirim yapan rakipler</th><th className="r">İndirim sayısı</th><th className="r">Ortalama oran</th><th className="r">En yüksek</th></tr></thead><tbody>
      {d.sector.slice(0, lim).map((s: any) => <tr key={s.key}><td><b>{s.name}</b>{s.category && <div className="sub">{s.category}</div>}{!s.matched && <div className="sub">eşleşmemiş rakip ürünü</div>}</td><td>{s.rivals.join(', ')}</td><td className="r"><b>{s.moves}</b></td><td className="r">%{s.avgDepthPct}</td><td className="r">%{s.maxDepthPct}</td></tr>)}
    </tbody></table></div>
    {!compact && d.categories.length > 0 && <>
      <h4 style={{ margin: '14px 0 4px' }}>Kategori bazında</h4>
      <div className="tw"><table><thead><tr><th>Kategori</th><th className="r">Ürün</th><th className="r">İndirim sayısı</th><th className="r">Ortalama oran</th></tr></thead><tbody>
        {d.categories.map((c: any) => <tr key={c.category}><td>{c.category}</td><td className="r">{c.products}</td><td className="r"><b>{c.moves}</b></td><td className="r">%{c.avgDepthPct}</td></tr>)}</tbody></table></div>
      {d.matchedShare !== null && d.matchedShare < 100 && <p className="sub">Kategori ve birleşik ürün listesi yalnızca onaylı eşleşmesi olan ürünleri kapsar (hamlelerin %{d.matchedShare}'i).</p>}</>}
    <h4 style={{ margin: '14px 0 4px' }}>Rakip bazında</h4>
    <div className="tw"><table><thead><tr><th>Rakip</th><th className="r">İndirim sayısı</th><th className="r">Farklı ürün</th><th className="r">Ortalama oran</th></tr></thead><tbody>
      {d.sources.map((s: any) => <tr key={s.sourceId}><td>{s.name}</td><td className="r"><b>{s.moves}</b></td><td className="r">{s.products}</td><td className="r">%{s.avgDepthPct}</td></tr>)}</tbody></table></div>
    {!compact && <>
      <h4 style={{ margin: '14px 0 4px' }}>Hangi rakip hangi ürüne indirim yaptı</h4>
      <div className="tw"><table><thead><tr><th>Rakip</th><th>Ürün</th><th className="r">İndirim sayısı</th><th className="r">Ortalama oran</th><th className="r">Son TL/kg</th><th>Son indirim</th></tr></thead><tbody>
        {d.products.map((p: any) => <tr key={p.competitorProductId}><td>{p.sourceName}</td><td>{p.title}{p.ownName && <div className="sub">bizim ürün: {p.ownName}</div>}</td><td className="r"><b>{p.moves}</b></td><td className="r">%{p.avgDepthPct}</td><td className="r">{p.lastUnitPrice ? n(p.lastUnitPrice) : '—'}</td><td className="nowrap">{dt(p.lastAt)}</td></tr>)}</tbody></table></div></>}
  </>;
}

export function DaysSelect({ days, setDays }: { days: string; setDays: (v: string) => void }) {
  return <>Dönem <select value={days} onChange={(e) => setDays(e.target.value)}><option value="7">Son 7 gün</option><option value="30">Son 30 gün</option><option value="90">Son 90 gün</option></select></>;
}

/** Gösterge paneli kartı (herkese açık). */
export function TopDiscountsCard() {
  const [days, setDays] = useState('30');
  const { data: d, error, loading } = useLoad(() => api<any>('/top-discounts', { query: { days } }), [days]);
  return <div className="card" id="en-cok-indirim">
    <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}><h3>En çok indirim uygulanan ürünler</h3><span><DaysSelect days={days} setDays={setDays} /> <Link href="/en-cok-indirim" className="btn sm">Ayrıntı</Link></span></div>
    <Err msg={error} />{!d && <Loading on={loading} />}
    {d && <TopDiscountsView data={d} compact />}
  </div>;
}
