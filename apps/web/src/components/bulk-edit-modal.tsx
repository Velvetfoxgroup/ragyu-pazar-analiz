'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { Err, Field, Modal } from '@/components/ui';

const UNITS = ['g', 'kg', 'ml', 'l', 'adet'];

/** Seçili ürünlere toplu düzenleme: önce etki önizlemesi, sonra onay. */
export function BulkEditModal({ variantIds, onClose, onDone }: { variantIds: string[]; onClose: () => void; onDone: () => void }) {
  const [on, setOn] = useState({ category: false, brand: false, active: false, pack: false });
  const [f, setF] = useState({ category: '', brand: '', active: true, packQty: '', packUnit: 'g' });
  const [prev, setPrev] = useState<any>(null); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [done, setDone] = useState<any>(null);
  const build = () => {
    const changes: any = {};
    if (on.category) changes.category = f.category; if (on.brand) changes.brand = f.brand; if (on.active) changes.active = f.active;
    if (on.pack) { changes.packQty = f.packQty; changes.packUnit = f.packUnit; }
    return changes;
  };
  const run = async (dryRun: boolean) => {
    setErr(null);
    if (!Object.values(on).some(Boolean)) return setErr('Değiştirmek istediğiniz en az bir alanı işaretleyin.');
    if (on.pack && !(Number(f.packQty.replace(',', '.')) > 0)) return setErr('Paket miktarı sıfırdan büyük bir sayı olmalı.');
    setBusy(true);
    try { const r = await api<any>('/products/bulk-edit', { method: 'POST', body: { variantIds, changes: build(), dryRun } }); if (dryRun) setPrev(r); else { setDone(r); onDone(); } }
    catch (x: any) { setErr(x.message); } finally { setBusy(false); }
  };
  const chg = (k: keyof typeof on) => (e: any) => { setOn({ ...on, [k]: e.target.checked }); setPrev(null); };
  const w = { width: '100%' };
  const ch = (fn: () => void) => { fn(); setPrev(null); };
  return <Modal title={`Toplu düzenle (${variantIds.length} kayıt)`} onClose={onClose}>
    {done ? <div><div className="ok">Uygulandı: {done.productsChanged} üründe, {done.variantsChanged} pakette değişiklik yapıldı. Her değişiklik denetim kaydına yazıldı.</div>
      {done.warnings?.length > 0 && <div className="warnbox">{done.warnings.slice(0, 5).map((m: string, i: number) => <div key={i}>• {m}</div>)}</div>}
      <button className="btn pri" onClick={onClose}>Kapat</button></div> : <>
      <p className="sub">Yalnızca işaretlediğiniz alanlar değişir. Ürün alanları seçili paketlerin ürünlerine, gramaj seçili paketlere uygulanır.</p>
      <div className="vbox"><label className="chk"><input type="checkbox" checked={on.category} onChange={chg('category')} /> Kategori</label>{on.category && <input style={w} value={f.category} onChange={(e) => ch(() => setF({ ...f, category: e.target.value }))} placeholder="Boş bırakırsanız kategori temizlenir" />}</div>
      <div className="vbox"><label className="chk"><input type="checkbox" checked={on.brand} onChange={chg('brand')} /> Marka</label>{on.brand && <input style={w} value={f.brand} onChange={(e) => ch(() => setF({ ...f, brand: e.target.value }))} placeholder="Boş bırakırsanız marka temizlenir" />}</div>
      <div className="vbox"><label className="chk"><input type="checkbox" checked={on.active} onChange={chg('active')} /> Durum</label>{on.active && <select style={w} value={f.active ? '1' : '0'} onChange={(e) => ch(() => setF({ ...f, active: e.target.value === '1' }))}><option value="1">Aktif</option><option value="0">Pasif</option></select>}</div>
      <div className="vbox"><label className="chk"><input type="checkbox" checked={on.pack} onChange={chg('pack')} /> Gramaj (paket miktarı + birim)</label>
        {on.pack && <div className="grid g2"><Field label="Paket miktarı"><input style={w} value={f.packQty} onChange={(e) => ch(() => setF({ ...f, packQty: e.target.value }))} inputMode="decimal" /></Field><Field label="Birim"><select style={w} value={f.packUnit} onChange={(e) => ch(() => setF({ ...f, packUnit: e.target.value }))}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select></Field></div>}</div>
      <Err msg={err} />
      {prev && <div className="warnbox"><b>Onay gerekli:</b> {prev.selectedVariants} kayıt seçili; <b>{prev.productsChanged}</b> üründe ve <b>{prev.variantsChanged}</b> pakette değişiklik olacak{prev.unchanged > 0 ? `, ${prev.unchanged} kayıt zaten bu değerlerde` : ''}.
        {prev.affectedLinks > 0 && <div>Gramajı değişen paketlerin {prev.affectedLinks} rakip eşleşmesi ({prev.affectedApprovedLinks} onaylı) yeniden kıyaslanır; Ragyu TL/kg değerleri değişir.</div>}
        {prev.warnings.slice(0, 3).map((m: string, i: number) => <div key={i}>• {m}</div>)}
        {prev.sample.some((x: any) => x.packTo) && <div className="sub" style={{ marginTop: 6 }}>Örnek: {prev.sample.filter((x: any) => x.packTo).slice(0, 3).map((x: any) => `${x.name} (${x.packFrom} → ${x.packTo})`).join('; ')}</div>}</div>}
      <div className="row">{!prev ? <button className="btn pri" disabled={busy} onClick={() => run(true)}>Etkiyi göster</button> : <button className="btn pri" disabled={busy || (prev.productsChanged === 0 && prev.variantsChanged === 0)} onClick={() => run(false)}>{prev.productsChanged === 0 && prev.variantsChanged === 0 ? 'Değişecek kayıt yok' : `Onayla ve uygula`}</button>}
        <button className="btn" onClick={onClose}>Vazgeç</button></div></>}
  </Modal>;
}
