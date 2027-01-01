'use client';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { api, ApiError } from '@/lib/api';
import { t } from '@/lib/i18n';

export interface Me { id: string; username: string; displayName: string; role: 'admin' | 'editor' | 'approver' | 'viewer'; roleLabel: string; permissions: string[]; mustChangePassword: boolean }
const MeCtx = createContext<Me | null>(null);
export const useMe = () => useContext(MeCtx)!;
export const can = (me: Me, p: string) => me.permissions.includes(p);

export function useLoad<T>(fn: () => Promise<T>, deps: any[]) {
  const [data, setData] = useState<T | null>(null); const [error, setError] = useState<string | null>(null); const [loading, setLoading] = useState(true);
  const router = useRouter();
  const seq = useRef(0);
  const reload = useCallback(() => {
    const mine = ++seq.current; // eski isteğin geç gelen yanıtı yeni sonucu ezmesin
    setLoading(true);
    fn().then((d) => { if (mine === seq.current) { setData(d); setError(null); } }).catch((e) => { if (mine !== seq.current) return; if (e instanceof ApiError && e.status === 401) router.push('/login'); else setError(e.message); }).finally(() => { if (mine === seq.current) setLoading(false); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(reload, [reload]);
  return { data, error, loading, reload, setData };
}

export function Shell({ children, title, sub, actions }: { children: React.ReactNode; title: string; sub?: string; actions?: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null); const [openAlerts, setOpenAlerts] = useState(0); const router = useRouter(); const path = usePathname();
  useEffect(() => {
    api<Me>('/auth/me').then((m) => { if (m.mustChangePassword && path !== '/hesabim') router.replace('/hesabim'); setMe(m); }).catch(() => router.replace('/login'));
  }, [path, router]);
  useEffect(() => { api<{ open: number }>('/price-alerts/summary').then((r) => setOpenAlerts(r.open)).catch(() => 0); }, [path]);
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => { setMenuOpen(false); }, [path]);
  // Telefonda tablolar kart görünümüne dönüşür: her hücreye sütun başlığı etiket olarak yazılır (yalnız CSS kullanır, masaüstünü etkilemez)
  useEffect(() => {
    const label = () => document.querySelectorAll<HTMLTableElement>('.main table').forEach((tb) => {
      const heads = Array.from(tb.querySelectorAll('thead th')).map((h) => (h.textContent || '').trim());
      if (!heads.length) return;
      tb.querySelectorAll<HTMLTableRowElement>('tbody tr').forEach((tr) => Array.from(tr.children).forEach((c, i) => { if (!c.hasAttribute('data-label') && heads[i]) c.setAttribute('data-label', heads[i]); }));
    });
    label(); const mo = new MutationObserver(label); mo.observe(document.body, { childList: true, subtree: true }); return () => mo.disconnect();
  }, []);
  const [newProducts, setNewProducts] = useState(0);
  useEffect(() => { api<{ newProducts: number }>('/marketing/summary').then((r) => setNewProducts(r.newProducts)).catch(() => 0); }, [path]);
  const [pendingApprovals, setPendingApprovals] = useState(0);
  useEffect(() => { api<{ pending: number }>('/approvals/summary').then((r) => setPendingApprovals(r.pending)).catch(() => 0); }, [path]);
  if (!me) return <div className="login muted">{t('common.loading')}</div>;
  // Sol menü: ilgili sayfalar tek başlıkta toplanır, sayfaların üstünde sekme olarak görünür. Sayfa adresleri değişmez (eski bağlantılar çalışır).
  type Tab = [string, string, boolean];   // adres, ad anahtarı, bu kullanıcı görebilir mi
  type Item = { key: string; tabs: Tab[] };
  const isViewer = me.role === 'viewer';
  const raw: Item[] = [
    { key: 'nav.dashboard', tabs: [['/', 'nav.dashboard', true]] },
    { key: 'nav.worklist', tabs: [['/gunluk', 'nav.worklist', true]] },
    { key: 'nav.grpProducts', tabs: [['/urunler', 'nav.products', true], ['/eslesmeler', 'nav.matches', true]] },
    { key: 'nav.grpAnalysis', tabs: [['/raporlar', 'nav.reports', true], ['/rakip-performansi', 'nav.performance', true], ['/en-cok-indirim', 'nav.topDiscounts', true], ['/mevsim-analizi', 'nav.season', true]] },
    { key: 'nav.grpMarketing', tabs: [['/kampanyalar', 'nav.campaigns', can(me, 'marketing:read')], ['/indirim-takvimi', 'nav.discounts', can(me, 'marketing:read')], ['/rakip-durum', 'nav.status', can(me, 'marketing:read')]] },
    { key: 'nav.grpPrice', tabs: [['/alarmlar', 'nav.alerts', true], ['/fiyat-onerisi', 'nav.pricing', !isViewer]] },
    { key: 'nav.grpData', tabs: [['/kaynaklar', 'nav.sources', true], ['/ice-aktar', 'nav.import', can(me, 'catalog:write')]] },
    { key: 'nav.approvals', tabs: [['/onaylar', 'nav.approvals', !isViewer]] },
    { key: 'nav.mobile', tabs: [['/mobil', 'nav.mobile', true]] },
    { key: 'nav.help', tabs: [['/yardim', 'nav.help', true]] },
  ];
  const all = raw.map((g) => ({ ...g, tabs: g.tabs.filter((x) => x[2]) })).filter((g) => g.tabs.length > 0);
  const admin: [string, string][] = [];
  if (can(me, 'user:manage')) admin.push(['/kullanicilar', 'nav.users']);
  if (can(me, 'audit:read')) admin.push(['/denetim', 'nav.audit']);
  const on = (h: string) => (h === '/' ? path === '/' : path.startsWith(h));
  const current = all.find((g) => g.tabs.some(([h]) => on(h)));
  const badge = (h: string) => (h === '/onaylar' && pendingApprovals > 0 ? <span className="badge b-warn" style={{ marginLeft: 6 }}>{pendingApprovals}</span> : h === '/rakip-durum' && newProducts > 0 ? <span className="badge b-warn" style={{ marginLeft: 6 }}>{newProducts}</span> : h === '/alarmlar' && openAlerts > 0 ? <span className="badge b-bad" style={{ marginLeft: 6 }}>{openAlerts}</span> : null);
  return (
    <MeCtx.Provider value={me}>
      <div className="shell">
        <header className="mtop"><span className="logo-plate"><img src="/ragyu-logo.png" alt="Ragyu Kasap+" width={120} height={23} /></span><button className="mburger" aria-label="Menü" aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}>{menuOpen ? '✕' : '☰'}</button></header>
        {menuOpen && <div className="mscrim" onClick={() => setMenuOpen(false)} />}
        <aside className={'side' + (menuOpen ? ' open' : '')}>
          <div className="nav-logo"><span className="logo-plate"><img src="/ragyu-logo.png" alt="Ragyu Kasap+" width={150} height={29} /></span><small>{t('app.short')}</small></div>
          <nav className="nav">
            {!me.mustChangePassword && all.map((g) => <Link key={g.key} href={g.tabs[0][0]} className={g === current ? 'on' : ''}>{t(g.key)}{g.tabs.map(([h]) => <React.Fragment key={h}>{badge(h)}</React.Fragment>)}</Link>)}
            {!me.mustChangePassword && admin.length > 0 && <div className="sec">{t('nav.admin')}</div>}
            {!me.mustChangePassword && admin.map(([h, k]) => <Link key={h} href={h} className={on(h) ? 'on' : ''}>{t(k)}</Link>)}
            <Link href="/hesabim" className={on('/hesabim') ? 'on' : ''}>{t('nav.account')}</Link>
          </nav>
          <div className="user"><b>{me.displayName}</b><br />{t('role.' + me.role)}<br />
            <button className="btn sm" style={{ marginTop: 8 }} onClick={async () => { await api('/auth/logout', { method: 'POST' }).catch(() => 0); router.push('/login'); }}>{t('nav.logout')}</button></div>
        </aside>
        <main className="main">
          <div className="head"><div><h1>{title}</h1>{sub && <div className="sub">{sub}</div>}</div><div className="row">{actions}</div></div>
          {!me.mustChangePassword && current && current.tabs.length > 1 && <nav className="tabs tablinks" aria-label={t(current.key)}>{current.tabs.map(([h, k]) => <Link key={h} href={h} className={on(h) ? 'on' : ''} aria-current={on(h) ? 'page' : undefined}>{t(k)}{badge(h)}</Link>)}</nav>}
          {children}
        </main>
      </div>
    </MeCtx.Provider>
  );
}

export const Err = ({ msg }: { msg: string | null }) => (msg ? <div className="err" role="alert">{msg}</div> : null);
export const Loading = ({ on }: { on: boolean }) => (on ? <div className="muted">{t('common.loading')}</div> : null);

const POS: Record<string, string> = { cheapest: 'b-good', same: 'b-info', below_avg: 'b-good', avg: 'b-warn', above_avg: 'b-warn', most_expensive: 'b-bad', none: 'b-mute' };
export const PosBadge = ({ k }: { k: string }) => <span className={`badge ${POS[k] ?? 'b-mute'}`}>{t('pos.' + k)}</span>;
const LINK: Record<string, string> = { suggested: 'b-info', review: 'b-warn', approved: 'b-good', rejected: 'b-mute', invalidated: 'b-bad' };
export const LinkBadge = ({ s }: { s: string }) => <span className={`badge ${LINK[s] ?? 'b-mute'}`}>{t('link.' + s)}</span>;
export const RunBadge = ({ s }: { s: string | null }) => s ? <span className={`badge ${s === 'ok' ? 'b-good' : s === 'error' ? 'b-bad' : 'b-warn'}`}>{t('run.' + s)}</span> : <span className="badge b-mute">—</span>;
export const FreshBadge = ({ s }: { s: string }) => <span className={`badge ${s === 'fresh' ? 'b-good' : s === 'stale' ? 'b-bad' : 'b-mute'}`}>{t('fresh.' + s)}</span>;

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => { const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, [onClose]);
  return <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}><div className="modal" role="dialog" aria-modal="true" aria-label={title}><h2>{title}</h2>{children}</div></div>;
}
export function Tabs({ tabs, value, onChange }: { tabs: [string, string][]; value: string; onChange: (v: string) => void }) {
  return <div className="tabs" role="tablist">{tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{l}</button>)}</div>;
}
export const Field = ({ label, children }: { label: string; children: React.ReactNode }) => <div className="field"><label>{label}</label>{children}</div>;

/** Basit SVG çizgi grafik: seriler {name, color, points:[{x:Date ms, y:number}]}. */
export function LineChart({ series, height = 180 }: { series: { name: string; color: string; points: { x: number; y: number }[] }[]; height?: number }) {
  const all = series.flatMap((s) => s.points); if (!all.length) return <div className="muted">Veri yok</div>;
  const xs = all.map((p) => p.x), ys = all.map((p) => p.y); const x0 = Math.min(...xs), x1 = Math.max(...xs) || 1, y0 = Math.min(...ys) * 0.97, y1 = Math.max(...ys) * 1.03 || 1;
  const W = 640, P = 36; const sx = (x: number) => P + ((x - x0) / (x1 - x0 || 1)) * (W - P - 8); const sy = (y: number) => height - 22 - ((y - y0) / (y1 - y0 || 1)) * (height - 34);
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${height}`} width="100%" role="img" aria-label="Fiyat geçmişi grafiği">
        {[0, 0.5, 1].map((f) => { const y = y0 + (y1 - y0) * f; return <g key={f}><line x1={P} x2={W - 8} y1={sy(y)} y2={sy(y)} stroke="var(--line)" /><text x={2} y={sy(y) + 4} fontSize="10" fill="var(--muted)">{Math.round(y)}</text></g>; })}
        <text x={P} y={height - 4} fontSize="10" fill="var(--muted)">{new Date(x0).toLocaleDateString('tr-TR')}</text><text x={W - 8} y={height - 4} fontSize="10" textAnchor="end" fill="var(--muted)">{new Date(x1).toLocaleDateString('tr-TR')}</text>
        {series.map((s) => <g key={s.name}><polyline fill="none" stroke={s.color} strokeWidth="2" points={[...s.points].sort((a, b) => a.x - b.x).map((p) => `${sx(p.x)},${sy(p.y)}`).join(' ')} />{s.points.map((p, i) => <circle key={i} cx={sx(p.x)} cy={sy(p.y)} r="2.5" fill={s.color} />)}</g>)}
      </svg>
      <div className="chips">{series.map((s) => <span key={s.name} className="sub"><i style={{ display: 'inline-block', width: 10, height: 10, background: s.color, borderRadius: 2, marginRight: 4 }} />{s.name}</span>)}</div>
    </div>
  );
}
export const COLORS = ['#141ed2', '#0b6e8a', '#1a7f4b', '#9a6700', '#6b3fa0', '#0e7490', '#b45309', '#475569'];


/** Ürün görseli: yalnızca http/https adresleri gösterilir; adres yoksa/bozuksa nötr yer tutucu çıkar.
 *  no-referrer: bazı siteler başka alan adından gelen (Referer'lı) görsel isteklerini engeller. */
export function ProductImage({ src, size = 40, alt = '' }: { src?: string | null; size?: number; alt?: string }) {
  const ok = typeof src === 'string' && /^https?:\/\//i.test(src.trim());
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [src]);
  const box: React.CSSProperties = { width: size, height: size, borderRadius: 6, border: '1px solid var(--line)', background: '#f3f4f6', flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', color: '#9ca3af', fontSize: Math.max(12, Math.round(size / 2.4)) };
  if (!ok || failed) return <span style={box} className="pimg-ph" role="img" aria-label={alt ? `${alt} (görsel yok)` : 'Görsel yok'} title={src && failed ? 'Görsel yüklenemedi' : undefined}>▣</span>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src!.trim()} alt={alt} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} style={{ ...box, objectFit: 'cover' }} />;
}
