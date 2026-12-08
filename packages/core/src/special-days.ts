import { fold } from './campaigns';

/**
 * Özel gün etiketleme. Rakip kampanyasının başlığında, açıklamasında, teklif metninde, bağlantı adresinde ve afişten okunan yazıda
 * (OCR) özel gün adı aranır. Türkçe harf ve büyük-küçük harf farkı önemsenmez ("YILBAŞI", "Yilbasi", "yılbaşına özel" aynıdır).
 * Anahtarlar Mevsim ve bayram analizindeki özel gün anahtarlarıyla aynıdır (yilbasi, kurban_bayrami ...).
 */
export interface SpecialDayDef { key: string; label: string; re: RegExp }
export const SPECIAL_DAYS: SpecialDayDef[] = [
  { key: 'yilbasi', label: 'Yılbaşı', re: /yilbas|yeni\s*yil|noel|31\s*aralik/ },
  { key: 'ramazan', label: 'Ramazan ayı', re: /\bramazan|\biftar|\bsahur/ },
  { key: 'ramazan_bayrami', label: 'Ramazan Bayramı', re: /ramazan\s*bayram|seker\s*bayram/ },
  { key: 'kurban_bayrami', label: 'Kurban Bayramı', re: /\bkurban/ },
  { key: 'efsane_cuma', label: 'Efsane Cuma (Black Friday)', re: /black\s*friday|blackfriday|efsane\s*cuma|efsane\s*gunler/ },
  { key: 'sevgililer', label: 'Sevgililer Günü', re: /sevgililer|14\s*subat|valentine/ },
  { key: 'anneler', label: 'Anneler Günü', re: /\banneler/ },
  { key: 'babalar', label: 'Babalar Günü', re: /\bbabalar/ },
  { key: 'cumhuriyet', label: 'Cumhuriyet Bayramı', re: /cumhuriyet|29\s*ekim/ },
  { key: 'nisan23', label: '23 Nisan', re: /23\s*nisan|ulusal\s*egemenlik|cocuk\s*bayrami/ },
  { key: 'kadinlar', label: 'Kadınlar Günü', re: /kadinlar\s*gun|8\s*mart/ },
  { key: 'ogretmenler', label: 'Öğretmenler Günü', re: /ogretmenler/ },
];
/** Hangi bayram olduğu yazılmamış "bayram" ifadesi. Başka bir özel gün bulunduysa eklenmez. */
const GENERIC_BAYRAM = { key: 'bayram', label: 'Bayram (hangisi belirtilmemiş)' };
export const SPECIAL_DAY_LABELS: Record<string, string> = Object.fromEntries([...SPECIAL_DAYS, GENERIC_BAYRAM].map((d) => [d.key, d.label]));
const ORDER = [...SPECIAL_DAYS.map((d) => d.key), GENERIC_BAYRAM.key];

/** Verilen metinlerde geçen özel günlerin anahtarları (boşsa özel günle ilgisi yok). Saf fonksiyon. */
export function detectSpecialDays(...texts: (string | null | undefined)[]): string[] {
  const f = fold(texts.filter(Boolean).join(' · ').replace(/[-_/]+/g, ' '));
  if (!f) return [];
  const hit = new Set<string>();
  for (const d of SPECIAL_DAYS) if (d.key !== 'ramazan' && d.re.test(f)) hit.add(d.key);
  // "Ramazan Bayramı" yazısı ayrıca "Ramazan ayı" sayılmaz; yalnız "ramazan" ya da "iftar/sahur" geçiyorsa sayılır.
  const noBayram = f.replace(/ramazan\s*bayram\w*/g, ' ');
  if (SPECIAL_DAYS.find((d) => d.key === 'ramazan')!.re.test(noBayram)) hit.add('ramazan');
  if (!hit.size && /\bbayram/.test(f)) hit.add(GENERIC_BAYRAM.key);
  return ORDER.filter((k) => hit.has(k));
}

/** Kampanya satırından (veritabanı) etiketlenecek metinler. */
export function campaignSpecialDays(c: { title?: string | null; description?: string | null; offer_text?: string | null; link_url?: string | null; ocr_text?: string | null }): string[] {
  let slug = ''; try { if (c.link_url) slug = decodeURIComponent(new URL(c.link_url).pathname); } catch { /* adres okunamadı */ }
  return detectSpecialDays(c.title, c.description, c.offer_text, slug, c.ocr_text);
}
