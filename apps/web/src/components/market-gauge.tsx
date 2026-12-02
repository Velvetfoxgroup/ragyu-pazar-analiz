import { tl } from '@/lib/format';

/**
 * Pazar konumu göstergesi: çubuk = rakiplerin güvenilir en düşük → en yüksek TL/kg aralığı,
 * dik çizgi = rakip ortalaması, yuvarlak = Ragyu. Ragyu aralığın dışındaysa yuvarlak ilgili uca yapışır.
 * Renk yalnızca yardımcıdır: konum her zaman metinle de yazılır (“3. / 8”).
 */
export function MarketGauge({ own, stats, rank }: { own: string | null; stats: { count: number; min: string | null; avg: string | null; max: string | null }; rank: number | null }) {
  if (!own || !stats.count || stats.min === null || stats.max === null) return <span className="muted">—</span>;
  const o = Number(own), lo = Number(stats.min), hi = Number(stats.max), avg = stats.avg === null ? null : Number(stats.avg);
  const at = (v: number) => (hi > lo ? Math.min(100, Math.max(0, ((v - lo) / (hi - lo)) * 100)) : 50);
  const tone = o < lo ? 'var(--good)' : o > hi ? 'var(--bad)' : 'var(--brand)';
  const label = o < lo ? 'Rakiplerin hepsinden ucuz' : o > hi ? 'Rakiplerin hepsinden pahalı' : o === lo ? 'En ucuz rakiple aynı' : 'Rakiplerin arasında';
  const title = `${label}. Rakip aralığı ${tl(stats.min)} – ${tl(stats.max)}${avg !== null ? `, ortalama ${tl(stats.avg)}` : ''}; Ragyu ${tl(own)}.`;
  return <div style={{ minWidth: 130 }} title={title}>
    <div role="img" aria-label={title} style={{ position: 'relative', height: 8, margin: '6px 5px 4px', borderRadius: 4, background: 'var(--line)' }}>
      {avg !== null && <i style={{ position: 'absolute', left: `${at(avg)}%`, top: -3, bottom: -3, width: 2, background: 'var(--muted)' }} />}
      <i style={{ position: 'absolute', left: `${at(o)}%`, top: -3, width: 14, height: 14, marginLeft: -7, borderRadius: '50%', background: tone, border: '2px solid var(--panel)', boxSizing: 'border-box' }} />
    </div>
    <div className="sub" style={{ display: 'flex', justifyContent: 'space-between' }}><span>{Number(stats.min).toFixed(0)}</span>{rank ? <b style={{ color: 'var(--ink)' }}>{rank}. / {stats.count + 1}</b> : null}<span>{Number(stats.max).toFixed(0)}</span></div>
  </div>;
}
