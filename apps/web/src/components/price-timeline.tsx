'use client';
import React, { useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { useLoad, Err, Loading, COLORS } from '@/components/ui';
import { tl, pct, dt } from '@/lib/format';

const EVENT_LABEL: Record<string, string> = { price_change: 'Fiyat değişti', stock_out: 'Stokta kalmadı', stock_in: 'Tekrar stokta', discount_start: 'İndirim başladı', discount_end: 'İndirim bitti', discount_change: 'İndirim oranı değişti' };
const RANGES: [number, string][] = [[30, '30 gün'], [90, '90 gün'], [365, '1 yıl'], [0, 'Tümü']];
const DAY = 86400_000;

type Pt = { t: number; sale: string | null; unit: string | null; per: string; list: string | null; discountPct: string | null; inStock: boolean | null };
const dur = (a: string, b: string | null) => { const d = Math.max(0, (b ? new Date(b).getTime() : Date.now()) - new Date(a).getTime()); const days = Math.floor(d / DAY); return days >= 1 ? `${days} gün` : `${Math.max(1, Math.round(d / 3600_000))} saat`; };

/** Ürün paketi için rakip bazında fiyat çizgisi + stok / indirim dönemleri. `own` Ragyu'nun kendi fiyat noktaları (TL/kg). */
export function PriceTimeline({ variantId, own }: { variantId: string; own: { x: number; y: number }[] }) {
  const [days, setDays] = useState(90); const [metric, setMetric] = useState<'unit' | 'sale'>('unit'); const [off, setOff] = useState<string[]>([]);
  const { data, error, loading } = useLoad<any>(() => api(`/variants/${variantId}/timeline`, { query: { days } }), [variantId, days]);
  const series: any[] = data?.series ?? [];
  const color = (i: number) => COLORS[(i + 1) % COLORS.length];
  const shown = series.filter((s) => !off.includes(s.id));
  const span = useMemo(() => {
    const ts = [...shown.flatMap((s) => s.points.map((p: Pt) => p.t)), ...(metric === 'unit' ? own.map((p) => p.x) : [])];
    const now = Date.now(); const lo = days ? now - days * DAY : ts.length ? Math.min(...ts) : now - 30 * DAY;
    return { x0: Math.min(lo, ts.length ? Math.min(...ts) : lo), x1: now };
  }, [shown, own, days, metric]);
  const val = (p: Pt) => Number(metric === 'unit' ? p.unit : p.sale);
  const ys = shown.flatMap((s) => s.points.map(val)).filter((v) => Number.isFinite(v) && v > 0);
  if (metric === 'unit') ys.push(...own.map((p) => p.y));
  const W = 720, H = 220, PL = 48, PR = 10, PT = 8, PB = 22;
  const y0 = ys.length ? Math.min(...ys) * 0.96 : 0, y1 = ys.length ? Math.max(...ys) * 1.04 : 1;
  const sx = (x: number) => PL + ((Math.max(x, span.x0) - span.x0) / (span.x1 - span.x0 || 1)) * (W - PL - PR);
  const sy = (y: number) => H - PB - ((y - y0) / (y1 - y0 || 1)) * (H - PT - PB);
  const step = (pts: { x: number; y: number }[]) => pts.map((p, i) => (i === 0 ? `M${sx(p.x)},${sy(p.y)}` : `H${sx(p.x)}V${sy(p.y)}`)).join('') + `H${sx(span.x1)}`; // fiyat bir sonraki değişime kadar sabit
  const lanesH = shown.length * 16 + 6;

  return <div>
    <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
      <div className="chips">{RANGES.map(([d, l]) => <button key={d} className={`chip ${days === d ? 'on' : ''}`} onClick={() => setDays(d)}>{l}</button>)}</div>
      <div className="chips"><button className={`chip ${metric === 'unit' ? 'on' : ''}`} onClick={() => setMetric('unit')}>TL/kg</button><button className={`chip ${metric === 'sale' ? 'on' : ''}`} onClick={() => setMetric('sale')}>Paket fiyatı</button></div>
    </div>
    {series.length > 0 && <div className="chips" style={{ marginBottom: 6 }}>{series.map((s, i) => <button key={s.id} className={`chip ${off.includes(s.id) ? '' : 'on'}`} style={off.includes(s.id) ? undefined : { background: color(i), borderColor: color(i) }} onClick={() => setOff(off.includes(s.id) ? off.filter((x) => x !== s.id) : [...off, s.id])}>{s.name}</button>)}</div>}
    <Err msg={error} /><Loading on={loading && !data} />
    {data && (ys.length === 0 ? <div className="muted">Bu aralıkta güvenilir fiyat gözlemi yok.</div> : <>
      <svg viewBox={`0 0 ${W} ${H + lanesH}`} width="100%" role="img" aria-label="Rakip fiyat zaman çizgisi">
        {[0, 0.5, 1].map((f) => { const y = y0 + (y1 - y0) * f; return <g key={f}><line x1={PL} x2={W - PR} y1={sy(y)} y2={sy(y)} stroke="var(--line)" /><text x={PL - 4} y={sy(y) + 4} fontSize="10" textAnchor="end" fill="var(--muted)">{Math.round(y)}</text></g>; })}
        <text x={PL} y={H - 6} fontSize="10" fill="var(--muted)">{new Date(span.x0).toLocaleDateString('tr-TR')}</text><text x={W - PR} y={H - 6} fontSize="10" textAnchor="end" fill="var(--muted)">{new Date(span.x1).toLocaleDateString('tr-TR')}</text>
        {metric === 'unit' && own.length > 0 && <path d={step(own)} fill="none" stroke={COLORS[0]} strokeWidth="2.5" strokeDasharray="5 3"><title>Ragyu</title></path>}
        {shown.map((s) => { const i = series.indexOf(s); const pts = s.points.filter((p: Pt) => Number.isFinite(val(p)) && val(p) > 0); if (!pts.length) return null; return <g key={s.id}>
          <path d={step(pts.map((p: Pt) => ({ x: p.t, y: val(p) })))} fill="none" stroke={color(i)} strokeWidth="2" />
          {pts.map((p: Pt, k: number) => <circle key={k} cx={sx(p.t)} cy={sy(val(p))} r={p.discountPct ? 4 : 2.5} fill={p.discountPct ? '#d97706' : color(i)} stroke={p.inStock === false ? '#b91c1c' : 'none'} strokeWidth="2"><title>{`${s.name} · ${dt(new Date(p.t))}\nPaket ${tl(p.sale)}${p.unit ? ` · ${tl(p.unit)}/${p.per}` : ''}${p.list ? `\nListe ${tl(p.list)}${p.discountPct ? ` · %${Number(p.discountPct).toFixed(1)} indirim` : ''}` : ''}${p.inStock === false ? '\nStokta yok' : ''}`}</title></circle>)}</g>; })}
        <g transform={`translate(0 ${H})`}>{shown.map((s, k) => { const i = series.indexOf(s); const cs = data.periods.campaigns.filter((p: any) => p.sourceName === s.name.split(' · ')[0]);
          const so = data.periods.stockouts.filter((p: any) => p.sourceName === s.name.split(' · ')[0]);
          const bar = (p: any, fill: string, ttl: string, dy: number) => { const a = sx(new Date(p.start).getTime()), b = sx(p.end ? new Date(p.end).getTime() : span.x1); return <rect key={p.start + fill} x={a} y={k * 16 + dy} width={Math.max(3, b - a)} height={6} fill={fill} rx="2"><title>{ttl}</title></rect>; };
          return <g key={s.id}><text x={PL - 4} y={k * 16 + 9} fontSize="9" textAnchor="end" fill={color(i)}>{s.name.slice(0, 9)}</text>
            {cs.map((p: any) => bar(p, '#f59e0b', `İndirimli dönem: ${dt(p.start)} – ${p.end ? dt(p.end) : 'devam ediyor'}${p.maxDiscountPct ? ` · en çok %${Number(p.maxDiscountPct).toFixed(1)}` : ''}`, 0))}
            {so.map((p: any) => bar(p, '#dc2626', `Stokta yok: ${dt(p.start)} – ${p.end ? dt(p.end) : 'devam ediyor'}`, 7))}</g>; })}</g>
      </svg>
      <div className="sub"><i style={{ display: 'inline-block', width: 14, height: 3, background: COLORS[0], marginRight: 4 }} />Ragyu (kesik çizgi) · <span style={{ color: '#d97706' }}>■</span> indirimli dönem · <span style={{ color: '#dc2626' }}>■</span> stokta yok dönemi · turuncu nokta = indirimli gözlem. Çizgi, fiyat değişene kadar yatay gider.</div>
      <h3 style={{ marginTop: 14 }}>Kampanya (indirim) dönemleri</h3>
      <div className="tw"><table><thead><tr><th>Satıcı</th><th>Başlangıç</th><th>Bitiş</th><th>Süre</th><th className="r">İndirim</th><th className="r">Liste → satış</th></tr></thead><tbody>
        {data.periods.campaigns.map((p: any, i: number) => <tr key={i}><td>{p.sourceName}</td><td className="nowrap">{dt(p.start)}</td><td className="nowrap">{p.ongoing ? <span className="badge b-warn">devam ediyor</span> : dt(p.end)}</td><td>{dur(p.start, p.end)}</td><td className="r">{p.discountPct ? `%${Number(p.discountPct).toFixed(1)}` : '—'}{p.maxDiscountPct && p.maxDiscountPct !== p.discountPct && <div className="sub">en çok %{Number(p.maxDiscountPct).toFixed(1)}</div>}</td><td className="r">{p.listPrice ? tl(p.listPrice) : '—'}{p.salePrice ? <> → {tl(p.salePrice)}</> : null}</td></tr>)}
        {data.periods.campaigns.length === 0 && <tr><td colSpan={6} className="muted">Bu aralıkta indirimli (üstü çizili fiyatlı) dönem görülmedi.</td></tr>}</tbody></table></div>
      <h3 style={{ marginTop: 14 }}>Stokta olmayan dönemler</h3>
      <div className="tw"><table><thead><tr><th>Satıcı</th><th>Başlangıç</th><th>Bitiş</th><th>Süre</th></tr></thead><tbody>
        {data.periods.stockouts.map((p: any, i: number) => <tr key={i}><td>{p.sourceName}</td><td className="nowrap">{dt(p.start)}</td><td className="nowrap">{p.ongoing ? <span className="badge b-bad">şu an stokta yok</span> : dt(p.end)}</td><td>{dur(p.start, p.end)}</td></tr>)}
        {data.periods.stockouts.length === 0 && <tr><td colSpan={4} className="muted">Bu aralıkta stoksuz kalma görülmedi.</td></tr>}</tbody></table></div>
      <h3 style={{ marginTop: 14 }}>Son değişiklikler</h3>
      <div className="tw"><table><thead><tr><th>Tarih</th><th>Satıcı</th><th>Olay</th><th>Ayrıntı</th></tr></thead><tbody>
        {data.events.slice(0, 30).map((e: any) => <tr key={e.id}><td className="nowrap">{dt(e.at)}</td><td>{e.sourceName}</td><td><span className={`badge ${e.type === 'stock_out' ? 'b-bad' : e.type === 'stock_in' ? 'b-good' : e.type.startsWith('discount') ? 'b-warn' : ''}`}>{EVENT_LABEL[e.type]}</span></td>
          <td>{e.type === 'price_change' ? <>{tl(e.oldPrice)} → <b>{tl(e.newPrice)}</b> <span style={{ color: Number(e.changePct) > 0 ? 'var(--bad)' : 'var(--good)' }}>({pct(Number(e.changePct).toFixed(1))})</span></> : e.type.startsWith('discount') && e.discountPct ? `%${Number(e.discountPct).toFixed(1)}${e.listPrice ? ` · liste ${tl(e.listPrice)}` : ''}` : ''}</td></tr>)}
        {data.events.length === 0 && <tr><td colSpan={4} className="muted">Bu aralıkta değişiklik kaydı yok. Olaylar bu sürümden itibaren (ve eski gözlemlerden türetilerek) kaydedilir.</td></tr>}</tbody></table></div>
    </>)}
  </div>;
}
