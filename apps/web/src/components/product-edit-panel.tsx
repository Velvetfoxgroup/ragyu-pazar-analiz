'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { Err, Field, ProductImage, useLoad } from '@/components/ui';

const UNITS = ['g', 'kg', 'ml', 'l', 'adet'];
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const dec = (v: unknown) => (v === null || v === undefined ? '' : String(Number(v)).replace('.', ','));

/** Ürünler listesinde satır sonundaki kalem simgesiyle sağdan açılan "Ürün düzenle" paneli. */
export function ProductEditPanel({ productId, variantId, onClose, onSaved }: { productId: string; variantId?: string; onClose: () => void; onSaved: () => void }) {
  const { data, error, loading } = useLoad(() => api<any>(`/products/${productId}/edit`), [productId]);
  const [f, setF] = useState<any>(null); const [vs, setVs] = useState<any[]>([]); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [warn, setWarn] = useState<string[]>([]);
  useEffect(() => {
    if (!data) return; const p = data.product;
    setF({ name: p.name, category: str(p.category), subcategory: str(p.subcategory), brand: str(p.brand), imageUrl: str(p.image_url), active: p.active, siteNames: (p.site_names ?? []).join('\n') });
    setVs(data.variants.map((v: any) => ({ id: v.id, sku: v.sku, packQty: dec(v.pack_qty), packUnit: v.pack_unit, price: dec(v.price), barcode: str(v.barcode), active: v.active, pack: v.pack })));
  }, [data]);
  useEffect(() => { const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, [onClose]);
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const setV = (i: number, k: string, val: any) => setVs(vs.map((v, j) => (j === i ? { ...v, [k]: val } : v)));
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (!f.name.trim()) return setErr('Ürün adı boş olamaz.');
    for (const v of vs) {
      if (!v.sku.trim()) return setErr('SKU boş olamaz.');
      const q = Number(v.packQty.replace(',', '.')); if (!v.packQty.trim() || !(q > 0)) return setErr(`${v.sku}: paket miktarı sıfırdan büyük bir sayı olmalı.`);
      if (v.price.trim() && !(Number(v.price.replace(',', '.')) >= 0)) return setErr(`${v.sku}: fiyat geçerli bir sayı olmalı.`);
    }
    setBusy(true);
    try {
      const r = await api<any>(`/products/${productId}`, { method: 'PATCH', body: {
        name: f.name, category: f.category, subcategory: f.subcategory, brand: f.brand, imageUrl: f.imageUrl, active: f.active, siteNames: f.siteNames.split('\n').map((x: string) => x.trim()).filter(Boolean),
        variants: vs.map((v) => ({ id: v.id, sku: v.sku, packQty: v.packQty, packUnit: v.packUnit, price: v.price.trim() === '' ? null : v.price, barcode: v.barcode, active: v.active })) } });
      if (r.warnings?.length) { setWarn(r.warnings); onSaved(); } else { onSaved(); onClose(); }
    } catch (x: any) { setErr(x.message); } finally { setBusy(false); }
  };
  const w = { width: '100%' };
  return <div className="drawer-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
    <aside className="drawer" role="dialog" aria-modal="true" aria-label="Ürün düzenle">
      <div className="drawer-h"><span className="drawer-ic">✎</span><h2>Ürün düzenle</h2><button type="button" className="btn sm" onClick={onClose} aria-label="Kapat">✕</button></div>
      <Err msg={error} />{loading && !data && <div className="muted">Yükleniyor…</div>}
      {f && <form onSubmit={save}>
        <div className="drawer-sec">Genel</div>
        <Field label="Ürün adı"><input style={w} value={f.name} onChange={set('name')} required autoFocus /></Field>
        <div className="grid g2"><Field label="Kategori"><input style={w} value={f.category} onChange={set('category')} /></Field><Field label="Alt kategori"><input style={w} value={f.subcategory} onChange={set('subcategory')} /></Field></div>
        <div className="grid g2"><Field label="Marka"><input style={w} value={f.brand} onChange={set('brand')} /></Field><Field label="Ürün kodu"><input style={w} value={data.product.code} disabled /></Field></div>
        <Field label="Görsel adresi (URL)"><input style={w} value={f.imageUrl} onChange={set('imageUrl')} placeholder="https://…" inputMode="url" />
          <div className="row" style={{ marginTop: 8, flexWrap: 'nowrap', gap: 10 }}><ProductImage src={f.imageUrl} size={80} alt={f.name} /><span className="sub">{f.imageUrl.trim() ? 'Önizleme: görsel burada görünmüyorsa adres yanlış ya da görsele dışarıdan erişilemiyor olabilir. Ürünler listesinde ve ürün sayfasında gösterilir.' : 'Görsel adresi girilirse ürün listesinde ve ürün sayfasında gösterilir.'}</span></div></Field>
        <Field label="Rakip sitelerdeki adları (her satıra bir ad)"><textarea style={w} rows={3} value={f.siteNames} onChange={set('siteNames')} placeholder={'Antrikot Dry Aged Prime Plus, BMS 3-4, Grade Quality A3 (450-500 Gr)'} />
          <span className="sub">Bu ürünün rakip sitelerde göründüğü adlar. Otomatik eşleştirme ve uyuşmazlık kontrolü, ürün adının yanında bu adları da dikkate alır; birden fazla ad girebilirsiniz.</span>
          <span className="sub">Onaylı eşleşmelerde rakip sayfasında okunan ürün adı bu listeye otomatik eklenir. Otomatik eklenen bir adı satırdan silerseniz bir daha eklenmez.</span>
          {(data.product.auto_site_names ?? []).filter((n: string) => f.siteNames.split('\n').some((x: string) => x.trim().toLocaleLowerCase('tr-TR') === n.toLocaleLowerCase('tr-TR'))).length > 0 &&
            <div className="sub" style={{ marginTop: 4 }}>Otomatik eklenenler: {(data.product.auto_site_names as string[]).filter((n) => f.siteNames.split('\n').some((x: string) => x.trim().toLocaleLowerCase('tr-TR') === n.toLocaleLowerCase('tr-TR'))).map((n) => <span key={n} className="badge" style={{ marginRight: 4 }}>⚙ {n}</span>)}</div>}</Field>
        <div className="drawer-sec">Paketler ve fiyat (gramaj)</div>
        <p className="sub">Gramaj değişince Ragyu TL/kg hesabı ve rakip eşleşme uyarıları otomatik güncellenir. Fiyat paket satış fiyatıdır (TRY).</p>
        {vs.map((v, i) => <div key={v.id} className={`vbox ${v.id === variantId ? 'sel' : ''}`}>
          <div className="grid g2"><Field label="SKU"><input style={w} value={v.sku} onChange={(e) => setV(i, 'sku', e.target.value)} required /></Field><Field label="Barkod"><input style={w} value={v.barcode} onChange={(e) => setV(i, 'barcode', e.target.value)} /></Field></div>
          {v.pack?.suggestion && <div className="note" style={{ margin: '0 0 8px' }}>Ürün adından öneri: <b>{Number(v.pack.suggestion.qty)} {v.pack.suggestion.unit}</b> (kayıtlı: {v.packQty} {v.packUnit}). <button type="button" className="btn sm" onClick={() => setVs(vs.map((x, j) => (j === i ? { ...x, packQty: String(Number(v.pack.suggestion.qty)).replace('.', ','), packUnit: v.pack.suggestion.unit } : x)))}>Öneriyi forma yaz</button><div className="sub">Öneri yalnızca forma yazılır; Kaydet'e basmadan değişmez.</div></div>}
          {v.pack?.issue === 'default_1kg' && <div className="sub" style={{ marginBottom: 6, color: 'var(--warn, #9a6700)' }}>⚠ Ürün adında gramaj yok ve kayıt 1 kg: varsayılan değer olabilir, gerçek gramajı doğrulayın.</div>}
          <div className="grid g3"><Field label="Paket miktarı"><input style={w} value={v.packQty} onChange={(e) => setV(i, 'packQty', e.target.value)} inputMode="decimal" required /></Field>
            <Field label="Birim"><select style={w} value={v.packUnit} onChange={(e) => setV(i, 'packUnit', e.target.value)}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select></Field>
            <Field label="Satış fiyatı (TRY)"><input style={w} value={v.price} onChange={(e) => setV(i, 'price', e.target.value)} inputMode="decimal" /></Field></div>
          <label className="chk"><input type="checkbox" checked={v.active} onChange={(e) => setV(i, 'active', e.target.checked)} /> Bu paket aktif</label>
        </div>)}
        <div className="drawer-sec">Ayarlar</div>
        <button type="button" className={`btn ${f.active ? 'pri' : ''}`} style={w} aria-pressed={f.active} onClick={() => setF({ ...f, active: !f.active })}>{f.active ? '✓ Aktif' : 'Pasif (karşılaştırmaya girmez)'}</button>
        <Err msg={err} />
        {warn.length > 0 && <div className="warnbox">Kaydedildi. {warn.map((m, i) => <div key={i}>• {m}</div>)}<button type="button" className="btn sm" onClick={onClose}>Kapat</button></div>}
        <div className="row" style={{ marginTop: 14 }}><button className="btn pri" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button><button type="button" className="btn" onClick={onClose}>Vazgeç</button></div>
      </form>}
    </aside></div>;
}
