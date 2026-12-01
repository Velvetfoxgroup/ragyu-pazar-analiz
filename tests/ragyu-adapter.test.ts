/**
 * ragyu.com.tr sayfa yapıları (canlı sayfalardan 2026-12-01'de gözlenen yapının küçültülmüş kopyaları).
 */
import { describe, it, expect } from 'vitest';
import { getAdapter, adapterKeyForHost, parseRagyuQty, pickRagyuVariant, toVariantPrice, unitPrice } from '../packages/core/src';

const offer = (price: string) => ({ '@type': 'Offer', priceCurrency: 'try', price, availability: 'InStock' });
const page = (ld: object, extra = '') => `<html><head><script type="application/ld+json">${JSON.stringify(ld)}</script></head><body>${extra}</body></html>`;
const group = (name: string, vs: [string, string, string][]) => page({ '@context': 'https://schema.org/', '@type': 'ProductGroup', productGroupID: '1', name, brand: { '@type': 'Brand', name: 'ragyu' },
  hasVariant: vs.map(([sku, label, p]) => ({ '@type': 'Product', name: `${name} - ${label}`, sku, offers: offer(p) })) });
const single = (name: string, p: string, tanim?: string) => page({ '@type': 'Product', name, sku: 'X', offers: offer(p) },
  tanim ? `<script>var d={"productVariantData":[{"id":8,"tanim":"${tanim}","tipID":3,"aktif":true}],"productAssortmentList":[]};</script>` : '');
const ex = (html: string) => getAdapter('ragyu').extract(html, {});

describe('ragyu.com.tr adaptörü', () => {
  it('alan adı ragyu adaptörüne gider', () => expect(adapterKeyForHost('www.ragyu.com.tr')).toBe('ragyu'));

  it('ProductGroup (500g + 1kg): üst düzey fiyat yok, iki varyant okunur', () => {
    const e = ex(group('Bonfile', [['PRE2023-10', '500g', '1375.00'], ['PRE2023-10K', '1kg', '2750.00']]));
    expect(e.salePrice).toBeNull(); expect(e.variants).toHaveLength(2);
    expect(e.variants!.map((v) => [v.qty, v.unit, v.price])).toEqual([['500', 'g', '1375'], ['1', 'kg', '2750']]);
  });

  it('1 kg paketli ürün için 1 kg seçeneği doğrudan alınır (ölçekleme yok)', () => {
    const e = ex(group('Bonfile', [['A', '500g', '1375.00'], ['AK', '1kg', '2750.00']]));
    const v = pickRagyuVariant(e.variants!, { qty: '1', unit: 'kg' })!;
    expect(v.price).toBe('2750');
    expect(toVariantPrice(v.price, { qty: v.qty, unit: v.unit }, { qty: '1', unit: 'kg' }).price.toString()).toBe('2750');
  });

  it('yalnızca 500g varsa fiyat kg bazına ölçeklenir', () => {
    const e = ex(group('X', [['A', '500g', '1375.00']]));
    const v = pickRagyuVariant(e.variants!, { qty: '1', unit: 'kg' })!;
    expect(toVariantPrice(v.price, { qty: v.qty, unit: v.unit }, { qty: '1', unit: 'kg' }).price.toString()).toBe('2750');
  });

  it('ölçülemeyen etiketler (Dilim/Steak) varsa okuma başarısız sayılır, tahmin yok', () => {
    const e = ex(group('Kuzu Sırt', [['A', 'Dilim', '500.00'], ['B', 'Steak', '600.00']]));
    expect(pickRagyuVariant(e.variants!, { qty: '1', unit: 'kg' })).toBeNull();
  });

  it('tek gramajlı ürün: gramaj gömülü veriden gelir, 500g fiyatı kg bazına çevrilir (yanlış yarı fiyat yazılmaz)', () => {
    const e = ex(single('Kuzu Gerdan', '500.00', '500g'));
    expect(e.salePrice).toBe('500'); expect(e.packQty).toBe('500'); expect(e.packUnit).toBe('g');
    expect(unitPrice(e.salePrice!, e.packQty!, e.packUnit!)!.value.toString()).toBe('1000');
    expect(toVariantPrice(e.salePrice!, { qty: e.packQty, unit: e.packUnit }, { qty: '1', unit: 'kg' }).price.toString()).toBe('1000');
  });

  it('aralıklı gramaj orta değerle tahmin edilir ve işaretlenir', () => {
    const e = ex(single('Antrikot', '1168.75', '400-450g'));
    expect(e.packQty).toBe('425'); expect(e.qtyApprox).toBe(true);
    expect(e.qtyRange).toEqual({ min: '400', max: '450', label: '400-450g' });
    // 1 kg'lık katalog paketi için kg fiyat aralığı: adet fiyatı / üst gramaj .. adet fiyatı / alt gramaj
    expect(toVariantPrice(e.salePrice!, { qty: '450', unit: 'g' }, { qty: '1', unit: 'kg' }).price.toString()).toBe('2597.22');
    expect(toVariantPrice(e.salePrice!, { qty: '400', unit: 'g' }, { qty: '1', unit: 'kg' }).price.toString()).toBe('2921.88');
    expect(parseRagyuQty('2-2.5kg')!.qty.toString()).toBe('2.25');
    expect(parseRagyuQty('200-250g 1 Paket 4 Adet')!.qty.toString()).toBe('225');
  });

  it('kuzu incik: "450-650gr" adet fiyatı → 550 g orta değer, ağırlık aralığı korunur', () => {
    const e = ex(single('Kuzu İncik', '735.00', '450-650gr'));
    expect(e.packQty).toBe('550'); expect(e.qtyRange).toEqual({ min: '450', max: '650', label: '450-650gr' });
    expect(toVariantPrice(e.salePrice!, { qty: e.packQty, unit: e.packUnit }, { qty: '1', unit: 'kg' }).price.toString()).toBe('1336.36');
  });

  it('gramajı olmayan ürün (reçel, sos): sayfa fiyatı paket fiyatı kalır', () => {
    const e = ex(single('Hardal', '1200.00'));
    expect(e.salePrice).toBe('1200'); expect(e.packQty).toBeNull();
  });
});

describe('ragyu.com.tr ürün görseli', () => {
  const U1 = 'https://static.ticimax.cloud/56284/uploads/urunresimleri/buyuk/a-1.jpg', U2 = 'https://static.ticimax.cloud/56284/uploads/urunresimleri/buyuk/a-2.jpg';
  it('tek ürün: JSON-LD image listesinin ilki alınır', () => {
    expect(ex(page({ '@type': 'Product', name: 'X', image: [U1, U2], offers: offer('10') })).imageUrl).toBe(U1);
  });
  it('ProductGroup: görsel üst düzey image alanından gelir', () => {
    expect(ex(page({ '@type': 'ProductGroup', name: 'X', image: [U1], hasVariant: [{ '@type': 'Product', name: 'X - 1kg', offers: offer('10') }] })).imageUrl).toBe(U1);
  });
  it('JSON-LD görseli yoksa og:image; o da yoksa null; https olmayan reddedilir', () => {
    expect(ex(page({ '@type': 'Product', name: 'X', offers: offer('10') }, '')).imageUrl).toBeNull();
    const og = `<html><head><meta property="og:image" content="${U2}"><script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'X', offers: offer('10') })}</script></head></html>`;
    expect(ex(og).imageUrl).toBe(U2);
    expect(ex(page({ '@type': 'Product', name: 'X', image: 'http://x.com/a.jpg', offers: offer('10') })).imageUrl).toBeNull();
  });
});

describe('ragyu görsel: galeri yedeği', () => {
  it('JSON-LD görseli yoksa galerinin ilk küçük resmi alınır, cdn-cgi öneki atılır', () => {
    const html = page({ '@type': 'Product', name: 'X', offers: offer('10') }, '<div class="pinchZoomThumbItem active"><img src="https://static.ticimax.cloud/cdn-cgi/image/width=0,quality=0/56284/uploads/urunresimleri/buyuk/k-1.jpg"></div>');
    expect(ex(html).imageUrl).toBe('https://static.ticimax.cloud/56284/uploads/urunresimleri/buyuk/k-1.jpg');
  });
});
