'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { Shell, useLoad, Err, Loading, useMe, can } from '@/components/ui';
import { dt, pct } from '@/lib/format';
import { SpecialDayTable } from '@/components/campaigns';

const d = (s: string) => new Date(s + 'T00:00:00Z').toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const range = (e: any) => (e.start === e.end ? d(e.start) : `${d(e.start)} – ${d(e.end)}`);
const ST: Record<string, string> = { past: 'geçti', ongoing: 'şu an', upcoming: 'yaklaşıyor' };
const TEMPLATE = 'Tarih;Rakip;Ürün Kodu;TL/kg\n15.03.2026;Örnek Market;RGY-1;780,50\n';

function History({ onChanged }: { onChanged: () => void }) {
  const me = useMe(); const list = useLoad(() => api<any[]>('/season/history'), []); const [file, setFile] = useState<File | null>(null); const [res, setRes] = useState<any>(null); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const up = async () => {
    if (!file) return; setBusy(true); setErr(null); setRes(null);
    try { const fd = new FormData(); fd.append('file', file); const r = await fetch('/api/season/history/import', { method: 'POST', body: fd, credentials: 'same-origin', headers: { 'X-Requested-With': 'ragyu' } }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j?.message ?? 'Dosya yüklenemedi.'); setRes(j); setFile(null); list.reload(); onChanged(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const tpl = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + TEMPLATE], { type: 'text/csv;charset=utf-8' })); a.download = 'gecmis-yil-fiyat-sablonu.csv'; a.click(); };
  return <div className="card"><h3>Geçmiş yıl fiyatlarını yükle</h3>
    <p className="sub">Geçen yılın verisi sistemde henüz yoksa buradan CSV ile yükleyebilirsiniz. Her satır bir gün, bir rakip ve bir ürün içindir: <b>Tarih; Rakip; Ürün Kodu; TL/kg</b>. Rakip adı “Kaynaklar” sayfasındaki adla, ürün kodu ürün listesindeki kodla aynı yazılmalıdır. Ne kadar sık günlük veri olursa karşılaştırma o kadar sağlam olur.</p>
    {can(me, 'catalog:write') ? <div className="row" style={{ alignItems: 'center', flexWrap: 'wrap' }}><input type="file" accept=".csv,text/csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /><button className="btn pri" disabled={!file || busy} onClick={up}>{busy ? 'Yükleniyor…' : 'Yükle'}</button><button className="btn sm" onClick={tpl}>Örnek şablonu indir</button></div> : <div className="muted">Yükleme için katalog yazma yetkisi gerekir.</div>}
    <Err msg={err} />
    {res && <div className="card"><b>{res.inserted} satır yüklendi</b> ({d(res.from)} – {d(res.to)}).{res.badCount > 0 && <div className="sub">Okunamayan {res.badCount} satır atlandı (ör. {res.bad.slice(0, 3).map((x: any) => `${x.line}. satır: ${x.reason}`).join('; ')}).</div>}
      {res.unknownSources.length > 0 && <div className="sub">Sistemde bu adla rakip yok, analize girmez: {res.unknownSources.join(', ')}</div>}{res.unknownCodeCount > 0 && <div className="sub">Katalogda bulunmayan ürün kodu ({res.unknownCodeCount}): {res.unknownCodes.slice(0, 10).join(', ')}</div>}</div>}
    {list.data && list.data.length > 0 && <table style={{ marginTop: 10 }}><thead><tr><th>Dosya</th><th>Tarih aralığı</th><th className="r">Satır</th><th>Yükleyen</th><th></th></tr></thead><tbody>{list.data.map((b: any) => <tr key={b.id}><td>{b.filename}</td><td>{b.date_from && d(String(b.date_from).slice(0, 10))} – {b.date_to && d(String(b.date_to).slice(0, 10))}</td><td className="r">{b.row_count}</td><td>{b.created_by_name}<div className="sub">{dt(b.created_at)}</div></td>
      <td className="r">{can(me, 'catalog:write') && <button className="btn sm" onClick={async () => { if (confirm('Bu yükleme silinsin mi?')) { await api(`/season/history/${b.id}`, { method: 'DELETE' }).catch((e) => setErr(e.message)); list.reload(); onChanged(); } }}>Sil</button>}</td></tr>)}</tbody></table>}
  </div>;
}

/** Seçilen özel güne ait rakip kampanyaları (başlık/açıklama/afiş yazısında özel gün adı geçenler). Yalnız pazarlama yetkisi olanlara gösterilir. */
function EventCampaigns({ id, label }: { id: string; label: string }) {
  const { data: r, error, loading } = useLoad(() => api<any>('/campaigns/by-event', { query: { event: id } }), [id]);
  if (!r) return <><Err msg={error} /><Loading on={loading} /></>;
  return <div className="card tw"><h3>{label} kampanyaları <span className="sub">({r.campaigns.length})</span></h3>
    {r.campaigns.length === 0 ? <div className="muted">Bu özel günün adını taşıyan rakip kampanyası bulunmadı. Rakiplerin ana sayfasındaki kampanyalar günde bir okunur; kampanyanın başlığında, açıklamasında ya da afişinde özel günün adı geçmelidir.</div> : <>
      <div className="sub">Yalnız adında “{label}” geçen kampanyalar gösterilir. Tüm özel günler için Pazarlama başlığındaki Rakip kampanyaları sayfasının “Özel günlere göre” sekmesine bakın.</div>
      <SpecialDayTable list={r.campaigns} /></>}</div>;
}

function Report({ id }: { id: string }) {
  const { data: r, error, loading } = useLoad(() => api<any>('/season/report', { query: { event: id } }), [id]);
  if (!r) return <><Err msg={error} /><Loading on={loading} /></>;
  const e = r.event, C = r.current, P = r.previous, names: string[] = [...new Set<string>([...C.sources.map((s: any) => s.source), ...Object.keys(C.priceChanges), ...Object.keys(C.stockouts)])].sort((a, b) => a.localeCompare(b, 'tr'));
  const cs = (k: string) => C.sources.find((s: any) => s.source === k); const ps = (k: string) => P.sources.find((s: any) => s.source.toLowerCase() === k.toLowerCase()); const ys = (k: string) => r.yoy.sources.find((s: any) => s.source.toLowerCase() === k.toLowerCase());
  return <>
    <div className="card"><b>{e.label} {e.year}</b> · {range(e)}{e.approx && <span className="sub"> (tarih ±1 gün yaklaşık)</span>}<div className="sub">Karşılaştırma: {d(e.windowStart)} – {d(e.end)} arası ortalama fiyat, ondan önceki 28 günlük normal döneme ({d(e.baselineStart)} – {d(e.baselineEnd)}) göre.</div></div>
    {e.status === 'upcoming' && <div className="card" style={{ borderColor: 'var(--brand)' }}>Bu özel gün henüz başlamadı ({d(e.windowStart)} tarihinde hazırlık dönemi başlıyor). O zamana kadar toplanan veriler burada görünecek.</div>}
    {e.status !== 'upcoming' && !C.hasData && <div className="card" style={{ borderColor: 'var(--warn, #b45309)' }}>Bu dönem için bu yıl yeterli veri yok. Karşılaştırma için hem özel gün öncesinde (normal dönem) hem özel gün döneminde onaylı eşleşmesi olan ürünlerin taranmış olması gerekir. Sistemde tarama kaydı daha sonra başladıysa bu özel gün hesaplanamaz.</div>}
    {C.hasData && <div className="card tw"><h3>Bu yıl: rakipler özel günde fiyatını nasıl değiştirdi?</h3>
      <div className="sub">Genel ortalama değişim: <b>{C.overall.avgChangePct !== null ? pct(C.overall.avgChangePct) : '—'}</b> ({C.overall.compared} ürün kıyaslandı). Artı değer, rakiplerin özel günde normal döneme göre daha pahalı olduğunu gösterir.</div></div>}
    <div className="card tw"><table><thead><tr><th>Rakip</th><th className="r">Bu yıl ort. değişim</th><th className="r">Kıyaslanan ürün</th><th className="r">Fiyat değişimi (olay)</th><th className="r">Stoksuz kalma</th><th className="r">Geçen yıl ort. değişim</th><th className="r">Geçen yıla göre fiyat</th></tr></thead><tbody>
      {names.length === 0 && <tr><td colSpan={7} className="muted">Gösterilecek rakip verisi yok.</td></tr>}
      {names.map((k) => { const c = cs(k), p = ps(k), y = ys(k); return <tr key={k}><td><b>{k}</b></td><td className="r">{c?.avgChangePct != null ? pct(c.avgChangePct) : '—'}</td><td className="r">{c?.compared ?? 0}</td><td className="r">{C.priceChanges[k] ?? 0}</td><td className="r">{C.stockouts[k] ?? 0}</td><td className="r">{p?.avgChangePct != null ? pct(p.avgChangePct) : '—'}</td><td className="r">{y?.yoyPct != null ? <>{pct(y.yoyPct)}<div className="sub">{y.compared} ürün</div></> : '—'}</td></tr>; })}
    </tbody></table></div>
    {!P.hasData && <div className="card" style={{ borderColor: 'var(--warn, #b45309)' }}><b>Geçen yıl verisi yok.</b> {r.prevEvent ? `${r.prevEvent.label} ${r.prevEvent.year} (${range(r.prevEvent)}) için yüklenmiş fiyat bulunamadı.` : 'Geçen yılın tarihi tanımlı değil.'} Sistem bu yıl taramaya başladığı için geçen yıl kıyası, geçmiş fiyatları CSV ile yüklediğinizde açılır. Aşağıdan yükleyebilirsiniz.</div>}
    {P.hasData && <div className="card sub">Geçen yıl {r.prevEvent.label} ({range(r.prevEvent)}): yüklenen veride {P.overall.compared} ürün kıyaslandı, ortalama değişim <b>{P.overall.avgChangePct !== null ? pct(P.overall.avgChangePct) : '—'}</b>. “Geçen yıla göre fiyat” aynı rakip ve ürün için bu yılın özel gün fiyatının geçen yıla oranıdır (enflasyon dahil).</div>}
  </>;
}

function Inner() {
  const me = useMe(); const ev = useLoad(() => api<any>('/season/events'), []); const [sel, setSel] = useState<string | null>(null);
  if (!ev.data) return <><Err msg={ev.error} /><Loading on={ev.loading} /></>;
  const list: any[] = ev.data.events; const started = list.filter((e) => e.status !== 'upcoming');
  const def = (started.length ? started[started.length - 1] : list.find((e) => e.status === 'upcoming'))?.id; const cur = sel ?? def;
  return <>
    <div className="card sub">Bu ne anlama geliyor? Ramazan, bayramlar ve özel günlerde rakiplerin fiyatlarının normal döneme göre ne kadar değiştiğini gösterir. Böylece bir sonraki özel günde fiyatı ne zaman ve ne kadar ayarlamanız gerektiğini önceden görürsünüz. Geçen yılla kıyas için geçmiş yıl fiyatlarının yüklenmiş olması gerekir.{ev.data.dataSince && <> Sistemdeki ilk tarama kaydı: <b>{dt(ev.data.dataSince)}</b>.</>}</div>
    <div className="row" style={{ marginBottom: 10, alignItems: 'center' }}><span>Özel gün:</span>
      <select value={cur ?? ''} onChange={(e) => setSel(e.target.value)}>{list.map((e) => <option key={e.id} value={e.id}>{e.label} {e.year} · {range(e)} ({ST[e.status]})</option>)}</select></div>
    {cur && <Report id={cur} />}
    {cur && can(me, 'marketing:read') && <EventCampaigns id={cur} label={list.find((e) => e.id === cur)?.label ?? ''} />}
    <History onChanged={ev.reload} />
  </>;
}
export default function Page() { return <Shell title="Mevsim ve bayram analizi" sub="Ramazan ve özel günlerde rakip fiyatları, geçen yılla kıyas"><Inner /></Shell>; }
