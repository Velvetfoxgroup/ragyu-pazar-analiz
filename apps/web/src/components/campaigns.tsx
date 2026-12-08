'use client';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useLoad, Err, Loading } from '@/components/ui';
import { ago } from '@/lib/format';

const day = (d: string | null) => (d ? new Date(d + 'T12:00:00').toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' }) : null);

/** Kampanya bağlantısı: kampanyanın kendi sayfası, yoksa bulunduğu sayfa. */
export const campaignLink = (c: any): string | null => c.linkUrl ?? c.pageUrl ?? null;
export const BASIS: Record<string, string> = { gorsel: 'afişteki yazı okundu', adres: 'başlık bağlantı adresinden alındı' };

/** Sade tek kampanya satırı (gösterge paneli): başlık (bağlantılı), rakip, teklif, bitiş, karşılaştırdığımız ürün rozeti. */
export function CampaignRow({ c }: { c: any }) {
  const link = campaignLink(c);
  return (
    <div style={{ padding: '8px 0', borderTop: '1px solid var(--line, #e7e7ee)' }}>
      <div><b>{link ? <a href={link} target="_blank" rel="noopener noreferrer">{c.title}</a> : c.title}</b>
        {c.isNew && <span className="badge b-warn" style={{ marginLeft: 8 }}>Yeni</span>}
        {c.matched?.length > 0 && <span className="badge b-good" style={{ marginLeft: 8 }}>Karşılaştırdığımız ürünlerde</span>}</div>
      <div className="sub">{c.sourceName}{c.offerText ? ` · ${c.offerText}` : ''}{c.endsAt ? ` · ${day(c.endsAt)} tarihine kadar` : ''}</div>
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

const longDay = (d: string | null) => (d ? new Date(d.slice(0, 10) + 'T12:00:00').toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }) : '—');

/** Özel güne göre kampanya tablosu: rakip, kampanya (bağlantılı), teklif, ilk görüldüğü tarih, bitiş ve durum. */
export function SpecialDayTable({ list }: { list: any[] }) {
  return (
    <table><thead><tr><th>Rakip</th><th>Kampanya</th><th>Teklif</th><th>İlk görüldü</th><th>Bitiş</th><th>Durum</th></tr></thead><tbody>
      {list.map((c: any) => { const link = campaignLink(c); return <tr key={c.id}>
        <td><b>{c.sourceName}</b></td>
        <td style={{ minWidth: 260 }}>{link ? <a href={link} target="_blank" rel="noopener noreferrer">{c.title}</a> : c.title}{c.isNew && <span className="badge b-warn" style={{ marginLeft: 8 }}>Yeni</span>}
          {c.description && <div className="sub">{c.description}</div>}</td>
        <td>{c.offerText ?? '—'}</td>
        <td className="nowrap">{longDay(c.firstSeenAt)}</td>
        <td className="nowrap">{longDay(c.endsAt)}</td>
        <td>{c.goneAt ? <span className="sub">Bitti ({longDay(c.goneAt)})</span> : <span className="badge b-good">Devam ediyor</span>}</td></tr>; })}
    </tbody></table>
  );
}
