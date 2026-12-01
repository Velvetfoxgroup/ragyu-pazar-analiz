/**
 * Ragyu'nun kendi sitesi (ragyu.com.tr, Ticimax). Canlı sayfa incelemesine (2026-12-01) dayanır:
 *  - Tek gramajlı ürünler JSON-LD `Product` verir. Sayfa gramajı (ör. "500g") JSON-LD'de YOKTUR, ama sayfanın
 *    içine gömülü `productVariantData` JSON'unda (`"tanim":"500g"`) bulunur.
 *  - Birden çok gramajlı ürünler (ör. 500 g ve 1 kg) JSON-LD `ProductGroup` + `hasVariant` verir; üst düzeyde `offers`
 *    YOKTUR. Önceden bu sayfalar "fiyat bulunamadı" diye hata veriyordu. Her varyantın kendi fiyatı vardır;
 *    aynı adres her iki gramaj için geçerlidir (ayrı URL yok).
 *  - JSON-LD fiyatı güncel satış (indirimli) fiyatıdır; üstü çizili eski fiyat ayrı gösterilir ve okunmaz.
 */
import * as cheerio from 'cheerio';
import Decimal from 'decimal.js';
import { Extracted, ExtractedVariant, SourceAdapter, empty, txt } from '../extract';
import { parsePrice, parseQtyFromText, toBase, Unit } from '../units';

/** "500g", "1kg", "2-2.5kg", "400-450g", "200-250g 1 Paket 4 Adet" → miktar. Aralıklarda orta değer alınır (approx=true). */
export function parseRagyuQty(label: string | null | undefined): { qty: Decimal; unit: Unit; approx: boolean; min?: Decimal; max?: Decimal } | null {
  if (!label) return null;
  const t = label.toLowerCase().replace(/ /g, ' ').replace(/,/g, '.');
  const r = t.match(/(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)\s*(kg|gr|g)\b/);
  if (r) { const min = new Decimal(r[1]), max = new Decimal(r[2]); return { qty: min.plus(max).div(2), unit: r[3] === 'kg' ? 'kg' : 'g', approx: true, min, max }; }
  const q = parseQtyFromText(label);
  return q ? { qty: q.qty, unit: q.unit, approx: false } : null;
}

const stock = (v: unknown): boolean | null => { const a = String(v ?? ''); return a ? /InStock|LimitedAvailability|PreOrder/i.test(a) : null; };
const price = (v: unknown): string | null => { const p = parsePrice(v === undefined || v === null ? null : String(v), { dotDecimal: true }); return p && p.gt(0) ? p.toString() : null; };

/** Sayfaya gömülü gramaj etiketi (tek gramajlı ürünler için): productVariantData içindeki ilk ölçü ifadesi. */
export function embeddedQtyLabel(html: string): string | null {
  const m = html.match(/"productVariantData":\[(.*?)\],"/s);
  if (!m) return null;
  for (const x of m[1].matchAll(/"tanim":"([^"]*)"/g)) if (parseRagyuQty(x[1])) return x[1];
  return null;
}

function nodes($: cheerio.CheerioAPI): any[] {
  const out: any[] = [];
  const walk = (n: any) => { if (!n || typeof n !== 'object') return; if (Array.isArray(n)) return n.forEach(walk); out.push(n); if (n['@graph']) walk(n['@graph']); };
  $('script[type="application/ld+json"]').each((_, el) => { try { walk(JSON.parse($(el).contents().text())); } catch { /* bozuk JSON-LD yok sayılır */ } });
  return out;
}
const isType = (n: any, t: string) => n && (n['@type'] === t || (Array.isArray(n['@type']) && n['@type'].includes(t)));

/** JSON-LD `image` alanı metin, liste ya da {url} nesnesi olabilir; ilk geçerli https adresi alınır. */
export function firstImage(v: unknown): string | null {
  if (!v) return null;
  if (typeof v === 'string') { const s = v.trim(); return /^https:\/\//i.test(s) ? s : null; }
  if (Array.isArray(v)) { for (const x of v) { const r = firstImage(x); if (r) return r; } return null; }
  if (typeof v === 'object') return firstImage((v as any).url ?? (v as any).contentUrl);
  return null;
}
/** Ürün görseli: önce ProductGroup/Product JSON-LD `image` (ilk görsel), yoksa varyantlar, yoksa og:image. */
function pageImage($: cheerio.CheerioAPI, prod: any): string | null {
  const fromVariants = Array.isArray(prod?.hasVariant) ? prod.hasVariant.map((x: any) => firstImage(x?.image)).find(Boolean) : null;
  // Galerinin ilk görseli (sitede sağ tık → "görsel bağlantısını kopyala" ile alınan görsel): Ticimax küçük resim adresindeki
  // /cdn-cgi/image/width=…,quality=…/ ön eki atılır, doğrudan dosya adresi kalır. Canlı sayfalarda JSON-LD'nin ilk görseliyle aynı dosyadır.
  const gal = $('.pinchZoomThumbItem img, img.pinchZoomImg').toArray().map((el) => firstImage(($(el).attr('src') ?? $(el).attr('data-src') ?? '').replace(/\/cdn-cgi\/image\/[^/]*\//, '/'))).find(Boolean);
  return firstImage(prod?.image) ?? fromVariants ?? gal ?? firstImage($('meta[property="og:image"]').attr('content')) ?? null;
}

export const ragyuAdapter: SourceAdapter = {
  key: 'ragyu', label: 'Ragyu (ragyu.com.tr, Ticimax)',
  extract(html) {
    const $ = cheerio.load(html);
    const all = nodes($);
    const group = all.find((n) => isType(n, 'ProductGroup'));
    if (group) {
      const variants: ExtractedVariant[] = [];
      for (const v of Array.isArray(group.hasVariant) ? group.hasVariant : []) {
        const o = Array.isArray(v.offers) ? v.offers[0] : v.offers; const p = price(o?.price ?? o?.lowPrice);
        if (!p) continue;
        const name = String(v.name ?? '');
        const label = name.includes(' - ') ? name.slice(name.lastIndexOf(' - ') + 3) : name;
        const q = parseRagyuQty(label);
        variants.push({ name: txt(label) ?? name, sku: v.sku ?? null, price: p, qty: q ? q.qty.toString() : null, unit: q ? q.unit : null, approx: q?.approx ?? false, inStock: stock(o?.availability), range: q?.min && q.max ? { min: q.min.toString(), max: q.max.toString(), label: txt(label) ?? label } : undefined });
      }
      const ex = empty('ragyu-group');
      ex.title = txt(group.name); ex.brand = txt(typeof group.brand === 'object' ? group.brand?.name : group.brand); ex.currency = 'TRY';
      ex.variants = variants; ex.imageUrl = pageImage($, group);
      return ex;                         // fiyat seçimi (hangi gramaj) çağıranda: varyantın paketine göre pickRagyuVariant
    }
    const prod = all.find((n) => isType(n, 'Product'));
    const ex = empty('ragyu-product');
    if (!prod) return ex;
    ex.imageUrl = pageImage($, prod);
    const o = Array.isArray(prod.offers) ? prod.offers[0] : prod.offers;
    ex.title = txt(prod.name); ex.brand = txt(typeof prod.brand === 'object' ? prod.brand?.name : prod.brand);
    ex.salePrice = price(o?.price ?? o?.lowPrice); ex.currency = 'TRY'; ex.inStock = stock(o?.availability);
    const label = embeddedQtyLabel(html);          // sayfanın tek gramajı (ör. 500g); başlıkta olmadığı için gömülü veriden
    const q = parseRagyuQty(label);
    if (q) { ex.packQty = q.qty.toString(); ex.packUnit = q.unit; ex.qtyApprox = q.approx; if (q.min && q.max) ex.qtyRange = { min: q.min.toString(), max: q.max.toString(), label: label ?? '' }; }
    return ex;
  },
};

/**
 * Çok gramajlı sayfada, ürünün paketine (ör. 1 kg) en uygun varyantı seçer: tam eşleşen gramaj varsa onu (ölçekleme yok);
 * yoksa ölçülebilir en büyük gramajı (kg başına fiyata çevrilir). Gramajı ölçülemeyen etiketler ("Dilim", "Kemikli") atlanır.
 */
export function pickRagyuVariant(variants: ExtractedVariant[], pack: { qty: Decimal.Value; unit: string }): ExtractedVariant | null {
  const want = toBase(pack.qty, pack.unit);
  const measurable = variants.filter((v) => v.qty && v.unit && toBase(v.qty, v.unit));
  if (!measurable.length) return null;
  if (want) {
    const exact = measurable.find((v) => { const b = toBase(v.qty!, v.unit!)!; return b.unit === want.unit && b.qty.eq(want.qty) && !v.approx; });
    if (exact) return exact;
  }
  const sameUnit = measurable.filter((v) => !want || toBase(v.qty!, v.unit!)!.unit === want.unit);
  const pool = sameUnit.length ? sameUnit : measurable;
  return pool.reduce((a, b) => (toBase(b.qty!, b.unit!)!.qty.gt(toBase(a.qty!, a.unit!)!.qty) ? b : a));
}
