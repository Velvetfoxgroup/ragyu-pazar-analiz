'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { useLoad, Err, Loading, PosBadge, type Me } from '@/components/ui';
import { ago, n, pct, pack } from '@/lib/format';

/** Mobil özet: tek sütun, büyük yazı, grafiksiz. Menüsüz; telefondan VPN ile açılır. Her rol görür; maliyet bilgisi yoktur. */
const big: React.CSSProperties = { fontSize: 17 };
const Block = ({ title, count, children, tone }: { title: string; count?: number; children: React.ReactNode; tone?: string }) => (
  <section className="card" style={{ padding: 16, marginBottom: 14 }}>
    <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
      <h2 style={{ margin: 0, fontSize: 19 }}>{title}</h2>
      {count !== undefined && <span className={`badge ${count ? (tone ?? 'b-warn') : 'b-mute'}`} style={{ fontSize: 15, padding: '3px 12px' }}>{count}</span>}
    </div>{children}
  </section>
);
const Line = ({ main, sub, right, color }: { main: string; sub?: string; right?: string; color?: string }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '10px 0', borderTop: '1px solid var(--line)', ...big }}>
    <div style={{ minWidth: 0 }}><div style={{ fontWeight: 600 }}>{main}</div>{sub && <div className="sub" style={{ fontSize: 14 }}>{sub}</div>}</div>
    {right && <div style={{ fontWeight: 700, color, whiteSpace: 'nowrap' }}>{right}</div>}
  </div>
);

function Summary() {
  const { data: d, error, loading } = useLoad(() => api('/mobile/summary'), []);
  if (!d) return <><Err msg={error} /><Loading on={loading} /></>;
  return <>
    <Block title="Fiyatı en çok değişenler" count={d.changes.total}>
      {d.changes.items.length === 0 ? <div className="muted" style={big}>Son 24 saatte fiyat değişimi yok.</div> :
        d.changes.items.map((c: any, i: number) => <Line key={i} main={c.title} sub={`${c.source} · ${n(c.oldUnitPrice)} → ${n(c.newUnitPrice)} TL/${c.per}`} right={pct(c.changePct)} color={c.direction === 'up' ? 'var(--bad)' : 'var(--good)'} />)}
      {d.changes.total > d.changes.items.length && <div className="sub" style={{ marginTop: 6 }}>En büyük {d.changes.items.length} değişim gösteriliyor.</div>}
    </Block>
    <Block title="Yeni stoksuz kalanlar" count={d.stockouts.total} tone="b-bad">
      {d.stockouts.items.length === 0 ? <div className="muted" style={big}>Yeni stoksuz kalan ürün yok.</div> :
        d.stockouts.items.map((s: any, i: number) => <Line key={i} main={s.title} sub={`${s.source} · ${ago(s.at)}`} />)}
    </Block>
    <Block title="Alarmlar" count={d.alerts.unread} tone="b-bad">
      {d.alerts.items.length === 0 ? <div className="muted" style={big}>Son 24 saatte alarm yok.</div> :
        d.alerts.items.map((a: any) => <Line key={a.id} main={a.message} sub={`${a.source} · ${ago(a.at)}`} />)}
      <div style={{ marginTop: 8 }}><Link href="/alarmlar">Tüm alarmlar</Link></div>
    </Block>
  </>;
}

function Picker({ onDone }: { onDone: () => void }) {
  const sel = useLoad(() => api('/mobile/selection'), []);
  const [items, setItems] = useState<any[] | null>(null); const [q, setQ] = useState(''); const [found, setFound] = useState<any[]>([]); const [msg, setMsg] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { if (sel.data && items === null) setItems(sel.data.items); }, [sel.data, items]);
  useEffect(() => { if (q.trim().length < 2) { setFound([]); return; } const h = setTimeout(() => api('/mobile/search', { query: { q } }).then((r) => setFound(r.items)).catch(() => 0), 250); return () => clearTimeout(h); }, [q]);
  const max = sel.data?.max ?? 20; const has = (id: string) => (items ?? []).some((x) => x.variantId === id);
  const save = async (list: any[]) => { setBusy(true); setMsg(null); try { await api('/mobile/selection', { method: 'PUT', body: { variantIds: list.map((x) => x.variantId) } }); onDone(); } catch (e: any) { setMsg(e.message); setBusy(false); } };
  if (!items) return <><Err msg={sel.error} /><Loading on={sel.loading} /></>;
  return <section className="card" style={{ padding: 16, marginBottom: 14 }}>
    <h2 style={{ fontSize: 19 }}>Ürünlerimi seç</h2>
    <p className="sub" style={{ fontSize: 14 }}>En fazla {max} ürün. Seçiminiz yalnızca size aittir. Hiç seçmezseniz en çok rakip eşleşmesi olan ürünler gösterilir.</p>
    <Err msg={msg} />
    {items.length > 0 && <div className="chips" style={{ marginBottom: 10 }}>{items.map((x) => <button key={x.variantId} className="chip on" style={{ fontSize: 15, padding: '6px 12px' }} onClick={() => setItems(items.filter((i) => i.variantId !== x.variantId))}>{x.name} {pack(x.packQty, x.packUnit)} ✕</button>)}</div>}
    <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ürün adı veya kodu yazın" style={{ width: '100%', fontSize: 17, padding: 12 }} />
    {found.map((f) => <button key={f.variantId} disabled={has(f.variantId) || items.length >= max} onClick={() => setItems([...items, f])} className="btn" style={{ width: '100%', justifyContent: 'space-between', fontSize: 16, padding: 12, marginTop: 8 }}><span>{f.name} · {pack(f.packQty, f.packUnit)}</span><span>{has(f.variantId) ? '✓' : '+'}</span></button>)}
    <div className="row" style={{ marginTop: 14 }}>
      <button className="btn pri" disabled={busy} style={{ fontSize: 17, padding: '12px 20px' }} onClick={() => save(items)}>Kaydet</button>
      <button className="btn" disabled={busy} style={{ fontSize: 17, padding: '12px 20px' }} onClick={() => save([])}>Varsayılana dön</button>
      <button className="btn" disabled={busy} style={{ fontSize: 17, padding: '12px 20px' }} onClick={onDone}>Vazgeç</button>
    </div>
  </section>;
}

function Compare() {
  const [picking, setPicking] = useState(false);
  const { data: d, error, loading, reload } = useLoad(() => api('/mobile/compare'), []);
  if (picking) return <Picker onDone={() => { setPicking(false); reload(); }} />;
  return <>
    <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', margin: '18px 0 8px' }}>
      <h2 style={{ margin: 0, fontSize: 19 }}>{d?.custom ? 'Seçtiğim ürünler' : 'Öne çıkan ürünler'}</h2>
      <button className="btn" style={{ fontSize: 16, padding: '8px 14px' }} onClick={() => setPicking(true)}>Ürün seç</button>
    </div>
    <Err msg={error} />{!d && <Loading on={loading} />}
    {d && d.rows.length === 0 && <div className="card muted" style={big}>Gösterilecek ürün yok. “Ürün seç” ile ekleyebilirsiniz.</div>}
    {d?.rows.map((r: any) => <section key={r.variantId} className="card" style={{ padding: 16, marginBottom: 12 }}>
      <div style={{ ...big, fontWeight: 700 }}>{r.name} <span className="sub" style={{ fontSize: 14 }}>{pack(r.packQty, r.packUnit)}</span></div>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', margin: '8px 0' }}>
        <div style={{ fontSize: 22, fontWeight: 700 }}>{r.ownUnitPrice ? `${n(r.ownUnitPrice)} TL/${r.per}` : '—'}<div className="sub" style={{ fontSize: 13, fontWeight: 400 }}>Ragyu fiyatı</div></div>
        <PosBadge k={r.position.key} />
      </div>
      {r.offers.length === 0 ? <div className="muted">Karşılaştırılabilir rakip fiyatı yok.</div> : r.offers.map((o: any, i: number) => <Line key={i} main={o.source} right={`${n(o.unitPrice)} TL`} color={i === 0 ? 'var(--good)' : undefined} />)}
    </section>)}
  </>;
}

export default function Page() {
  const router = useRouter(); const [me, setMe] = useState<Me | null>(null);
  useEffect(() => { api<Me>('/auth/me').then((m) => (m.mustChangePassword ? router.replace('/hesabim') : setMe(m))).catch(() => router.replace('/login')); }, [router]);
  if (!me) return <div className="login muted">Yükleniyor…</div>;
  return <main style={{ maxWidth: 560, margin: '0 auto', padding: '14px 14px 40px' }}>
    <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
      <span className="logo-plate"><img src="/ragyu-logo.png" alt="Ragyu Kasap+" width={120} height={23} /></span>
      <Link href="/" style={{ fontSize: 15 }}>Tam sürüm →</Link>
    </div>
    <h1 style={{ fontSize: 26 }}>Bugünün özeti</h1>
    <div className="sub" style={{ marginBottom: 14, fontSize: 14 }}>Merhaba {me.displayName}. Son 24 saat.</div>
    <Summary /><Compare />
  </main>;
}
