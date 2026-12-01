'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { Modal, Err } from '@/components/ui';
import { dt, tl } from '@/lib/format';

/** Tüm Ragyu ürün sayfalarını şimdi okutur; okuma işçide sırayla yapılır, burada ilerleme ve sonuç özeti izlenir. */
function Panel({ onDone }: { onDone?: () => void }) {
  const [run, setRun] = useState<any>(undefined); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [note, setNote] = useState<string | null>(null); const [refresh, setRefresh] = useState(false);
  const prev = useRef<string | null>(null);
  const load = useCallback(async () => {
    try { const r: any = await api('/own-urls/check-all/status'); setRun(r.run); if (prev.current === 'running' && r.run?.status === 'done') onDone?.(); prev.current = r.run?.status ?? null; } catch (x: any) { setErr(x.message); }
  }, [onDone]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (run?.status !== 'running') return; const t = setInterval(() => void load(), 3000); return () => clearInterval(t); }, [run?.status, load]);
  const start = async () => {
    setBusy(true); setErr(null); setNote(null);
    try { const r: any = await api('/own-urls/check-all', { method: 'POST', body: { refreshImages: refresh } }); if (!r.started) setNote('Zaten çalışan bir toplu okuma var; onun ilerlemesi gösteriliyor.'); setRun(r.status); prev.current = r.status.status; }
    catch (x: any) { setErr(x.message); } finally { setBusy(false); }
  };
  const running = run?.status === 'running';
  const pct = run && run.total ? Math.round((run.done / run.total) * 100) : 0;
  return <>
    <Err msg={err} />{note && <div className="note">{note}</div>}
    <p className="sub">Tüm aktif Ragyu ürün sayfaları hemen sıraya alınır ve sunucuya yük bindirmemek için <b>sırayla, her okuma arasında kısa bir bekleme ile</b> okunur (yaklaşık birkaç saniye/sayfa). İşçi sırayı bir dakika içinde almaya başlar. Okunamayan sayfada eski fiyat korunur; büyük fiyat sıçramaları onaya düşer.</p>
    {run && <div style={{ margin: '12px 0' }}>
      <div className="row" style={{ justifyContent: 'space-between' }}><b>{running ? 'Okunuyor…' : 'Son toplu okuma tamamlandı'}</b><span className="sub">{run.done} / {run.total} sayfa · {pct}%</span></div>
      <div className="bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%`, background: 'var(--good)' }} /></div>
      <div className="row" style={{ marginTop: 8 }}><span className="badge b-good">{run.ok} başarılı</span>{run.approx > 0 && <span className="badge b-warn" title="Aralıklı gramajlı ürünler: fiyat bir adedin fiyatı, kg fiyatı tahmindir">{run.approx} tahmini gramajlı</span>}{run.review > 0 && <span className="badge b-warn">{run.review} onay bekliyor (fiyat sıçraması)</span>}<span className={`badge ${run.error ? 'b-bad' : ''}`}>{run.error} hatalı</span>{running && <span className="badge">{run.pending} bekliyor</span>}</div>
      {run.images && <div className="row" style={{ marginTop: 8 }}><span className="badge b-good">{run.images.added} görsel eklendi</span>{run.images.updated > 0 && <span className="badge">{run.images.updated} görsel güncellendi</span>}{run.images.invalid > 0 && <span className="badge b-warn">{run.images.invalid} görsel geçersiz</span>}{run.images.kept > 0 && <span className="badge" title="Ürünün zaten bir görsel adresi var; değiştirilmedi. Görünmüyorsa 'Görselleri sayfadan yenile' kutusunu işaretleyip tekrar okuyun.">{run.images.kept} üründe mevcut görsel korundu</span>}<span className="badge" title="Sayfada görsel adresi bulunamadı">{run.images.none} sayfada görsel yok</span></div>}
      {run.imageProblems?.length > 0 && <div className="sub" style={{ marginTop: 6 }}>Görseli alınamayanlar: {run.imageProblems.map((p: any) => <span key={p.id}><Link href={`/urunler/${p.productId}`}>{p.productName}</Link> ({p.note}); </span>)}</div>}
      <div className="sub" style={{ marginTop: 6 }}>Başlangıç: {dt(run.startedAt)}{run.finishedAt ? ` · Bitiş: ${dt(run.finishedAt)}` : ''}</div>
      {run.approxItems?.length > 0 && <div className="tw" style={{ marginTop: 8 }}><div className="sub">Tahmini gramajlı ürünler (fiyat bir adedin fiyatı; kg fiyatı orta ağırlıktan tahmin edildi):</div><table><thead><tr><th>Ürün</th><th>Gramaj</th><th className="r">Tahmini TL/kg</th><th className="r">Aralık</th></tr></thead><tbody>{run.approxItems.map((p: any) => <tr key={p.id}><td><Link href={`/urunler/${p.productId}`}>{p.productName}</Link><div className="sub">{p.sku}</div></td><td>{p.label}</td><td className="r">{tl(p.price)}</td><td className="r">{tl(p.priceMin)}–{tl(p.priceMax)}</td></tr>)}</tbody></table></div>}
      {run.problems.length > 0 && <div className="tw" style={{ marginTop: 8 }}><table><thead><tr><th>Ürün</th><th>Durum</th><th>Açıklama</th></tr></thead><tbody>{run.problems.map((p: any) => <tr key={p.id}><td><Link href={`/urunler/${p.productId}`}>{p.productName}</Link><div className="sub">{p.sku}</div></td><td>{p.status === 'error' ? 'Hata' : 'Onay bekliyor'}</td><td>{p.message}</td></tr>)}</tbody></table></div>}
    </div>}
    <label className="row" style={{ margin: '8px 0', gap: 8 }}><input type="checkbox" checked={refresh} onChange={(e) => setRefresh(e.target.checked)} disabled={running} /><span>Görselleri sayfadan yenile: ürünlerde elle girilmiş/yüklenmiş görseller de sayfadakiyle değişir. İşaretli değilse yalnızca görseli boş olan ürünler doldurulur.</span></label>
    <div className="row"><button className="btn pri" disabled={busy || running} onClick={start}>{running ? 'Okuma sürüyor…' : run ? 'Tekrar oku' : 'Tüm Ragyu sayfalarını şimdi oku'}</button></div>
  </>;
}

export function OwnBulkCheckButton({ onDone }: { onDone?: () => void }) {
  const [open, setOpen] = useState(false);
  return <>
    <button className="btn" onClick={() => setOpen(true)}>Ragyu sayfalarını şimdi oku</button>
    {open && <Modal title="Tüm Ragyu sayfalarını şimdi oku" onClose={() => setOpen(false)}><Panel onDone={onDone} /><div className="row" style={{ marginTop: 12 }}><button className="btn" onClick={() => setOpen(false)}>Kapat</button></div></Modal>}
  </>;
}
