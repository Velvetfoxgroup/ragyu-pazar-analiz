import { createHash } from 'node:crypto';
import * as cheerio from 'cheerio';
import type { Pool } from 'pg';
import { safeFetch, safeFetchBuffer } from './ssrf';
import { ocrAvailable, ocrBuffer, OcrUnavailableError, type OcrResult } from './ocr';
import { parseShipping, pageText, saveShipping } from './rival-status';

/**
 * Rakip kampanya toplama. Rakip sitenin ANA SAYFASINDAKİ (ve varsa "Kampanyalar" sayfasındaki) afiş/duyuruları okur.
 * Bilinen sınır: görselin İÇİNE yazılmış metin okunamaz. Başlık sırasıyla görselin alt metninden, bağlantı metninden,
 * sayfadaki yazıdan, en son bağlantı adresinden (ör. "kiyma-cesitlerinde-15-indirim") türetilir; hangisinden geldiği `textBasis` ile saklanır.
 */
export interface FoundCampaign {
  key: string; title: string; kind: 'kampanya' | 'afis'; offerText: string | null; discountPct: number | null; endsAt: string | null;
  linkUrl: string | null; imageUrl: string | null; pageUrl: string; textBasis: 'metin' | 'alt' | 'adres' | 'gorsel'; imageOnly: boolean;
}

const TR_MONTHS: Record<string, number> = { ocak: 1, subat: 2, mart: 3, nisan: 4, mayis: 5, haziran: 6, temmuz: 7, agustos: 8, eylul: 9, ekim: 10, kasim: 11, aralik: 12 };

/** Küçük harfe çevirir, Türkçe harfleri sadeleştirir (ı→i, ş→s ...). */
export function fold(s: string): string {
  return s.replace(/İ/g, 'i').toLowerCase().replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/\s+/g, ' ').trim();
}

const OFFER_RE = /(%\s?\d{1,2}\s*(?:'?\w*\s)?(?:indirim|iade|kazan|tasarruf|firsat|puan)|\d{1,2}\s?%\s*(?:indirim|iade|kazan|tasarruf|firsat)|indirim|kampanya|firsat|\d\s*al\s*\d\s*ode|1\s*alana\s*1|alana\s*\d\s*hediye|hediye|bedava|ucretsiz|katlanan|super\s*fiyat|avantajli\s*fiyat|sepette|taksit|cekilis|iade)/;
const FLAGS_PRODUCT_RE = /\d[\d.,]*\s*(tl|₺)\b|₺\s*\d/i;

/** Başlıktan indirim/teklif ifadesini çıkarır. */
export function parseOffer(text: string): { offerText: string | null; discountPct: number | null } {
  const f = fold(text);
  let m = f.match(/%\s?(\d{1,2})(?:[.,]\d)?\b/) ?? f.match(/\b(\d{1,2})\s?%/) ?? f.match(/(?:^|[\s-])(\d{1,2})\s*(?:yuzde\s*)?(?:indirim|iade)/);
  const pct = m ? Number(m[1]) : null;
  const buy = f.match(/(\d)\s*al\s*(\d)\s*ode/);
  if (buy) return { offerText: `${buy[1]} al ${buy[2]} öde`, discountPct: Math.round((1 - Number(buy[2]) / Number(buy[1])) * 100) };
  if (/1\s*alana\s*1\s*(?:hediye|bedava)/.test(f)) return { offerText: '1 alana 1 hediye', discountPct: 50 };
  if (pct !== null && pct > 0 && pct <= 90 && /indirim|iade|kazan|tasarruf|firsat|katlan|sepette|puan/.test(f)) return { offerText: `%${pct} ${/iade/.test(f) ? 'iade' : /puan/.test(f) ? 'puan' : 'indirim'}`, discountPct: /iade|puan/.test(f) ? null : pct };
  if (/ucretsiz\s*(teslimat|kargo)/.test(f)) return { offerText: 'ücretsiz teslimat', discountPct: null };
  if (/hediye/.test(f)) return { offerText: 'hediye', discountPct: null };
  if (/indirim/.test(f)) return { offerText: 'indirim', discountPct: null };
  return { offerText: null, discountPct: null };
}

/** Başlıkta/adreste geçen tarihten (ör. "5-7 Aralık", "7 Aralık'a kadar", "31.12.2026") bitiş günü. Yoksa null. */
export function parseEndDate(text: string, now: Date = new Date()): string | null {
  const f = fold(text).replace(/['’]/g, ' ').replace(/-/g, ' ');
  const pad = (n: number) => String(n).padStart(2, '0');
  const num = f.match(/\b(\d{1,2})[./](\d{1,2})[./](20\d{2})\b/);
  if (num) { const d = Number(num[1]), mo = Number(num[2]); if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12) return `${num[3]}-${pad(mo)}-${pad(d)}`; }
  const re = new RegExp(`\\b(\\d{1,2})(?:\\s+(\\d{1,2}))?\\s+(${Object.keys(TR_MONTHS).join('|')})\\b`);
  const m = f.match(re); if (!m) return null;
  const d = Number(m[2] ?? m[1]); const mo = TR_MONTHS[m[3]];
  if (d < 1 || d > 31) return null;
  let y = now.getUTCFullYear();
  // Ay çok geride kaldıysa (ör. ocakta "aralık") gelecek yıla değil önceki yıla ait sayılmaz; basitçe 6 aydan eskiyse gelecek yıl.
  const cand = Date.UTC(y, mo - 1, d); if (cand < now.getTime() - 180 * 86400_000) y += 1;
  const dt = new Date(Date.UTC(y, mo - 1, d)); if (dt.getUTCMonth() !== mo - 1) return null;
  return `${y}-${pad(mo)}-${pad(d)}`;
}

/** "kiyma-cesitlerinde-15-indirim-l-bbc4538" → "Kıyma çeşitlerinde 15 indirim" benzeri okunur başlık (Türkçe harfler adreste yoktur). */
export function titleFromSlug(href: string): string | null {
  let path: string; try { path = decodeURIComponent(new URL(href, 'http://x').pathname); } catch { return null; }
  let slug = path.split('/').filter(Boolean).pop() ?? '';
  slug = slug.replace(/\.(html?|aspx?|php)$/i, '').replace(/[-_](x|l|c|p)[-_][0-9a-z]{3,10}$/i, '').replace(/_\d+$/, '');
  const words = slug.split(/[-_]+/).filter(Boolean);
  if (words.length < 2 && !(words[0] && words[0].length > 4)) return null;
  const s = words.join(' ');
  return s.charAt(0).toLocaleUpperCase('tr-TR') + s.slice(1);
}

const clean = (s: string | undefined | null) => (s ?? '').replace(/\s+/g, ' ').trim();
const isFileName = (s: string) => /\.(jpe?g|png|gif|webp|svg)$/i.test(s) || /^[\w-]{20,}$/.test(s);
const normPath = (u: string) => { try { const x = new URL(u); return `${x.hostname.replace(/^www\./, '')}${x.pathname.replace(/\/+$/, '')}`.toLowerCase(); } catch { return u.toLowerCase(); } };
const abs = (u: string | undefined, base: string) => { if (!u || u.startsWith('data:') || u.startsWith('javascript:') || u.startsWith('#')) return null; try { return new URL(u, base).toString(); } catch { return null; } };

/** Bir sayfanın HTML'inden kampanya adaylarını çıkarır (saf fonksiyon; ağa çıkmaz). */
export function extractCampaigns(html: string, pageUrl: string, now: Date = new Date()): FoundCampaign[] {
  const $ = cheerio.load(html);
  $('script,style,noscript,template,nav,footer').remove();
  const host = (() => { try { return new URL(pageUrl).hostname.replace(/^www\./, ''); } catch { return ''; } })();
  const out = new Map<string, FoundCampaign>();
  const GENERIC_NAV = /^(tum\s)?(kampanyalar|firsatlar|indirimler|kampanyali urunler|indirimli urunler)(\s*sayfasi)?$/;
  const add = (c: Omit<FoundCampaign, 'key' | 'kind' | 'offerText' | 'discountPct' | 'endsAt'> & { keyHint: string | null }) => {
    const title = clean(c.title).slice(0, 160); if (title.length < 4) return;
    const slugTitle = c.linkUrl ? titleFromSlug(c.linkUrl) ?? '' : '';
    const offerSrc = `${title} ${slugTitle}`;
    if (GENERIC_NAV.test(fold(title))) return;               // menü bağlantısı ("Kampanyalar"), kampanyanın kendisi değil
    const { offerText, discountPct } = parseOffer(offerSrc);
    // Kampanya sayılması için somut bir teklif ifadesi (indirim, %, al-öde, hediye, ücretsiz teslimat) ya da adresinde/başlığında "kampanya" geçen bir sayfa bağlantısı gerekir.
    // Yalnızca tanıtım amaçlı görseller/afişler (kategori, logo, genel banner) artık saklanmaz.
    const named = !!c.linkUrl && /kampanya/.test(fold(offerSrc));
    if (!offerText && !named) return;
    const key = createHash('sha1').update(c.keyHint ?? fold(title)).digest('hex').slice(0, 20);
    if (out.has(key)) return;
    out.set(key, { key, title, kind: 'kampanya', offerText, discountPct, endsAt: parseEndDate(offerSrc, now), linkUrl: c.linkUrl, imageUrl: c.imageUrl, pageUrl, textBasis: c.textBasis, imageOnly: c.imageOnly });
  };

  // 1) Afişler: içinde görsel olan bağlantılar.
  $('a[href]').each((_, el) => {
    const a = $(el); const img = a.find('img').first(); if (!img.length) return;
    const link = abs(a.attr('href'), pageUrl); if (!link) return;
    let lh = ''; try { lh = new URL(link).hostname.replace(/^www\./, ''); } catch { return; }
    const p = normPath(link);
    if (p === host || p === host + '/tr' || p === host + '/') return;                   // ana sayfa/logo
    if (/-p-[0-9a-f]{6,}$/i.test(link) || FLAGS_PRODUCT_RE.test(a.text())) return;       // ürün kartı
    const alt = clean(img.attr('alt')) ; const src = abs(img.attr('data-src') || img.attr('data-lazy') || img.attr('src'), pageUrl);
    if (/logo|mic\.gif|icon/i.test(`${alt} ${img.attr('src') ?? ''}`)) return;
    const ctx = [img.attr('class'), img.attr('src'), ...a.parents().slice(0, 5).map((_, x) => `${$(x).attr('class') ?? ''} ${$(x).attr('id') ?? ''}`).get()].join(' ');
    const slugTitle = titleFromSlug(link);
    const text = clean(a.text()) || clean(a.attr('title'));
    let title = ''; let basis: FoundCampaign['textBasis'] = 'metin';
    if (alt && alt.length > 3 && !isFileName(alt)) { title = alt; basis = 'alt'; }
    else if (text.length > 3) { title = text; basis = 'metin'; }
    else if (slugTitle) { title = slugTitle; basis = 'adres'; }
    if (!title) return;
    // Teklif/kampanya ifadesi yoksa afiş alınmaz (kategori çipleri, genel bannerlar, logo vb.).
    if (!OFFER_RE.test(fold(`${title} ${slugTitle ?? ''}`)) && !/kampanya/.test(fold(link))) return;
    void ctx;
    // Başlığı bağlantı adresindeki sözcükler zenginleştirebilir (alt metin yalnız "Doğal Etler" ise adres kampanyayı söylüyorsa).
    if (!OFFER_RE.test(fold(title)) && slugTitle && OFFER_RE.test(fold(slugTitle))) { title = slugTitle; basis = 'adres'; }
    add({ title, linkUrl: link, imageUrl: src, pageUrl, textBasis: basis, imageOnly: basis === 'adres' || (basis === 'alt' && !text), keyHint: link ? normPath(link) : null });
    void lh;
  });

  // 2) Yazı duyuruları: kısa, kampanya ifadesi taşıyan metinler (üst şerit, "Haftanın ... %10 indirimli!").
  $('h1,h2,h3,h4,p,strong,b,span,li,div,a').each((_, el) => {
    const e = $(el); if (e.children().filter('h1,h2,h3,h4,p,div,ul,li').length) return;
    const text = clean(e.text()); if (text.length < 8 || text.length > 140) return;
    if (FLAGS_PRODUCT_RE.test(text)) return;
    const f = fold(text);
    if (!/(indirim|kampanya|firsat|\d\s*al\s*\d\s*ode|hediye|ucretsiz\s*(kargo|teslimat))/.test(f)) return;
    if (/^kampanyalar$/.test(f) || /abone|bulten|haberdar|uye ol|gizlilik|kosullar|sozlesme|iade ve/.test(f)) return;
    let link = e.is('a') ? abs(e.attr('href'), pageUrl) : abs(e.closest('a[href]').attr('href'), pageUrl);
    if (!link) link = nearbyLink($, e, pageUrl);
    if (!parseOffer(text).offerText) return;
    add({ title: text, linkUrl: link, imageUrl: null, pageUrl, textBasis: 'metin', imageOnly: false, keyHint: null });
  });
  return [...out.values()];
}

/** Metin bloğunun yakınındaki (en çok 3 üst kutu) ilk uygun bağlantı: ana sayfa, ürün kartı ve boş bağlantılar alınmaz. */
function nearbyLink($: cheerio.CheerioAPI, e: cheerio.Cheerio<any>, pageUrl: string): string | null {
  const host = (() => { try { return new URL(pageUrl).hostname.replace(/^www\./, ''); } catch { return ''; } })();
  let box = e;
  for (let i = 0; i < 3; i++) {
    box = box.parent(); if (!box.length || clean(box.text()).length > 500) return null;
    for (const a of box.find('a[href]').toArray()) {
      const u = abs($(a).attr('href'), pageUrl); if (!u) continue;
      const p = normPath(u); if (p === host || p === host + '/tr' || FLAGS_PRODUCT_RE.test($(a).text())) continue;
      try { if (new URL(u).hostname.replace(/^www\./, '') !== host) continue; } catch { continue; }
      return u;
    }
  }
  return null;
}

/** Sayfada "Kampanyalar" gibi bir menü bağlantısı varsa (aynı site) adresini döndürür. */
export function findCampaignPage(html: string, pageUrl: string): string | null {
  const $ = cheerio.load(html); let found: string | null = null; const host = (() => { try { return new URL(pageUrl).hostname.replace(/^www\./, ''); } catch { return ''; } })();
  $('a[href]').each((_, el) => {
    if (found) return; const a = $(el); const t = fold(clean(a.text()));
    if (!/^(kampanyalar|tum kampanyalar|firsatlar|indirimler|kampanyali urunler|indirimli urunler)$/.test(t)) return;
    const u = abs(a.attr('href'), pageUrl); if (!u) return;
    try { const x = new URL(u); if (x.hostname.replace(/^www\./, '') === host && normPath(u) !== normPath(pageUrl)) found = u; } catch { /* yoksay */ }
  });
  return found;
}

export interface CampaignDetail { title: string | null; description: string | null; offerText: string | null; discountPct: number | null; endsAt: string | null; products: { url: string; title: string }[] }
const SITE_SUFFIX = /\s*[|–—]\s*[^|–—]{2,40}$/;
/** Saf: kampanya sayfasından okunur başlık, açıklama, teklif, bitiş tarihi ve sayfadaki ürün kartları (içinde fiyat olan bağlantılar). */
export function extractCampaignDetail(html: string, pageUrl: string, now: Date = new Date()): CampaignDetail {
  const $ = cheerio.load(html);
  const meta = (n: string) => clean($(`meta[property="${n}"],meta[name="${n}"]`).first().attr('content'));
  const rawTitle = meta('og:title') || clean($('h1').first().text()) || clean($('title').first().text());
  const title = rawTitle ? clean(rawTitle.replace(SITE_SUFFIX, '')).slice(0, 160) || null : null;
  $('script,style,noscript,template,nav,footer,header').remove();
  let description: string | null = (meta('description') || meta('og:description')).slice(0, 240) || null;
  if (!description) { for (const el of $('p').toArray()) { const t = clean($(el).text()); if (t.length >= 40 && t.length <= 240 && !FLAGS_PRODUCT_RE.test(t)) { description = t; break; } } }
  const heads = $('h1,h2,h3').toArray().map((x) => clean($(x).text())).filter((t) => t.length > 3 && t.length < 140 && !FLAGS_PRODUCT_RE.test(t)).slice(0, 6).join(' ');
  const src = `${title ?? ''} ${description ?? ''} ${heads}`;
  const { offerText, discountPct } = parseOffer(src);
  const products = new Map<string, { url: string; title: string }>();
  $('a[href]').each((_, el) => {
    if (products.size >= 80) return;
    const a = $(el); const url = abs(a.attr('href'), pageUrl); if (!url) return;
    let card = a; let priced = FLAGS_PRODUCT_RE.test(a.text());
    for (let i = 0; i < 3 && !priced; i++) { card = card.parent(); if (!card.length || clean(card.text()).length > 400) break; priced = FLAGS_PRODUCT_RE.test(card.text()); }
    if (!priced) return;
    const t = clean(a.find('img').first().attr('alt')) || clean(a.attr('title')) || clean(a.text()).replace(FLAGS_PRODUCT_RE, '').trim();
    products.set(normPath(url), { url, title: t.slice(0, 120) });
  });
  return { title, description, offerText, discountPct, endsAt: parseEndDate(src, now), products: [...products.values()] };
}


export interface BannerImage { imageUrl: string; linkUrl: string | null; pageUrl: string }
/** Afiş olabilecek görseller: içinde büyük görsel olan bağlantılar (logo, ürün kartı, ana sayfa, svg/gif hariç). Saf fonksiyon. */
export function extractBannerImages(html: string, pageUrl: string): BannerImage[] {
  const $ = cheerio.load(html); $('script,style,noscript,template,nav,footer,header').remove();
  const host = (() => { try { return new URL(pageUrl).hostname.replace(/^www\./, ''); } catch { return ''; } })();
  const out = new Map<string, BannerImage>();
  $('a[href]').each((_, el) => {
    if (out.size >= 10) return;
    const a = $(el); const img = a.find('img').first(); if (!img.length) return;
    const link = abs(a.attr('href'), pageUrl);
    const src = abs(img.attr('data-src') || img.attr('data-lazy') || img.attr('src'), pageUrl); if (!src) return;
    if (/\.(svg|gif)(\?|$)/i.test(src) || /logo|icon|sprite|mic\.gif|loading|placeholder/i.test(`${src} ${img.attr('alt') ?? ''}`)) return;
    if (link) { const p = normPath(link); if (p === host || p === host + '/tr') return; if (/-p-[0-9a-f]{6,}$/i.test(link) || FLAGS_PRODUCT_RE.test(a.text())) return; }
    const w = Number(img.attr('width') ?? 0); if (w && w < 200) return;
    const ctx = [img.attr('class'), src, ...a.parents().slice(0, 5).map((_, x) => `${$(x).attr('class') ?? ''} ${$(x).attr('id') ?? ''}`).get()].join(' ');
    if (!w && !/banner|slider|slide|kampanya|campaign|promo|hero|carousel|uploads|dosyalar|editor|afis|swiper/i.test(ctx)) return;
    if (!out.has(src)) out.set(src, { imageUrl: src, linkUrl: link, pageUrl });
  });
  return [...out.values()];
}

/** OCR satırlarından kampanya başlığı: teklif içeren satır (ve varsa hemen öncesindeki kısa satır). Büyük harfli yazı düzeltilir. */
export function titleFromOcr(lines: string[]): string {
  const idx = lines.findIndex((l) => parseOffer(l).offerText);
  const pick = idx >= 0 ? [idx > 0 && lines[idx - 1].length <= 40 ? lines[idx - 1] : '', lines[idx]].filter(Boolean).join(' ') : lines.slice(0, 2).join(' ');
  let t = clean(pick).slice(0, 140);
  if (t === t.toLocaleUpperCase('tr-TR')) t = t.toLocaleLowerCase('tr-TR');
  return t.charAt(0).toLocaleUpperCase('tr-TR') + t.slice(1);
}

type BufFetcher = typeof safeFetchBuffer;
/**
 * Görsel afişleri okur (OCR), sonuç görsel adresine göre önbelleğe alınır. Teklif ifadesi taşıyanlar kampanya olur;
 * okunamayanlar (düşük güven / yazı yok / indirilemedi) kampanya sayılmaz, yalnız "okunamadı" listesine düşer.
 */
async function ocrBanners(db: Pool, s: any, images: BannerImage[], o: { bufFetcher: BufFetcher; wait: () => Promise<void>; now: Date; ocr: (b: Buffer, ext: string) => Promise<OcrResult> }): Promise<{ campaigns: FoundCampaign[]; ocrMissing: boolean }> {
  const campaigns: FoundCampaign[] = []; let fresh = 0; let ocrMissing = false;
  const cached = new Map<string, any>((await db.query(`SELECT * FROM image_ocr WHERE source_id=$1 AND image_url = ANY($2)`, [s.id, images.map((i) => i.imageUrl)])).rows.map((r: any) => [r.image_url, r]));
  const toCampaign = (img: BannerImage, text: string, pageUrl: string): FoundCampaign | null => {
    const lines = text.split('\n').map(clean).filter(Boolean);
    const { offerText, discountPct } = parseOffer(text.replace(/\n/g, ' ')); if (!offerText) return null;
    const title = titleFromOcr(lines); if (title.length < 4) return null;
    const keyHint = img.linkUrl && !/^\/?$/.test(new URL(img.linkUrl).pathname) ? normPath(img.linkUrl) : img.imageUrl;
    return { key: createHash('sha1').update(keyHint).digest('hex').slice(0, 20), title, kind: 'kampanya', offerText, discountPct, endsAt: parseEndDate(text.replace(/\n/g, ' '), o.now),
      linkUrl: img.linkUrl, imageUrl: img.imageUrl, pageUrl, textBasis: 'gorsel', imageOnly: true, description: lines.join(' · ').slice(0, 240) } as FoundCampaign;
  };
  for (const img of images) {
    const c = cached.get(img.imageUrl);
    const ageDays = c ? (o.now.getTime() - new Date(c.read_at).getTime()) / 86400000 : 0;
    const stale = c && (c.status === 'error' ? ageDays > 7 : ageDays > 30);
    if (c && !stale) {
      await db.query(`UPDATE image_ocr SET last_seen_at=now(), link_url=$3, page_url=$4 WHERE source_id=$1 AND image_url=$2`, [s.id, img.imageUrl, img.linkUrl, img.pageUrl]);
      if (c.status === 'ok' && c.text) { const f = toCampaign(img, c.text, img.pageUrl); if (f) campaigns.push(f); }
      continue;
    }
    if (fresh >= 6) continue;                                   // bir taramada en çok 6 yeni görsel okunur; kalanı sonraki taramada
    if (!(await ocrAvailable())) { ocrMissing = true; break; }
    fresh++;
    let status: 'ok' | 'low' | 'empty' | 'error' = 'error'; let text = ''; let conf = 0;
    try {
      await o.wait();
      const res = await o.bufFetcher(img.imageUrl, { timeoutMs: 15000, maxBytes: 4 * 1024 * 1024 });
      if (res.status < 400 && /^image\//i.test(res.contentType ?? '') && res.buf.length > 0) {
        const ext = /png/i.test(res.contentType ?? '') ? 'png' : /webp/i.test(res.contentType ?? '') ? 'webp' : 'jpg';
        const r = await o.ocr(res.buf, ext); status = r.status; text = r.text; conf = r.confidence;
      }
    } catch (e) { if (e instanceof OcrUnavailableError) { ocrMissing = true; break; } status = 'error'; }
    await db.query(
      `INSERT INTO image_ocr(org_id,source_id,image_url,link_url,page_url,status,text,confidence) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (source_id,image_url) DO UPDATE SET link_url=EXCLUDED.link_url, page_url=EXCLUDED.page_url, status=EXCLUDED.status, text=EXCLUDED.text, confidence=EXCLUDED.confidence, read_at=now(), last_seen_at=now()`,
      [s.org_id, s.id, img.imageUrl, img.linkUrl, img.pageUrl, status, text, conf]);
    if (status === 'ok') { const f = toCampaign(img, text, img.pageUrl); if (f) campaigns.push(f); }
  }
  return { campaigns, ocrMissing };
}

export interface ScanResult { sourceId: string; status: 'ok' | 'empty' | 'error'; pages: number; found: number; newCount: number; error?: string }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Bir rakip sitenin kampanyalarını tarar ve kaydeder. Nazik davranır: en çok 2 sayfa (ana sayfa + varsa kampanya sayfası),
 * kaynağın `min_interval_ms` aralığına uyar, mevcut güvenli çekiciyi (SSRF, boyut/süre sınırı) kullanır.
 * Sayfa yapısı bozulup hiç kampanya bulunamazsa eski kampanyalar "bitti" sayılmaz.
 */
export async function scanSourceCampaigns(db: Pool, sourceId: string, opts: { trigger?: string; fetcher?: typeof safeFetch; bufFetcher?: BufFetcher; ocr?: (b: Buffer, ext: string) => Promise<OcrResult>; skipRateWait?: boolean; now?: Date } = {}): Promise<ScanResult> {
  const fetcher = opts.fetcher ?? safeFetch; const now = opts.now ?? new Date();
  const s = (await db.query('SELECT id, org_id, domain, config, min_interval_ms FROM sources WHERE id=$1', [sourceId])).rows[0];
  if (!s) throw new Error('Kaynak bulunamadı');
  const scan = (await db.query(`INSERT INTO campaign_scans(org_id,source_id,trigger) VALUES ($1,$2,$3) RETURNING id`, [s.org_id, s.id, opts.trigger ?? 'scheduled'])).rows[0];
  const done = async (r: ScanResult) => {
    await db.query(`UPDATE campaign_scans SET finished_at=now(), status=$2, pages=$3, found=$4, new_count=$5, error=$6 WHERE id=$1`, [scan.id, r.status, r.pages, r.found, r.newCount, r.error ?? null]); return r;
  };
  const wait = async () => {
    if (opts.skipRateWait) return;
    const slot = await db.query(`UPDATE sources SET last_attempt_at = GREATEST(now(), COALESCE(last_attempt_at, 'epoch'::timestamptz) + ($2 || ' milliseconds')::interval) WHERE id=$1 RETURNING last_attempt_at, now() AS n`, [s.id, String(s.min_interval_ms)]);
    const ms = new Date(slot.rows[0].last_attempt_at).getTime() - new Date(slot.rows[0].n).getTime(); if (ms > 0) await sleep(Math.min(ms, 30000));
  };
  const extra: string[] = Array.isArray(s.config?.campaignUrls) ? s.config.campaignUrls.filter((x: unknown) => typeof x === 'string').slice(0, 2) : [];
  const home = s.config?.campaignHome ?? `https://${s.domain.replace(/^https?:\/\//, '').replace(/\/.*$/, '')}/`;
  const queue = [home, ...extra]; const seenPages = new Set<string>(); const found = new Map<string, FoundCampaign>(); let pages = 0; let lastErr: string | undefined; let discovered = false; let homeHtml: string | null = null; const banners: BannerImage[] = [];
  while (queue.length && pages < 2) {
    const url = queue.shift()!; if (seenPages.has(url)) continue; seenPages.add(url);
    await wait();
    try {
      const res = await fetcher(url, { timeoutMs: 15000, maxBytes: 3 * 1024 * 1024 });
      if (res.status >= 400) { lastErr = `${url} → HTTP ${res.status}`; continue; }
      pages++; if (homeHtml === null) homeHtml = res.body;
      for (const c of extractCampaigns(res.body, res.finalUrl, now)) if (!found.has(c.key)) found.set(c.key, c);
      for (const b of extractBannerImages(res.body, res.finalUrl)) if (!banners.some((x) => x.imageUrl === b.imageUrl)) banners.push(b);
      if (!discovered && !extra.length) { discovered = true; const cp = findCampaignPage(res.body, res.finalUrl); if (cp) queue.push(cp); }
    } catch (e: any) { lastErr = `${url} → ${e.message}`; }
  }
  if (homeHtml) { try { await saveShipping(db, s.org_id, s.id, parseShipping(pageText(homeHtml))); } catch (e: any) { console.error('[kargo]', e.message); } }
  if (pages === 0) return done({ sourceId, status: 'error', pages, found: 0, newCount: 0, error: lastErr ?? 'Sayfa okunamadı' });

  // Görsel afişleri OCR ile oku (yazısı zaten yakalanmış afişler atlanır).
  if (process.env.CAMPAIGN_OCR !== 'false') {
    try {
      const have = new Set([...found.values()].map((c) => c.imageUrl).filter(Boolean));
      const todoImgs = banners.filter((b) => !have.has(b.imageUrl) && !(b.linkUrl && [...found.values()].some((c) => c.linkUrl && normPath(c.linkUrl) === normPath(b.linkUrl!)))).slice(0, 12);
      if (todoImgs.length) {
        const r = await ocrBanners(db, s, todoImgs, { bufFetcher: opts.bufFetcher ?? safeFetchBuffer, wait, now, ocr: opts.ocr ?? ocrBuffer });
        for (const c of r.campaigns) if (!found.has(c.key)) found.set(c.key, c);
        if (r.ocrMissing) lastErr = lastErr ?? 'Görsel okuma (Tesseract) kurulu değil';
      }
    } catch (e: any) { lastErr = lastErr ?? `görsel okuma: ${e.message}`; }
  }

  const first = Number((await db.query(`SELECT count(*) n FROM campaign_scans WHERE source_id=$1 AND status IN ('ok','empty') AND id<>$2`, [s.id, scan.id])).rows[0].n) === 0;
  let newCount = 0;
  for (const c of found.values()) {
    const r = await db.query(
      `INSERT INTO campaigns(org_id,source_id,key,title,kind,offer_text,discount_pct,ends_at,link_url,image_url,page_url,text_basis,image_only,initial,description)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       ON CONFLICT (org_id,source_id,key) DO UPDATE SET title=EXCLUDED.title, kind=EXCLUDED.kind, offer_text=EXCLUDED.offer_text, discount_pct=EXCLUDED.discount_pct,
         ends_at=COALESCE(EXCLUDED.ends_at, campaigns.ends_at), link_url=EXCLUDED.link_url, image_url=COALESCE(EXCLUDED.image_url, campaigns.image_url), page_url=EXCLUDED.page_url,
         text_basis=EXCLUDED.text_basis, image_only=EXCLUDED.image_only, description=COALESCE(campaigns.description, EXCLUDED.description), last_seen_at=now(), missed_count=0, gone_at=NULL
       RETURNING (xmax = 0) AS inserted`,
      [s.org_id, s.id, c.key, c.title, c.kind, c.offerText, c.discountPct, c.endsAt, c.linkUrl, c.imageUrl, c.pageUrl, c.textBasis, c.imageOnly, first, (c as any).description ?? null]);
    if (r.rows[0].inserted && !first) newCount++;
  }
  // Görünmeyenler: art arda 2 taramada yoksa "bitti". Hiç bulunamadıysa sayfa yapısı bozulmuş olabilir; kimse bitmiş sayılmaz.
  if (found.size > 0) {
    await db.query(`UPDATE campaigns SET missed_count=missed_count+1, gone_at=CASE WHEN missed_count+1>=2 THEN now() ELSE gone_at END
                     WHERE source_id=$1 AND gone_at IS NULL AND last_seen_at < (SELECT started_at FROM campaign_scans WHERE id=$2)`, [s.id, scan.id]);
  }
  // Kampanya sayfalarını oku: açıklama, teklif, bitiş ve içindeki ürünler (en çok 4 sayfa, haftada bir; aynı hız sınırıyla).
  try { await enrichCampaigns(db, s, { fetcher, wait, now }); } catch (e: any) { lastErr = lastErr ?? `ayrıntı: ${e.message}`; }
  // Bitiş tarihi geçmiş kampanyalar da bitmiş sayılır.
  await db.query(`UPDATE campaigns SET gone_at=now() WHERE source_id=$1 AND gone_at IS NULL AND ends_at IS NOT NULL AND ends_at < (now() AT TIME ZONE 'Europe/Istanbul')::date`, [s.id]);
  return done({ sourceId, status: found.size ? 'ok' : 'empty', pages, found: found.size, newCount, error: lastErr });
}

const sameHost = (a: string, b: string) => { try { return new URL(a).hostname.replace(/^www\./, '') === new URL(b).hostname.replace(/^www\./, ''); } catch { return false; } };
async function enrichCampaigns(db: Pool, s: any, o: { fetcher: typeof safeFetch; wait: () => Promise<void>; now: Date }) {
  const todo = (await db.query(
    `SELECT id, link_url, page_url, text_basis FROM campaigns WHERE source_id=$1 AND kind='kampanya' AND gone_at IS NULL AND link_url IS NOT NULL AND link_url <> page_url
        AND (detail_fetched_at IS NULL OR detail_fetched_at < now() - interval '7 days') ORDER BY first_seen_at DESC LIMIT 4`, [s.id])).rows.filter((r: any) => sameHost(r.link_url, r.page_url));
  if (!todo.length) return;
  // Bizim eşleşmiş ürünlerimiz: bu rakipte onaylı eşleşmesi olan sayfa adresleri → Ragyu ürün adı.
  const mine = (await db.query(
    `SELECT t.url AS u1, cp.url AS u2, p.name FROM product_links l JOIN competitor_products cp ON cp.id=l.competitor_product_id JOIN product_variants v ON v.id=l.variant_id JOIN products p ON p.id=v.product_id
       LEFT JOIN tracked_urls t ON t.competitor_product_id=cp.id WHERE l.org_id=$1 AND l.status='approved' AND cp.source_id=$2`, [s.org_id, s.id])).rows;
  const byPath = new Map<string, Set<string>>();
  for (const r of mine) for (const u of [r.u1, r.u2]) if (u) { const k = normPath(u); (byPath.get(k) ?? byPath.set(k, new Set()).get(k)!).add(r.name); }
  for (const t of todo) {
    await o.wait();
    let d: CampaignDetail | null = null;
    try { const res = await o.fetcher(t.link_url, { timeoutMs: 15000, maxBytes: 3 * 1024 * 1024 }); if (res.status < 400) d = extractCampaignDetail(res.body, res.finalUrl, o.now); } catch { /* sayfa açılmadı; haftaya tekrar denenir */ }
    if (!d) { await db.query(`UPDATE campaigns SET detail_fetched_at=now() WHERE id=$1`, [t.id]); continue; }
    const names = new Set<string>(); for (const p of d.products) for (const n of byPath.get(normPath(p.url)) ?? []) names.add(n);
    // Başlık adresten türetilmişse sayfadaki başlık daha okunur olandır.
    await db.query(
      `UPDATE campaigns SET description=$2, product_count=$3, matched=$4::jsonb, detail_fetched_at=now(),
              title=CASE WHEN text_basis='adres' AND $5::text IS NOT NULL THEN $5 ELSE title END, text_basis=CASE WHEN text_basis='adres' AND $5::text IS NOT NULL THEN 'metin' ELSE text_basis END,
              offer_text=COALESCE(offer_text,$6), discount_pct=COALESCE(discount_pct,$7), ends_at=COALESCE(ends_at,$8::date)
        WHERE id=$1`, [t.id, d.description, d.products.length, JSON.stringify([...names].slice(0, 12)), d.title, d.offerText, d.discountPct, d.endsAt]);
  }
}

/** Son 22 saatte taranmamış etkin kaynakları sırayla tarar (işçi çağırır). Aralarında bekler; tek seferde en çok `limit` site. */
export async function scanDueCampaigns(db: Pool, limit = 3, gapMs = 3000): Promise<ScanResult[]> {
  const due = (await db.query(
    `SELECT s.id FROM sources s WHERE s.active AND NOT EXISTS (SELECT 1 FROM campaign_scans c WHERE c.source_id=s.id AND c.started_at > now() - interval '22 hours')
      ORDER BY (SELECT max(started_at) FROM campaign_scans c WHERE c.source_id=s.id) NULLS FIRST LIMIT $1`, [limit])).rows;
  const out: ScanResult[] = [];
  for (const d of due) { try { out.push(await scanSourceCampaigns(db, d.id)); } catch (e: any) { console.error('[kampanya]', d.id, e.message); } await sleep(gapMs); }
  return out;
}
