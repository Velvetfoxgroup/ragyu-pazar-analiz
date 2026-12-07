'use client';
import { useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { Shell, useLoad, Err, Loading, useMe, can, LinkBadge, RunBadge } from '@/components/ui';
import { dt, ago, pct, n } from '@/lib/format';
import { ExportButtons } from '@/components/export-buttons';

const ALERT_LABEL: Record<string, string> = { price_jump: 'Fiyat sıçraması', qty_doubt: 'Gramaj şüphesi', match_issue: 'Eşleşme sorunu', scrape_failing: 'Toplama hatası', stale_source: 'Güncel olmayan kaynak', content_mismatch: 'Ürün içeriği uyuşmuyor', own_price_failing: 'Ragyu fiyatı okunamadı', own_price_jump: 'Ragyu fiyat sıçraması (onay bekliyor)' };

/** Uyarının ait olduğu ürün: Ragyu ürün sayfası ve rakip (ya da Ragyu) ürün adresi; bağlanamıyorsa nedenini yazar. */
function AlertProduct({ a }: { a: any }) {
  const ext = a.externalUrl ? <a href={a.externalUrl} target="_blank" rel="noopener noreferrer">{a.externalKind === 'own' ? 'Ragyu ürün sayfası ↗' : `${a.sourceName ?? 'Rakip'} ürün sayfası ↗`}</a> : null;
  if (!a.productId) return <><div className="sub">{a.competitorTitle ?? a.sourceName ?? ''}</div><div className="sub">{a.unlinkedReason}</div>{ext && <div>{ext}</div>}</>;
  return <><Link href={`/urunler/${a.productId}`}>{a.productName}</Link><div className="sub">{a.sku}{a.competitorTitle ? ` · ${a.competitorTitle}` : ''}{a.sourceName ? ` (${a.sourceName})` : ''}</div>{ext && <div>{ext}</div>}</>;
}
/** Uyarı mesajı; fiyat sıçramasında eski/yeni fiyat ve ne anlama geldiği sade Türkçe ile yazılır. */
function AlertText({ a }: { a: any }) {
  const j = a.jump;
  if (!j) return <>{a.message}</>;
  const unit = a.type === 'price_jump' ? (j.perKg ? ' TL/kg' : ' TL') : ' TL';
  const up = j.to > j.from;
  return <>
    <div>Fiyat <b>{n(j.from)}{unit}</b> iken <b>{n(j.to)}{unit}</b> oldu ({up ? 'arttı' : 'düştü'}, <b>%{Math.abs(j.pct).toString().replace('.', ',')}</b>).</div>
    <div className="sub">{a.type === 'price_jump' ? 'Bu kadar büyük bir değişim gerçek bir zam/indirim olabilir ya da sayfadan yanlış okunmuş olabilir (ör. gramaj ya da kampanya fiyatı). Rakip sayfasına bakıp karar verin; karar verilene kadar yeni fiyat kıyaslamalara girmez.' : 'Onaylanana kadar Ragyu’nun eski fiyatı korunur.'}</div>
  </>;
}

function Inner() {
  const me = useMe(); const { data: w, error, loading, reload } = useLoad(() => api('/worklist'), []); const [msg, setMsg] = useState<string | null>(null);
  if (!w) return <><Err msg={error} /><Loading on={loading} /></>;
  const act = async (fn: () => Promise<any>) => { setMsg(null); try { await fn(); reload(); } catch (e: any) { setMsg(e.message); } };
  return (
    <>
      <Err msg={msg} />
      <div className="row" style={{ justifyContent: 'flex-end', marginBottom: 8 }}><ExportButtons size="sm" path="/export/worklist" /></div>
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <div className="stat"><b>{w.pendingLinks.length}</b><span>Onay bekleyen eşleşme</span></div><div className="stat"><b>{w.failedScrapes.length}</b><span>Başarısız tarama</span></div>
        <div className="stat"><b>{w.qtyDoubts.length}</b><span>Gramaj belirsizliği</span></div><div className="stat"><b>{w.bigChanges.length}</b><span>Önemli fiyat değişimi (≥%10, 7 gün)</span></div>
      </div>
      {w.pendingOverrides.length > 0 && <div className="card"><h3>Onay bekleyen gramaj düzeltmeleri</h3><table><tbody>{w.pendingOverrides.map((o: any) => <tr key={o.id}><td>{o.title}<div className="sub trunc">{o.url}</div></td><td>{n(o.pack_qty)} {o.pack_unit}</td><td className="sub">{o.reason}</td><td className="r nowrap">{can(me, 'gram:approve') && <><button className="btn sm pri" onClick={() => act(() => api(`/qty-overrides/${o.id}/approve`, { method: 'POST' }))}>Onayla</button> <button className="btn sm" onClick={() => act(() => api(`/qty-overrides/${o.id}/reject`, { method: 'POST' }))}>Reddet</button></>}</td></tr>)}</tbody></table></div>}
      <div className="card"><h3>Onay bekleyen eşleşmeler</h3>{w.pendingLinks.length === 0 ? <div className="muted">Bekleyen eşleşme yok.</div> :
        <div className="tw"><table><thead><tr><th>Ragyu ürünü</th><th>Rakip ürünü</th><th>Durum</th><th>Uyuşmazlık</th></tr></thead><tbody>{w.pendingLinks.slice(0, 15).map((l: any) => <tr key={l.id}><td>{l.product_name}<div className="sub">{l.sku} · {n(l.pack_qty)} {l.pack_unit}</div></td><td>{l.competitor_title}<div className="sub">{l.source_name}</div></td><td><LinkBadge s={l.status} /></td><td>{(l.mismatches ?? []).length ? <span className="badge b-warn">{l.mismatches.length} fark</span> : '—'}</td></tr>)}</tbody></table>{w.pendingLinks.length > 15 && <p className="sub"><Link href="/eslesmeler">Tümünü gör ({w.pendingLinks.length})</Link></p>}</div>}</div>
      <div className="card"><h3>Başarısız taramalar</h3>{w.failedScrapes.length === 0 ? <div className="muted">Başarısız tarama yok.</div> :
        <div className="tw"><table><thead><tr><th>Rakip ürün</th><th>Hata</th><th>Son deneme</th><th>Son başarılı</th><th className="r">Üst üste hata</th><th></th></tr></thead><tbody>{w.failedScrapes.map((f: any) => <tr key={f.id}><td>{f.title}<div className="sub">{f.source_name}</div></td><td style={{ color: 'var(--bad)' }}>{f.last_error}</td><td>{ago(f.last_attempt_at)}</td><td>{ago(f.last_success_at)}</td><td className="r">{f.consecutive_failures}</td><td className="r nowrap">{can(me, 'url:write') && <button className="btn sm" title="Taranmaz ve bu listede çıkmaz; Kaynaklar > Pasif ürünler’den geri açılır" onClick={() => { if (confirm('Bu ürün pasife alınsın mı?')) act(() => api(`/urls/${f.id}`, { method: 'PATCH', body: { active: false } })); }}>Pasife al</button>}</td></tr>)}</tbody></table></div>}</div>
      <div className="card"><h3>İnceleme uyarıları</h3>{w.alerts.length === 0 ? <div className="muted">Açık uyarı yok.</div> : <>
        <p className="sub" style={{ marginTop: 0 }}>Her satırda uyarının hangi ürüne ait olduğu ve ürüne giden bağlantılar yer alır. <b>Fiyatı kabul et</b>: yeni fiyatı gerçek sayar, karşılaştırmalara dahil eder ve uyarıyı kapatır. <b>Kapat</b>: yeni fiyatı kabul etmeden uyarıyı kapatır; o fiyat karşılaştırmalara girmez. Aynı ürün için aynı uyarı bir daha açılmaz, fiyat yine değişirse mevcut satır güncellenir.</p>
        <div className="tw"><table><thead><tr><th>Tür</th><th>Ürün</th><th>Ne oldu?</th><th>Zaman</th><th></th></tr></thead><tbody>{w.alerts.map((a: any) => <tr key={a.id}><td><span className={`badge ${a.severity === 'critical' ? 'b-bad' : 'b-warn'}`}>{ALERT_LABEL[a.type] ?? a.type}</span></td>
          <td><AlertProduct a={a} /></td><td><AlertText a={a} /></td><td className="nowrap">{dt(a.created_at)}</td>
          <td className="r nowrap">{can(me, 'alert:resolve') && <>{a.type === 'price_jump' && <button className="btn sm" title="Yeni fiyat gerçek sayılır ve karşılaştırmalara girer" onClick={() => act(() => api(`/alerts/${a.id}/resolve`, { method: 'POST', body: { acceptObservation: true } }))}>Fiyatı kabul et</button>} <button className="btn sm" title="Uyarı kapanır; yeni fiyat kabul edilmez" onClick={() => act(() => api(`/alerts/${a.id}/resolve`, { method: 'POST', body: {} }))}>Kapat</button></>}</td></tr>)}</tbody></table></div></>}</div>
      <p className="sub"><Link href="/#fiyat-degisikligi">Taramalarda fiyatı değişen siteleri gör →</Link></p>
      <div className="card"><h3>Önemli fiyat değişimleri (son 7 gün)</h3>{w.bigChanges.length === 0 ? <div className="muted">Önemli değişim yok.</div> :
        <table><thead><tr><th>Ürün</th><th>Rakip</th><th className="r">Başlangıç</th><th className="r">Bitiş</th><th className="r">Değişim</th></tr></thead><tbody>{w.bigChanges.map((c: any, i: number) => <tr key={i}><td><Link href={`/urunler?q=${encodeURIComponent(c.code)}`}>{c.name}</Link></td><td>{c.sourceName}</td><td className="r">{n(c.startUnitPrice)}</td><td className="r">{n(c.endUnitPrice)}</td><td className="r" style={{ color: Number(c.changePct) > 0 ? 'var(--bad)' : 'var(--good)' }}>{pct(c.changePct)}</td></tr>)}</tbody></table>}</div>
    </>
  );
}
export default function Page() { return <Shell title="Günlük çalışma listesi" sub="Bugün ilgilenmen gereken işler"><Inner /></Shell>; }
