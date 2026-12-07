'use client';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useLoad, Err, Loading } from '@/components/ui';
import { ago } from '@/lib/format';

const day = (d: string | null) => (d ? new Date(d + 'T12:00:00').toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' }) : null);

/** Tek kampanya satırı: küçük görsel, başlık, rakip, teklif ve bitiş. */
export function CampaignRow({ c, showImage = true }: { c: any; showImage?: boolean }) {
  return (
    <div className="row" style={{ alignItems: 'center', gap: 12, padding: '8px 0', borderTop: '1px solid var(--line, #e7e7ee)' }}>
      {showImage && (c.imageUrl ? <img src={c.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" style={{ width: 88, height: 48, objectFit: 'cover', borderRadius: 6, background: '#f1f1f5' }} /> : <div style={{ width: 88, height: 48, borderRadius: 6, background: '#f1f1f5' }} />)}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div><b>{c.linkUrl ? <a href={c.linkUrl} target="_blank" rel="noopener noreferrer">{c.title}</a> : c.title}</b>{c.isNew && <span className="badge b-warn" style={{ marginLeft: 8 }}>Yeni</span>}</div>
        <div className="sub">{c.sourceName}{c.offerText ? ` · ${c.offerText}` : ''}{c.endsAt ? ` · ${day(c.endsAt)} tarihine kadar` : ''}{c.imageOnly ? ' · başlık bağlantı adresinden alındı' : ''}</div>
      </div>
    </div>
  );
}

/** Gösterge paneli kartı: "Rakip kampanyaları". Önce yeni çıkanlar, sonra sürenler; ayrıntı /kampanyalar sayfasında. */
export function CampaignCard() {
  const { data: d, error, loading } = useLoad(() => api<any>('/campaigns'), []);
  const items = d ? [...d.new, ...d.active.filter((c: any) => c.kind === 'kampanya' && !c.isNew)].slice(0, 6) : [];
  return (
    <div className="card" id="rakip-kampanyalari">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}><h3>Rakip kampanyaları</h3><Link href="/kampanyalar" className="btn sm">Hepsini gör</Link></div>
      <Err msg={error} />{!d && <Loading on={loading} />}
      {d && <>
        <p className="sub" style={{ margin: '4px 0 6px' }}>
          Rakip sitelerin ana sayfasında şu an <b>{d.summary.activeCount}</b> kampanya görünüyor{d.summary.newCount > 0 && <>, <b>{d.summary.newCount}</b> tanesi son {Math.round(d.newHours / 24)} günde yeni çıktı</>}.
          {' '}Günde bir kez okunur{d.summary.lastScanAt ? `; son okuma ${ago(d.summary.lastScanAt)}` : ''}.
        </p>
        {items.length === 0 ? <div className="muted">{d.summary.sourcesScanned === 0 ? 'Henüz okuma yapılmadı. İlk okuma işçi çalışınca kendiliğinden başlar ya da Kampanyalar sayfasından “Şimdi tara”ya basabilirsiniz.' : 'Şu an görünen kampanya yok.'}</div> :
          items.map((c: any) => <CampaignRow key={c.id} c={c} />)}
      </>}
    </div>
  );
}
