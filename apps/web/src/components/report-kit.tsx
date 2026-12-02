/**
 * Yeniden kullanılabilir rapor bileşenleri (grafik kütüphanesi gerektirmez; saf HTML/CSS).
 * Hem Raporlar ekranında hem PDF baskı sayfasında aynı bileşenler kullanılır; böylece ekran = PDF.
 */
import type { ReactNode } from 'react';

export const C = { own: 'var(--brand)', avg: '#7d8fb3', low: 'var(--good)', good: 'var(--good)', bad: 'var(--bad)', info: 'var(--info)', warn: 'var(--warn)', mute: 'var(--line-strong)' };

export function Kpi({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'good' | 'bad' | 'warn' | 'info' }) {
  return <div className="rk-kpi"><span className="rk-kpi-l">{label}</span><b style={tone ? { color: C[tone] } : undefined}>{value}</b>{hint && <span className="rk-kpi-h">{hint}</span>}</div>;
}
export const KpiRow = ({ children }: { children: ReactNode }) => <div className="rk-kpis">{children}</div>;

export function ChartCard({ title, sub, children, comment }: { title: string; sub?: string; children: ReactNode; comment?: ReactNode }) {
  return <section className="rk-card"><h3>{title}</h3>{sub && <div className="sub rk-sub">{sub}</div>}{children}{comment && <p className="rk-comment">{comment}</p>}</section>;
}

/** Tek bir bütünün paylaşımı (ör. konum dağılımı): yığılmış çubuk + açıklama. */
export function StackedShare({ parts }: { parts: { label: string; value: number; color: string }[] }) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  return <div>
    <div className="rk-stack" role="img" aria-label={parts.map((p) => `${p.label}: ${p.value}`).join(', ')}>
      {parts.filter((p) => p.value > 0).map((p) => <i key={p.label} style={{ width: `${(p.value / total) * 100}%`, background: p.color }}>{p.value / total > 0.07 ? p.value : ''}</i>)}
    </div>
    <div className="rk-legend">{parts.map((p) => <span key={p.label}><i style={{ background: p.color }} />{p.label} <b>{p.value}</b> <small>({Math.round((p.value / total) * 100)}%)</small></span>)}</div>
  </div>;
}

/** Sıfır çizgisinin iki yanına uzanan yatay çubuklar (ör. rakip ortalamasına göre fark %). Pozitif = pahalı (kırmızı). */
export function DivergingBars({ rows, format }: { rows: { label: string; sub?: string; value: number }[]; format: (v: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  const hasNeg = rows.some((r) => r.value < 0); const hasPos = rows.some((r) => r.value > 0);
  const negW = hasNeg ? (hasPos ? 50 : 100) : 0; const posW = hasPos ? (hasNeg ? 50 : 100) : 0; // sıfır çizgisinin konumu: yalnız tek yön varsa tüm alan ona ayrılır
  const zero = hasNeg ? negW : 0;
  return <div className="rk-rows">{rows.map((r) => {
    const w = (Math.abs(r.value) / max) * (r.value < 0 ? negW : posW);
    return <div className="rk-row" key={r.label}>
      <div className="rk-lab" title={r.label}>{r.label}{r.sub && <small>{r.sub}</small>}</div>
      <div className="rk-plot"><span className="rk-zero" style={{ left: `${zero}%` }} />
        <i className="rk-b" style={r.value < 0 ? { right: `${100 - zero}%`, width: `${w}%`, background: C.good } : { left: `${zero}%`, width: `${w}%`, background: C.bad }} /></div>
      <div className="rk-val" style={{ color: r.value < 0 ? C.good : r.value > 0 ? C.bad : undefined }}>{r.value > 0 ? '+' : r.value < 0 ? '−' : ''}{format(Math.abs(r.value))}</div>
    </div>;
  })}</div>;
}

/** Her satırda birkaç seri yan yana (ör. Ragyu / rakip ortalaması / rakip en düşük). */
export function GroupedBars({ rows, series, format }: { rows: { label: string; values: (number | null)[] }[]; series: { name: string; color: string }[]; format: (v: number) => string }) {
  return <div>
    <div className="rk-legend">{series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}</div>
    <div className="rk-rows">{rows.map((r) => { const max = Math.max(1, ...r.values.map((v) => v ?? 0)); return <div className="rk-row rk-grp" key={r.label}>
      <div className="rk-lab" title={r.label}>{r.label}</div>
      <div className="rk-plot rk-plot-g">{r.values.map((v, i) => v == null ? null : <div className="rk-g" key={i}><i className="rk-b rk-bg" style={{ width: `${(v / max) * 70}%`, background: series[i].color }} /><span>{format(v)}</span></div>)}</div>
    </div>; })}</div>
  </div>;
}

/** Her satırda iki sayının yan yana çubuğu (ör. rakip başına zam / indirim adedi). */
export function SplitBars({ rows, a, b }: { rows: { label: string; a: number; b: number }[]; a: { name: string; color: string }; b: { name: string; color: string } }) {
  const max = Math.max(1, ...rows.map((r) => r.a + r.b));
  return <div>
    <div className="rk-legend"><span><i style={{ background: a.color }} />{a.name}</span><span><i style={{ background: b.color }} />{b.name}</span></div>
    <div className="rk-rows">{rows.map((r) => <div className="rk-row" key={r.label}>
      <div className="rk-lab" title={r.label}>{r.label}</div>
      <div className="rk-plot"><i className="rk-b" style={{ left: 0, width: `${(r.a / max) * 100}%`, background: a.color }} /><i className="rk-b" style={{ left: `${(r.a / max) * 100}%`, width: `${(r.b / max) * 100}%`, background: b.color }} /></div>
      <div className="rk-val">{r.a}/{r.b}</div></div>)}</div>
  </div>;
}

/** Tek seri yatay çubuklar (ör. rakip başına ürün sayısı). */
export function Bars({ rows, color, format }: { rows: { label: string; sub?: string; value: number }[]; color: string; format?: (v: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value)); const f = format ?? ((v: number) => String(v));
  return <div className="rk-rows">{rows.map((r) => <div className="rk-row" key={r.label}>
    <div className="rk-lab" title={r.label}>{r.label}{r.sub && <small>{r.sub}</small>}</div>
    <div className="rk-plot"><i className="rk-b" style={{ left: 0, width: `${(r.value / max) * 100}%`, background: color }} /></div>
    <div className="rk-val">{f(r.value)}</div></div>)}</div>;
}

/** Isı haritası hücre rengi: v = Ragyu'nun rakibe göre yüzde farkı (pozitif: Ragyu pahalı → kırmızı, negatif: ucuz → yeşil); ±%15'te en koyu ton. */
export const heatBg = (v: number | null | undefined): string | undefined => {
  if (v === null || v === undefined || !Number.isFinite(v) || v === 0) return undefined;
  const a = Math.round(14 + 46 * Math.min(1, Math.abs(v) / 15));
  return `color-mix(in srgb, ${v > 0 ? 'var(--bad)' : 'var(--good)'} ${a}%, transparent)`;
};
export function HeatLegend() {
  const steps = [-15, -8, -3, 0, 3, 8, 15];
  return <div className="rk-legend" aria-label="Renk skalası"><span>Ragyu daha ucuz</span>{steps.map((v) => <span key={v}><i style={{ width: 26, height: 13, background: heatBg(v) ?? 'var(--line)', border: '1px solid var(--line)' }} />{v > 0 ? '+' : ''}{v}%</span>)}<span>Ragyu daha pahalı</span></div>;
}

export function Insights({ items }: { items: string[] }) {
  return <section className="rk-card rk-insights"><h3>Özet yorum</h3><ul>{items.map((s, i) => <li key={i}>{s}</li>)}</ul><div className="sub">Yorumlar rapordaki verilerden kurallarla otomatik üretilir.</div></section>;
}

/** Ekran ve PDF'te ortak stiller (globals.css'e dokunmadan bileşenle birlikte gelir). */
export const REPORT_KIT_CSS = `
.rk-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:14px}
.rk-kpi{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);padding:12px 14px;display:flex;flex-direction:column;gap:2px}
.rk-kpi b{font-size:26px;line-height:1.15;font-variant-numeric:tabular-nums}.rk-kpi-l{font-size:13px;color:var(--muted)}.rk-kpi-h{font-size:12px;color:var(--muted)}
.rk-charts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin-bottom:14px}
.rk-card{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);padding:14px 16px;break-inside:avoid}
.rk-card h3{margin:0 0 2px}.rk-sub{margin-bottom:10px}.rk-comment{margin:10px 0 0;font-size:13px;color:var(--muted);border-top:1px solid var(--line);padding-top:8px}
.rk-wide{grid-column:1/-1}
.rk-stack{display:flex;height:28px;border-radius:6px;overflow:hidden;background:var(--line);margin:8px 0}.rk-stack i{display:flex;align-items:center;justify-content:center;color:#fff;font-style:normal;font-size:13px;font-weight:700}
.rk-legend{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:12.5px;margin:6px 0}.rk-legend span{display:inline-flex;align-items:center;gap:6px}.rk-legend i{width:11px;height:11px;border-radius:3px;display:inline-block}.rk-legend small{color:var(--muted)}
.rk-rows{display:flex;flex-direction:column;gap:5px}
.rk-row{display:grid;grid-template-columns:minmax(120px,36%) 1fr 64px;align-items:center;gap:8px;font-size:12.5px}
.rk-grp{grid-template-columns:minmax(120px,32%) 1fr}
.rk-lab{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rk-lab small{color:var(--muted);margin-left:6px}
.rk-plot{position:relative;height:16px;background:color-mix(in srgb,var(--line) 45%,transparent);border-radius:3px}
.rk-plot-g{height:auto;background:none;display:flex;flex-direction:column;gap:2px}
.rk-zero{position:absolute;top:-2px;bottom:-2px;width:1px;background:var(--muted)}
.rk-b{position:absolute;top:2px;bottom:2px;border-radius:2px}
.rk-g{display:flex;align-items:center;gap:6px;height:11px}.rk-bg{position:static;display:block;height:8px;border-radius:2px;min-width:2px}.rk-g span{font-size:11.5px;color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap}
.rk-val{text-align:right;font-variant-numeric:tabular-nums;font-weight:600}
.rk-insights ul{margin:6px 0 8px;padding-left:20px}.rk-insights li{margin:4px 0}
.rk-health{display:flex;flex-direction:column}.rk-hrow{display:flex;justify-content:space-between;align-items:baseline;gap:8px;padding:5px 0;border-bottom:1px solid var(--line);font-size:13px}.rk-hrow:last-child{border-bottom:0}.rk-hrow small{color:var(--muted);margin-left:6px}.rk-hrow b{font-size:16px;font-variant-numeric:tabular-nums}
.rk-none{color:var(--muted);font-size:13px;padding:10px 0}
/* Genel özet: bölümler (PDF'te her bölüm yeni sayfada) ve içindekiler */
.rk-sec{margin-top:26px}.rk-sec-h{display:flex;align-items:center;gap:10px;font-size:20px;margin:0 0 10px;padding-bottom:8px;border-bottom:2px solid var(--brand)}.rk-sec-h span{background:var(--brand);color:#fff;border-radius:6px;min-width:28px;height:28px;display:inline-flex;align-items:center;justify-content:center;font-size:15px}.rk-sec-n{margin-bottom:10px}
.rk-toc{margin:6px 0 0;padding-left:22px}.rk-toc li{margin:6px 0}.rk-toc small{display:block;color:var(--muted)}
.rk-sec .rk-wide{break-after:auto}.rk-seller-h{font-size:16px;margin:4px 0 8px;color:var(--brand)}.rk-seller-next{margin-top:22px}
@media print{.rk-sec{break-before:page;margin-top:0}.rk-seller-next{break-before:page;margin-top:0}}
@media(max-width:900px){.rk-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.rk-charts{grid-template-columns:1fr}.rk-row{grid-template-columns:minmax(90px,40%) 1fr 56px}}
`;
export const ReportKitStyle = () => <style dangerouslySetInnerHTML={{ __html: REPORT_KIT_CSS }} />;
