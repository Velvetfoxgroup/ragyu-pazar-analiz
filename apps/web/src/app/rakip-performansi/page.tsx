'use client';
import React, { useState } from 'react';
import { api } from '@/lib/api';
import { Shell, useLoad, Err, Loading, Tabs } from '@/components/ui';
import { dt, n } from '@/lib/format';

const FREQ: Record<string, [string, string]> = { high: ['Çok sık', 'b-warn'], medium: ['Orta', 'b-info'], low: ['Seyrek', 'b-mute'], none: ['Değişmedi', 'b-mute'], nodata: ['Veri yok', 'b-mute'] };

function Bar({ value, max }: { value: number; max: number }) {
  const w = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return <div style={{ background: 'var(--line)', borderRadius: 4, height: 8, width: 90 }}><div style={{ background: 'var(--brand)', height: 8, borderRadius: 4, width: `${w}%` }} /></div>;
}

function Inner() {
  const [days, setDays] = useState('30'); const [tab, setTab] = useState('price'); const [open, setOpen] = useState<string | null>(null);
  const { data, error, loading } = useLoad(() => api<any>('/competitor-performance', { query: { days } }), [days]);
  if (!data) return <><Err msg={error} /><Loading on={loading} /></>;
  const S: any[] = data.sources; const maxCh = Math.max(0, ...S.map((s) => Number(s.changesPerProductPerWeek ?? 0))); const maxOut = Math.max(0, ...S.map((s) => Number(s.outRatePct ?? 0)));
  return (
    <>
      <div className="row" style={{ marginBottom: 12, alignItems: 'center' }}>
        <span>Dönem:</span>
        <select value={days} onChange={(e) => setDays(e.target.value)}>{[['7', 'Son 7 gün'], ['30', 'Son 30 gün'], ['90', 'Son 90 gün'], ['180', 'Son 180 gün'], ['365', 'Son 1 yıl']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <Loading on={loading} />
      </div>
      <Tabs tabs={[['price', 'Fiyat değiştirme sıklığı'], ['stock', 'Stoksuz kalma']]} value={tab} onChange={setTab} />
      {S.length === 0 && <div className="card muted">Bu dönemde gösterilecek rakip verisi yok. Rakip ürün bağlantıları taranmaya başladıkça burada görünür.</div>}
      {S.some((s) => s.lowData) && <div className="card" style={{ borderColor: 'var(--warn, #b45309)' }}>Bazı rakiplerde 7 günden az tarama verisi var; bu rakiplerin sonuçları henüz güvenilir değildir.</div>}
      {tab === 'price' && S.length > 0 && <>
        <div className="card sub">Bu ne anlama geliyor? Her rakibin, izlediğimiz ürünlerde fiyatı ne sıklıkla değiştirdiğini gösterir. “Çok sık” bir rakip fiyatı neredeyse her hafta oynatıyor demektir; fiyatımızı onunla kıyaslarken daha sık kontrol etmek gerekir. İlk görülen fiyat değişim sayılmaz.</div>
        <div className="card tw"><table><thead><tr><th>Rakip</th><th>İzlenen ürün</th><th>Sıklık</th><th className="r">Ürün başına haftalık değişim</th><th className="r">Fiyatı değişen ürün</th><th className="r">Zam / indirim</th><th className="r">Ortalama değişim</th><th>Son değişim</th></tr></thead><tbody>
          {S.map((s) => <tr key={s.sourceId}><td><b>{s.name}</b>{s.lowData && <div className="sub">veri az</div>}</td><td>{s.products}</td><td><span className={`badge ${FREQ[s.frequency][1]}`}>{FREQ[s.frequency][0]}</span></td>
            <td className="r"><div className="row" style={{ justifyContent: 'flex-end', alignItems: 'center' }}>{n(s.changesPerProductPerWeek)}<Bar value={Number(s.changesPerProductPerWeek ?? 0)} max={maxCh} /></div></td>
            <td className="r">{s.changedProducts} / {s.products}{s.changedSharePct !== null && <div className="sub">%{n(s.changedSharePct)}</div>}</td><td className="r">{s.ups} / {s.downs}</td><td className="r">{s.avgAbsChangePct ? `%${n(s.avgAbsChangePct)}` : '—'}</td><td className="nowrap">{dt(s.lastChangeAt)}</td></tr>)}
        </tbody></table></div></>}
      {tab === 'stock' && S.length > 0 && <>
        <div className="card sub">Bu ne anlama geliyor? Rakibin hangi ürünlerde sık stoksuz kaldığını gösterir. Bir rakip bir üründe sık stoksuz kalıyorsa o üründe müşteri bize yönelebilir; fiyatı gözden geçirirken bunu hesaba katın. Satırın üstüne tıklayınca ürün listesi açılır.</div>
        <div className="card tw"><table><thead><tr><th>Rakip</th><th className="r">Stoksuz kalma oranı</th><th className="r">Stoksuz kalma sayısı</th><th className="r">Etkilenen ürün</th><th className="r">Şu an stoksuz</th></tr></thead><tbody>
          {S.map((s) => <React.Fragment key={s.sourceId}>
            <tr style={{ cursor: s.stockProducts.length ? 'pointer' : undefined }} onClick={() => s.stockProducts.length && setOpen(open === s.sourceId ? null : s.sourceId)}>
              <td><b>{s.name}</b> {s.stockProducts.length > 0 && <span className="sub">{open === s.sourceId ? '▲' : '▼'}</span>}</td>
              <td className="r"><div className="row" style={{ justifyContent: 'flex-end', alignItems: 'center' }}>{s.outRatePct !== null ? `%${n(s.outRatePct)}` : '—'}<Bar value={Number(s.outRatePct ?? 0)} max={maxOut} /></div></td>
              <td className="r">{s.stockouts}</td><td className="r">{s.stockoutProducts} / {s.products}</td><td className="r">{s.currentlyOut}</td></tr>
            {open === s.sourceId && <tr><td colSpan={5}><table><thead><tr><th>Rakip ürünü</th><th>Bizim ürünümüz</th><th className="r">Stoksuz kalma</th><th className="r">Stoksuz oranı</th><th>Son stoksuz</th><th>Şu an</th></tr></thead><tbody>
              {s.stockProducts.map((p: any) => <tr key={p.competitorProductId}><td>{p.title}</td><td>{p.ragyuProduct ?? <span className="sub">eşleşmemiş</span>}</td><td className="r">{p.stockouts}</td><td className="r">{p.outRatePct !== null ? `%${n(p.outRatePct)}` : '—'}</td><td className="nowrap">{dt(p.lastOutAt)}</td><td>{p.currentlyOut === null ? '—' : p.currentlyOut ? <span className="badge b-bad">Stoksuz</span> : <span className="badge b-good">Stokta</span>}</td></tr>)}
            </tbody></table></td></tr>}
          </React.Fragment>)}
        </tbody></table></div></>}
    </>
  );
}
export default function Page() { return <Shell title="Rakip performansı" sub="Hangi rakip fiyatını ne kadar sık değiştiriyor, hangi ürünlerde sık stoksuz kalıyor"><Inner /></Shell>; }
