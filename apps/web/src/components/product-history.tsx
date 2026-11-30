'use client';
import { api } from '@/lib/api';
import { Err, useLoad } from '@/components/ui';
import { dt } from '@/lib/format';

const FIELD: Record<string, string> = { name: 'Ürün adı', category: 'Kategori', subcategory: 'Alt kategori', brand: 'Marka', image_url: 'Görsel', active: 'Durum', sku: 'SKU', barcode: 'Barkod', pack_qty: 'Paket miktarı', pack_unit: 'Birim', price: 'Fiyat' };
const show = (k: string, v: unknown) => (v === null || v === undefined || v === '' ? '—' : k === 'active' ? (v ? 'Aktif' : 'Pasif') : String(v));

/** Ürünün düzenleme geçmişi: kim, ne zaman, neyi, hangi değerden hangisine değiştirdi. */
export function ProductHistory({ productId, refresh }: { productId: string; refresh?: number }) {
  const { data, error } = useLoad(() => api<any>(`/products/${productId}/history`), [productId, refresh]);
  return <div className="card"><h3>Düzenleme geçmişi</h3><Err msg={error} />
    {data && (data.rows.length === 0 ? <div className="muted">Henüz düzenleme kaydı yok.</div> : <div className="tw"><table><thead><tr><th>Tarih</th><th>Kim</th><th>Kapsam</th><th>Değişiklik</th></tr></thead><tbody>
      {data.rows.map((r: any) => <tr key={r.id}><td className="nowrap">{dt(r.at)}</td><td>{r.actor ?? '—'}{(r.bulk || r.import) && <div className="sub">{r.import ? 'dosyadan yükleme' : 'toplu düzenleme'}</div>}</td><td>{r.target}</td>
        <td>{r.changes ? Object.entries(r.changes).map(([k, c]: any) => { const key = k.split('.').pop()!; return <div key={k}>{FIELD[key] ?? key}: <span className="sub">{show(key, c.from)}</span> → <b>{show(key, c.to)}</b></div>; }) : <span className="sub">{r.action.endsWith('created') ? 'oluşturuldu' : '—'}</span>}</td></tr>)}</tbody></table></div>)}
  </div>;
}
