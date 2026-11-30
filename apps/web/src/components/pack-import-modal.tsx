'use client';
import { useState } from 'react';
import { Err, Modal } from '@/components/ui';

async function send(file: File, apply: boolean) {
  const fd = new FormData(); fd.append('file', file);
  const res = await fetch('/api/catalog/pack-import' + (apply ? '?apply=1' : ''), { method: 'POST', body: fd, credentials: 'same-origin', headers: { 'X-Requested-With': 'ragyu' } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.message ?? 'Dosya yüklenemedi.');
  return data;
}
const ST: Record<string, string> = { degisecek: 'Değişecek', ayni: 'Aynı', hata: 'Hata' };

/** Excel/CSV ile toplu gramaj güncelleme: önce önizleme, sonra onay. */
export function PackImportModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null); const [prev, setPrev] = useState<any>(null); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [done, setDone] = useState<any>(null);
  const go = async (apply: boolean) => { if (!file) return setErr('Önce bir Excel veya CSV dosyası seçin.'); setErr(null); setBusy(true); try { const r = await send(file, apply); if (apply) { setDone(r); onDone(); } else setPrev(r); } catch (x: any) { setErr(x.message); } finally { setBusy(false); } };
  return <Modal title="Gramaj dosyası yükle" onClose={onClose}>
    {done ? <div><div className="ok">{done.willChange} paketin gramajı güncellendi. Her değişiklik denetim kaydına yazıldı.</div><button className="btn pri" onClick={onClose}>Kapat</button></div> : <>
      <p className="sub">Sütunlar: <b>sku</b> (veya barkod), <b>paket_miktari</b> (gramaj), <b>birim</b> (g, kg, ml, l, adet). Dosya yüklenince önce önizleme gösterilir; onaylamadan hiçbir şey değişmez. Hatalı satır varsa hiçbiri uygulanmaz.</p>
      <input type="file" accept=".xlsx,.csv" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPrev(null); }} />
      <Err msg={err} />
      {prev && <div style={{ marginTop: 10 }}>
        <div className={prev.errors ? 'warnbox' : 'note'}><b>{prev.total}</b> satır: <b>{prev.willChange}</b> değişecek, {prev.same} aynı, <b style={{ color: prev.errors ? 'var(--bad)' : undefined }}>{prev.errors}</b> hatalı.{prev.affectedLinks > 0 && <> Değişen paketlerin {prev.affectedLinks} rakip eşleşmesi yeniden kıyaslanır.</>}</div>
        <div className="tw" style={{ maxHeight: 260, overflow: 'auto' }}><table><thead><tr><th>Satır</th><th>Ürün / SKU</th><th>Gramaj</th><th>Durum</th></tr></thead><tbody>
          {prev.rows.map((r: any) => <tr key={r.row}><td>{r.row}</td><td>{r.name ?? '—'}<div className="sub">{r.sku}</div></td><td className="nowrap">{r.from ? `${r.from} → ${r.to}` : '—'}</td><td>{ST[r.status]}{r.message && <div className="sub" style={{ color: 'var(--bad)' }}>{r.message}</div>}</td></tr>)}</tbody></table></div>
        {prev.truncated && <div className="sub">İlk 500 satır gösteriliyor.</div>}</div>}
      <div className="row" style={{ marginTop: 10 }}>
        {!prev || prev.errors || prev.willChange === 0 ? <button className="btn pri" disabled={busy} onClick={() => go(false)}>{prev ? 'Yeniden önizle' : 'Önizle'}</button> : <button className="btn pri" disabled={busy} onClick={() => go(true)}>Onayla ve {prev.willChange} paketi güncelle</button>}
        <button className="btn" onClick={onClose}>Vazgeç</button></div></>}
  </Modal>;
}
