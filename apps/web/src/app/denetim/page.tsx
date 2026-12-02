'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { Shell, useLoad, Err, Loading } from '@/components/ui';
import { dt } from '@/lib/format';
import { ExportButtons } from '@/components/export-buttons';

const LABEL: Record<string, string> = {
  'link.approved': 'Eşleşme onaylandı', 'link.rejected': 'Eşleşme reddedildi', 'link.invalidated': 'Eşleşme geçersiz kılındı', 'link.reassigned': 'Eşleşme değiştirildi', 'link.created': 'Eşleşme oluşturuldu', 'link.bulk_approved': 'Eşleşmeler toplu onaylandı',
  'matching.suggested': 'Otomatik eşleşme önerisi üretildi', 'discovery.dismissed': 'Yeni ürün önerisi gizlendi', 'discovery.restored': 'Yeni ürün önerisi geri alındı', 'competitor_product.created': 'Rakip ürünü eklendi', 'suggestions.imported': 'Eşleşme önerileri içe aktarıldı',
  'url.added': 'Rakip URL’si eklendi', 'url.changed': 'Rakip URL’si değiştirildi', 'url.deactivated': 'URL devre dışı bırakıldı', 'url.activated': 'URL etkinleştirildi', 'url.bulk_activated': 'URL’ler toplu etkinleştirildi', 'url.bulk_deactivated': 'URL’ler toplu devre dışı bırakıldı', 'url.check_now': 'Şimdi kontrol et', 'url.extraction_changed': 'Fiyat okuma ayarı değişti', 'urls.imported': 'URL listesi içe aktarıldı',
  'own_url.added': 'Ragyu URL’si eklendi', 'own_url.changed': 'Ragyu URL’si değiştirildi', 'own_url.activated': 'Ragyu URL’si etkinleştirildi', 'own_url.deactivated': 'Ragyu URL’si devre dışı', 'own_url.check_all': 'Ragyu fiyatları toplu kontrol edildi', 'own_url.check_now': 'Ragyu fiyatı şimdi kontrol edildi', 'own_url.price_accepted': 'Ragyu fiyat değişimi kabul edildi', 'own_url.extraction_changed': 'Ragyu fiyat okuma ayarı değişti', 'own_urls.imported': 'Ragyu URL listesi içe aktarıldı',
  'qty_override.created': 'Gramaj düzeltmesi girildi', 'qty_override.approved': 'Gramaj düzeltmesi onaylandı', 'qty_override.rejected': 'Gramaj düzeltmesi reddedildi',
  'product.created': 'Ürün eklendi', 'product.updated': 'Ürün güncellendi', 'variant.created': 'Paket eklendi', 'variant.updated': 'Paket güncellendi', 'catalog.imported': 'Katalog içe aktarıldı',
  'pricing.saved': 'Maliyet / fiyat sınırı kaydedildi', 'pricing.bulk_costs': 'Maliyetler toplu girildi',
  'price_alert_rule.created': 'Alarm kuralı eklendi', 'price_alert_rule.updated': 'Alarm kuralı değiştirildi', 'price_alert_rule.deleted': 'Alarm kuralı silindi', 'price_alert.read': 'Alarmlar okundu işaretlendi', 'alert.resolved': 'Uyarı kapatıldı',
  'note.added': 'Not eklendi', 'note.deleted': 'Not silindi', 'tags.set': 'Etiketler değişti',
  'user.created': 'Hesap açıldı', 'user.updated': 'Hesap bilgisi değişti', 'user.role_changed': 'Rol değişti', 'user.deactivated': 'Hesap devre dışı', 'user.activated': 'Hesap etkinleştirildi', 'user.password_reset': 'Şifre sıfırlandı',
  'auth.login': 'Giriş yapıldı', 'auth.login_failed': 'Hatalı giriş denemesi', 'auth.logout': 'Çıkış yapıldı', 'auth.password_changed': 'Şifre değiştirildi', 'setup.first_admin': 'İlk yönetici kuruldu', 'cli.admin_created': 'Yönetici hesabı komutla açıldı',
  'source.created': 'Rakip eklendi', 'source.updated': 'Rakip ayarı değişti', 'source.urls_activated': 'Rakibin URL’leri etkinleştirildi', 'source.adapters_assigned': 'Okuma yöntemleri atandı', 'settings.auto_passive': 'Otomatik pasife alma ayarı değişti',
  'season.history_imported': 'Geçmiş yıl verisi yüklendi', 'season.history_deleted': 'Geçmiş yıl verisi silindi',
  'table.exported': 'Tablo Excel/CSV indirildi', 'report.pdf_exported': 'Rapor PDF indirildi',
};

/** Konu başlıkları: seçilen konunun işlem önekleri (action “önek.” ile başlar). */
const CATS: [string, string][] = [
  ['link,matching,discovery,competitor_product,suggestions', 'Eşleşmeler'],
  ['url,urls,own_url,own_urls', 'URL işlemleri'],
  ['qty_override', 'Gramaj düzeltmeleri'],
  ['product,variant,catalog', 'Ürün düzenleme'],
  ['pricing', 'Maliyet ve fiyat sınırları'],
  ['price_alert_rule,price_alert,alert', 'Alarmlar ve uyarılar'],
  ['note,tags', 'Not ve etiket'],
  ['user', 'Hesap işlemleri'],
  ['auth,setup,cli', 'Giriş ve şifre'],
  ['source,settings', 'Rakipler ve ayarlar'],
  ['season', 'Mevsim verisi'],
  ['table,report', 'Dışa aktarma'],
];

const short = (v: any): string => (v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
/** Ayrıntıyı sade bir cümleye çevirir; ham kayıt “Ham kayıt” altında durur. */
function summary(a: any): string {
  const d = a.details ?? {}; const bits: string[] = [];
  if (d.username) bits.push(`Hesap: ${d.username}`);
  if (d.from !== undefined && d.to !== undefined && typeof d.from !== 'object') bits.push(`${short(d.from)} → ${short(d.to)}`);
  if (d.code) bits.push(`Kod: ${d.code}`);
  if (d.title) bits.push(short(d.title));
  if (d.url) bits.push(short(d.url));
  if (d.file) bits.push(`Dosya: ${d.file}`);
  if (d.table) bits.push(`Tablo: ${d.table}`);
  if (d.report) bits.push(`Rapor: ${d.report}`);
  if (d.count != null) bits.push(`${d.count} kayıt`);
  if (d.note) bits.push(`Not: ${d.note}`);
  if (d.changes && typeof d.changes === 'object') bits.push('Değişen: ' + Object.keys(d.changes).join(', '));
  if (d.tags) bits.push('Etiket: ' + [].concat(d.tags).join(', '));
  return bits.slice(0, 4).join(' · ');
}

const PAGE = 100;

function Inner() {
  const [cat, setCat] = useState(''); const [actor, setActor] = useState(''); const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [text, setText] = useState(''); const [limit, setLimit] = useState(PAGE);
  const filt = { category: cat, actorExact: actor, from, to, q: text };
  const meta = useLoad(() => api<{ actors: string[]; total: number }>('/audit/meta', { query: filt }), [cat, actor, from, to, text]);
  const { data, error, loading } = useLoad(() => api<any[]>('/audit', { query: { ...filt, limit } }), [cat, actor, from, to, text, limit]);
  const reset = () => { setCat(''); setActor(''); setFrom(''); setTo(''); setText(''); setLimit(PAGE); };
  const total = meta.data?.total ?? 0; const shown = data?.length ?? 0;
  const set = (fn: (v: string) => void) => (e: any) => { fn(e.target.value); setLimit(PAGE); };
  return <>
    <div className="card"><div className="row">
      <div><label>Kişi</label><select value={actor} onChange={set(setActor)}><option value="">Hepsi</option>{(meta.data?.actors ?? []).map((n) => <option key={n} value={n}>{n}</option>)}</select></div>
      <div><label>Konu</label><select value={cat} onChange={set(setCat)}><option value="">Hepsi</option>{CATS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
      <div><label>Başlangıç tarihi</label><input type="date" value={from} onChange={set(setFrom)} /></div>
      <div><label>Bitiş tarihi</label><input type="date" value={to} onChange={set(setTo)} /></div>
      <div><label>Ara (ürün kodu, URL, not…)</label><input value={text} onChange={set(setText)} /></div>
      <div style={{ alignSelf: 'flex-end' }}><button className="btn" onClick={reset}>Süzgeçleri temizle</button></div>
      <div style={{ marginLeft: 'auto', alignSelf: 'flex-end' }}><ExportButtons path="/export/audit" query={filt} /></div>
    </div></div>
    <Err msg={error} /><Loading on={loading && !data} />
    <div className="sub" style={{ margin: '8px 2px' }}>{total} kayıttan {shown} tanesi gösteriliyor. Excel/CSV, süzgece uyan tüm kayıtları (en fazla 20.000) indirir.</div>
    <div className="card tw"><table><thead><tr><th>Zaman</th><th>Kişi</th><th>İşlem</th><th>Ayrıntı</th></tr></thead><tbody>
      {(data ?? []).map((a) => <tr key={a.id}><td className="nowrap">{dt(a.at)}</td><td>{a.actor_name}</td><td>{LABEL[a.action] ?? a.action}</td>
        <td style={{ maxWidth: 520 }}>{summary(a)}<details><summary className="sub" style={{ cursor: 'pointer' }}>Ham kayıt</summary><div className="sub mono" style={{ wordBreak: 'break-all' }}>{a.action}{a.entity_id ? ` · ${a.entity_id}` : ''}<br />{JSON.stringify(a.details)}</div></details></td></tr>)}
      {data && data.length === 0 && <tr><td colSpan={4} className="muted">Bu süzgece uyan kayıt yok.</td></tr>}
    </tbody></table></div>
    {data && shown >= limit && shown < total && <div style={{ marginTop: 10 }}><button className="btn" onClick={() => setLimit(Math.min(500, limit + PAGE))}>Daha fazla göster</button>{limit >= 500 && <span className="sub"> En fazla 500 kayıt gösterilir; süzgeci daraltın veya Excel’e aktarın.</span>}</div>}
  </>;
}
export default function Page() { return <Shell title="İşlem kaydı" sub="Kim, neyi, ne zaman yaptı. Yalnızca sistem yöneticisi görür; kayıtlar silinemez."><Inner /></Shell>; }
