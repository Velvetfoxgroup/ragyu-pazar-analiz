'use client';
import { useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { Shell, useLoad, Err, Loading, Modal, Field, useMe, can } from '@/components/ui';
import { n, tl, pct } from '@/lib/format';

const REASON: Record<string, string> = { margin_floor: 'En düşük marj nedeniyle yükseltildi', cost_floor: 'Maliyetin altına inmemesi için yükseltildi', min_price: 'Alt limit nedeniyle yükseltildi', max_price: 'Üst limit nedeniyle düşürüldü', limits_conflict: 'Alt ve üst limit çakışıyor; ayarları kontrol edin' };
const NO: Record<string, string> = { no_own: 'Ragyu fiyatı yok', no_pack: 'Gramaj bilinmiyor', no_competitor: 'Güvenilir rakip fiyatı yok' };
const ACT: Record<string, [string, string]> = { raise: ['Artır', 'b-warn'], lower: ['İndir', 'b-info'], keep: ['Aynı kalsın', 'b-good'] };
const CONF: Record<string, string> = { high: 'Güvenilir (3+ rakip)', medium: 'Orta (2 rakip)', low: 'Zayıf (1 rakip)' };
const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(',', '.')));
const str = (v: any) => (v === null || v === undefined ? '' : String(Number(v)));

function EditModal({ row, onClose, onSaved }: { row: any; onClose: () => void; onSaved: () => void }) {
  const s = row.settings; const [cost, setCost] = useState(str(s.cost)); const [mm, setMm] = useState(str(s.minMarginPct)); const [lo, setLo] = useState(str(s.minPrice)); const [hi, setHi] = useState(str(s.maxPrice)); const [off, setOff] = useState(str(s.offsetPct) || '0'); const [err, setErr] = useState<string | null>(null);
  const save = async () => { setErr(null); try { await api(`/variants/${row.variantId}/pricing`, { method: 'PUT', body: { cost: num(cost), minMarginPct: num(mm), minPrice: num(lo), maxPrice: num(hi), offsetPct: num(off) ?? 0 } }); onSaved(); onClose(); } catch (e: any) { setErr(e.message); } };
  return <Modal title={`${row.name} · ${n(row.packQty)} ${row.packUnit}`} onClose={onClose}>
    <Err msg={err} />
    <div className="grid g2">
      <Field label="Paket maliyeti (TL)"><input value={cost} onChange={(e) => setCost(e.target.value)} inputMode="decimal" /></Field>
      <Field label="İstenen en düşük marj (%)"><input value={mm} onChange={(e) => setMm(e.target.value)} inputMode="decimal" placeholder="boş: maliyetin altına inme" /></Field>
      <Field label="Alt fiyat limiti (TL)"><input value={lo} onChange={(e) => setLo(e.target.value)} inputMode="decimal" /></Field>
      <Field label="Üst fiyat limiti (TL)"><input value={hi} onChange={(e) => setHi(e.target.value)} inputMode="decimal" /></Field>
      <Field label="Hedef: rakip ortalamasına göre fark (%)"><input value={off} onChange={(e) => setOff(e.target.value)} inputMode="decimal" /></Field>
    </div>
    <p className="sub">Hedef farkı: 0 = rakip ortalaması; −2 = ortalamanın %2 altı; +3 = %3 üstü. Marj = (fiyat − maliyet) / fiyat. Boş bıraktığınız alan uygulanmaz.</p>
    <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={onClose}>Vazgeç</button><button className="btn pri" onClick={save}>Kaydet</button></div>
  </Modal>;
}

function BulkModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState(''); const [res, setRes] = useState<any>(null); const [err, setErr] = useState<string | null>(null);
  const go = async () => {
    setErr(null); setRes(null);
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => { const m = l.split(/[;\t=]/); return m.length >= 2 ? { sku: m[0].trim(), cost: m.slice(1).join('').trim() } : { sku: l.split(/\s+/)[0], cost: l.split(/\s+/).slice(1).join('') }; });
    try { const r = await api('/pricing/bulk-costs', { method: 'POST', body: { lines } }); setRes(r); onSaved(); } catch (e: any) { setErr(e.message); }
  };
  return <Modal title="Toplu maliyet gir" onClose={onClose}>
    <p className="sub">Her satıra bir paket yazın: <b>SKU;paket maliyeti</b> (ör. <code>RGY-1-400;185,50</code>). Excel’den iki sütunu kopyalayıp yapıştırabilirsiniz. Mevcut limitler değişmez.</p>
    <Err msg={err} /><textarea rows={10} style={{ width: '100%' }} value={text} onChange={(e) => setText(e.target.value)} />
    {res && <div className="card"><b>{res.saved} paketin maliyeti kaydedildi.</b>{res.unknown.length > 0 && <div className="sub">Tanınmayan SKU ({res.unknown.length}): {res.unknown.slice(0, 10).map((x: any) => x.sku).join(', ')}</div>}{res.bad.length > 0 && <div className="sub">Okunamayan satır: {res.bad.slice(0, 10).map((x: any) => `${x.line}. satır`).join(', ')}</div>}</div>}
    <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={onClose}>Kapat</button><button className="btn pri" onClick={go} disabled={!text.trim()}>Kaydet</button></div>
  </Modal>;
}

function Inner() {
  const me = useMe(); const [cat, setCat] = useState(''); const [q, setQ] = useState(''); const [act, setAct] = useState('');
  const cats = useLoad(() => api<string[]>('/categories'), []); const { data, error, loading, reload } = useLoad(() => api<any>('/pricing/suggestions', { query: { category: cat, q } }), [cat, q]);
  const [edit, setEdit] = useState<any>(null); const [bulk, setBulk] = useState(false); const w = can(me, 'catalog:write');
  if (!data) return <><Err msg={error} /><Loading on={loading} /></>;
  const S = data.summary; const rows = data.rows.filter((r: any) => !act || r.suggestion.action === act);
  return <>
    <div className="card sub">Bu ne anlama geliyor? Her ürün için rakiplerin ortalama fiyatına göre bir <b>önerilen fiyat</b> hesaplanır. Maliyet girdiyseniz öneri maliyetin altına inmez ve istediğiniz en düşük marjı korur. Bu yalnızca bir öneridir, fiyatlar otomatik değişmez. Satıra tıklayarak maliyet ve limitleri girebilirsiniz.</div>
    <div className="grid g4" style={{ marginBottom: 12 }}>
      <div className="stat"><b>{S.raise}</b><span>Artırılabilir</span></div><div className="stat"><b>{S.lower}</b><span>İndirilebilir</span></div><div className="stat"><b>{S.keep}</b><span>Aynı kalsın</span></div><div className="stat"><b>{S.noCost}</b><span>Maliyeti girilmemiş paket</span></div>
    </div>
    <div className="row" style={{ marginBottom: 10, alignItems: 'center', flexWrap: 'wrap' }}>
      <input placeholder="Ürün ara" value={q} onChange={(e) => setQ(e.target.value)} />
      <select value={cat} onChange={(e) => setCat(e.target.value)}><option value="">Tüm kategoriler</option>{(cats.data ?? []).map((c) => <option key={c}>{c}</option>)}</select>
      <select value={act} onChange={(e) => setAct(e.target.value)}><option value="">Tüm öneriler</option><option value="raise">Artırılabilir</option><option value="lower">İndirilebilir</option><option value="keep">Aynı kalsın</option></select>
      {w && <button className="btn" onClick={() => setBulk(true)}>Toplu maliyet gir</button>}<Loading on={loading} />
    </div>
    <div className="card tw"><table><thead><tr><th>Ürün</th><th className="r">Bizim fiyat</th><th className="r">Rakip ort. (TL/{'kg'})</th><th className="r">Önerilen fiyat</th><th className="r">Değişim</th><th className="r">Marj (şimdi → öneri)</th><th className="r">En düşük fiyat</th><th>Not</th></tr></thead><tbody>
      {rows.length === 0 && <tr><td colSpan={8} className="muted">Gösterilecek ürün yok.</td></tr>}
      {rows.map((r: any) => { const s = r.suggestion; return <tr key={r.variantId} style={{ cursor: w ? 'pointer' : undefined }} onClick={() => w && setEdit(r)}>
        <td>{r.name}<div className="sub">{r.sku} · {n(r.packQty)} {r.packUnit} · <Link href={`/urunler?q=${encodeURIComponent(r.code)}`} onClick={(e) => e.stopPropagation()}>ürüne git</Link></div></td>
        <td className="r">{tl(r.ownPrice)}</td><td className="r">{n(r.avgUnit)}<div className="sub">{r.competitorCount} rakip</div></td>
        <td className="r">{s.status === 'ok' ? <b>{tl(s.suggestedPrice)}</b> : <span className="sub">{NO[s.status]}</span>}</td>
        <td className="r">{s.status === 'ok' ? <><span className={`badge ${ACT[s.action][1]}`}>{ACT[s.action][0]}</span><div className="sub">{pct(s.changePct)}</div></> : '—'}</td>
        <td className="r">{r.settings.cost === null ? <span className="sub">maliyet yok</span> : <>{s.currentMarginPct !== null ? `%${n(s.currentMarginPct)}` : '—'}{s.suggestedMarginPct !== null && <> → <b>%{n(s.suggestedMarginPct)}</b></>}</>}</td>
        <td className="r">{s.lowestPrice ? tl(s.lowestPrice) : '—'}</td>
        <td className="sub">{s.limitReason ? REASON[s.limitReason] : s.status === 'ok' && s.confidence !== 'high' ? CONF[s.confidence] : ''}</td></tr>; })}
    </tbody></table></div>
    {edit && <EditModal row={edit} onClose={() => setEdit(null)} onSaved={reload} />}{bulk && <BulkModal onClose={() => setBulk(false)} onSaved={reload} />}
  </>;
}
export default function Page() { return <Shell title="Fiyat önerisi ve marj" sub="Rakip ortalamasına göre önerilen fiyat, maliyet ve marj"><Inner /></Shell>; }
