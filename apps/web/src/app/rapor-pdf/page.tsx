'use client';
/**
 * PDF için baskı görünümü. Kullanıcı bu sayfayı doğrudan da açıp yazdırabilir; sunucu ise aynı sayfayı başsız Chromium ile açıp PDF'e çevirir.
 * Veri hazır olduğunda <body data-report-ready="1">, hata olursa data-report-error ayarlanır (sunucu bunu bekler).
 */
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { dt } from '@/lib/format';
import { PRINTABLE } from '@/components/reports/registry';
import { ReportKitStyle } from '@/components/report-kit';
import { overviewParts, parseSections } from '@/components/reports/overview-view';

const FILTER_LABELS: [string, string, (v: string) => string][] = [
  ['category', 'Kategori', (v) => v], ['q', 'Ürün araması', (v) => v], ['stock', 'Stok', (v) => ({ in: 'Stokta olanlar', all: 'Tümü', out: 'Stokta olmayanlar' } as any)[v] ?? v],
];

export default function Page() {
  const [state, setState] = useState<{ report: string; query: Record<string, string>; data: any; me: any } | null>(null); const [err, setErr] = useState('');
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search); const report = sp.get('report') ?? 'comparison'; sp.delete('report');
    const query = Object.fromEntries(sp.entries());
    if (!PRINTABLE[report]) { setErr('Bu rapor için PDF desteklenmiyor.'); return; }
    Promise.all([api<any>(`/reports/${report}`, { query }), api<any>('/auth/me')]).then(([data, me]) => setState({ report, query, data: report === 'overview' ? { ...data, sections: parseSections(query.sections, !!data.marketing) } : data, me })).catch((e) => setErr(e.message ?? 'Rapor yüklenemedi.'));
  }, []);
  useEffect(() => {
    if (state) { const t = setTimeout(() => document.body.setAttribute('data-report-ready', '1'), 150); return () => clearTimeout(t); }
    if (err) document.body.setAttribute('data-report-error', err);
  }, [state, err]);
  if (err) return <div className="err" style={{ margin: 24 }}>{err}</div>;
  if (!state) return <div className="muted" style={{ margin: 24 }}>Rapor hazırlanıyor…</div>;
  const def = PRINTABLE[state.report]; const { meta, rows } = state.data;
  const filters = FILTER_LABELS.filter(([k]) => state.query[k]).map(([k, l, f]) => `${l}: ${f(state.query[k])}`);
  if (!state.query.category) filters.unshift('Kategori: Tümü');
  if (!state.query.stock) filters.push('Stok: Stokta olanlar');
  if (state.report === 'overview') { const sel = state.data.sections as string[]; filters.push(`Bölümler: ${sel.length === overviewParts(!!state.data.marketing).length ? 'tümü' : overviewParts(!!state.data.marketing).filter(([k]) => sel.includes(k)).map((x) => x[1]).join(', ')}`); }
  filters.push(`Fiyat esası: ${meta.priceBasis}`, `Kargo: ${meta.shippingIncluded ? 'dahil' : 'hariç'}`);
  return <div className="rk-print">
    <style dangerouslySetInnerHTML={{ __html: `:root{color-scheme:light}html,body{background:#fff!important;color:#000}.rk-print{padding:0;max-width:none}.rk-hd{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:2px solid var(--brand);padding-bottom:10px;margin-bottom:14px}.rk-hd h1{font-size:22px;margin:6px 0 2px}.rk-meta{font-size:12.5px;color:var(--muted);text-align:right;line-height:1.6}.rk-filters{font-size:12.5px;color:var(--muted);margin-bottom:12px}.rk-foot{font-size:11.5px;color:var(--muted);margin-top:10px}.rk-table table{font-size:12px}.rk-table th,.rk-table td{padding:5px 7px}tr{break-inside:avoid}.rk-wide{break-after:page}thead{display:table-header-group}.card{margin-bottom:12px}@media print{.rk-card,.card{box-shadow:none}}` }} />
    <ReportKitStyle />
    <header className="rk-hd"><div><img src="/ragyu-logo.png" alt="Ragyu Kasap+" width={170} height={33} /><h1>{def.title}</h1><div className="sub">Rakip fiyat ve pazar analizi · TL/kg bazında karşılaştırma</div>{def.subtitle && def.subtitle(state.data) && <div className="sub"><b>{def.subtitle(state.data)}</b></div>}</div>
      <div className="rk-meta"><div>Rapor tarihi: <b>{dt(new Date())}</b></div><div>Veri geçerlilik anı: {dt(meta.asOf)}</div><div>Hazırlayan: {state.me.displayName}</div></div></header>
    <div className="rk-filters"><b>Filtreler:</b> {filters.join(' · ')}</div>
    <def.View rows={rows} data={state.data} />
    {def.Table && <def.Table rows={rows} data={state.data} />}
    <div className="rk-foot"><b>Hesap kuralı:</b> {meta.formula}</div>
  </div>;
}
