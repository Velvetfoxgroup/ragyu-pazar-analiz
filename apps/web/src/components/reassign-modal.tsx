'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { Modal, Field, Err } from '@/components/ui';
import { pack } from '@/lib/format';

/** Bir rakip ürününün eşleşmesini doğru Ragyu ürününe/varyantına taşır (arama kutulu).
 *  link verilirse mevcut eşleşme taşınır (/reassign); yalnızca cp verilirse yeni eşleşme oluşturulur. */
export function ReassignModal({ link, cp, title, onClose, onDone }: { link?: any; cp?: any; title?: string; onClose: () => void; onDone: (msg: string) => void }) {
  const [q, setQ] = useState(''); const [rows, setRows] = useState<any[]>([]); const [pick, setPick] = useState<any>(null); const [note, setNote] = useState(''); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => {
    const t = setTimeout(async () => { try { setRows((await api<any>('/products', { query: { q, pageSize: 30, stock: 'all' } })).rows); } catch (e: any) { setErr(e.message); } }, 250);
    return () => clearTimeout(t);
  }, [q]);
  const name = link ? link.competitor_title : cp.title;
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      if (link) {
        const r: any = await api(`/links/${link.id}/reassign`, { method: 'POST', body: { variantId: pick.variantId, note: note.trim() || undefined } });
        onDone(r.status === 'approved' ? 'Eşleşme yeni ürüne taşındı ve onaylı kaldı.' : r.mismatches?.length ? 'Eşleşme taşındı; yeni üründe uyuşmazlık uyarısı olduğu için onaya düştü (gerekçe yazarak onaylı tutabilirsiniz).' : 'Eşleşme taşındı ve onaya gönderildi.');
      } else { await api('/links', { method: 'POST', body: { variantId: pick.variantId, competitorProductId: cp.id } }); onDone('Eşleşme onaya gönderildi.'); }
    } catch (e: any) { setErr(e.message); setBusy(false); }
  };
  return <Modal title={title ?? (link ? 'Eşleşmeyi değiştir' : 'Rakip ürünü eşleştir')} onClose={onClose}>
    <p className="sub">Rakip ürünü: <b>{name}</b>{link?.product_name && <><br />Şu an: {link.product_name} ({pack(link.pack_qty, link.pack_unit)})</>}</p>
    <Err msg={err} />
    <Field label="Doğru Ragyu ürününü ara"><input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setPick(null); }} placeholder="Ürün adı, kod veya SKU…" style={{ width: '100%' }} /></Field>
    <div style={{ maxHeight: 260, overflow: 'auto', border: '1px solid var(--line, #ddd)', borderRadius: 6, margin: '8px 0' }}>
      {rows.map((v: any) => <div key={v.variantId} onClick={() => setPick(v)} style={{ padding: '6px 10px', cursor: 'pointer', background: pick?.variantId === v.variantId ? 'var(--sel, #e7f0ff)' : undefined }}><b>{v.name}</b> <span className="sub">— {pack(v.packQty, v.packUnit)} · {v.sku}</span></div>)}
      {!rows.length && <div className="muted" style={{ padding: 10 }}>Sonuç yok.</div>}
    </div>
    {link && link.status === 'approved' && <Field label="Gerekçe (yalnızca yeni üründe uyuşmazlık uyarısı çıkarsa ve onaylı kalsın istiyorsanız)"><input value={note} onChange={(e) => setNote(e.target.value)} style={{ width: '100%' }} /></Field>}
    {link && <p className="sub">Onaylı bir eşleşmeyi onay yetkisiyle taşırsanız ve uyuşmazlık yoksa yeni üründe onaylı kalır; aksi halde yeniden onaya düşer. Eski üründe bu eşleşmenin eklediği otomatik site adı geri alınır.</p>}
    <button className="btn pri" disabled={!pick || busy} onClick={save}>{pick ? `${pick.name} (${pack(pick.packQty, pick.packUnit)}) ürününe taşı` : 'Ürün seçin'}</button>
  </Modal>;
}
