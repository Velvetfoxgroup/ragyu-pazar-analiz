import { createHash } from 'node:crypto';
import * as cheerio from 'cheerio';
import type { Pool } from 'pg';
import { safeFetch } from './ssrf';
import { parseShipping, pageText, saveShipping } from './rival-status';

/**
 * Rakip kampanya toplama. Rakip sitenin ANA SAYFASINDAKİ (ve varsa "Kampanyalar" sayfasındaki) afiş/duyuruları okur.
 * Bilinen sınır: görselin İÇİNE yazılmış metin okunamaz. Başlık sırasıyla görselin alt metninden, bağlantı metninden,
 * sayfadaki yazıdan, en son bağlantı adresinden (ör. "kiyma-cesitlerinde-15-indirim") türetilir; hangisinden geldiği `textBasis` ile saklanır.
 */
export interface FoundCampaign {
  key: string; title: string; kind: 'kampanya' | 'afis'; offerText: string | null; discountPct: number | null; endsAt: string | null;
  linkUrl: string | null; imageUrl: string | null; pageUrl: string; textBasis: 'metin' | 'alt' | 'adres'; imageOnly: boolean;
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
const BANNER_HINT = /banner|slider|slide|kampanya|campaign|hero|carousel|promo|sayfatasarim|vitrin|duyuru|announcement/i;

/** Bir sayfanın HTML'inden kampanya adaylarını çıkarır (saf fonksiyon; ağa çıkmaz). */
export function extractCampaigns(html: string, pageUrl: string, now: Date = new Date()): FoundCampaign[] {
  const $ = cheerio.load(html);
  $('script,style,noscript,template,nav,footer').remove();
  const host = (() => { try { return new URL(pageUrl).hostname.replace(/^www\./, ''); } catch { return ''; } })();
  const out = new Map<string, FoundCampaign>();
  const add = (c: Omit<FoundCampaign, 'key' | 'kind' | 'offerText' | 'discountPct' | 'endsAt'> & { keyHint: string | null }) => {
    const title = clean(c.title).slice(0, 160); if (title.length < 4) return;
    const offerSrc = `${title} ${c.linkUrl ? titleFromSlug(c.linkUrl) ?? '' : ''}`;
    const isOffer = OFFER_RE.test(fold(offerSrc));
    const { offerText, discountPct } = parseOffer(offerSrc);
    const key = createHash('sha1').update(c.keyHint ?? fold(title)).digest('hex').slice(0, 20);
    const prev = out.get(key);
    if (prev && (prev.kind === 'kampanya' || !isOffer)) return;
    out.set(key, { key, title, kind: isOffer ? 'kampanya' : 'afis', offerText, discountPct, endsAt: parseEndDate(offerSrc, now), linkUrl: c.linkUrl, imageUrl: c.imageUrl, pageUrl, textBasis: c.textBasis, imageOnly: c.imageOnly });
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
    const offerLike = OFFER_RE.test(fold(`${title} ${slugTitle ?? ''}`));
    // Kampanya sözcüğü yoksa yalnızca afiş/slider gibi görünen görseller alınır (kategori çipleri, ürün küçük görselleri alınmaz).
    if (!offerLike && !BANNER_HINT.test(ctx)) return;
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
    const link = e.is('a') ? abs(e.attr('href'), pageUrl) : abs(e.closest('a[href]').attr('href'), pageUrl);
    add({ title: text, linkUrl: link, imageUrl: null, pageUrl, textBasis: 'metin', imageOnly: false, keyHint: null });
  });
  return [...out.values()];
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

export interface ScanResult { sourceId: string; status: 'ok' | 'empty' | 'error'; pages: number; found: number; newCount: number; error?: string }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Bir rakip sitenin kampanyalarını tarar ve kaydeder. Nazik davranır: en çok 2 sayfa (ana sayfa + varsa kampanya sayfası),
 * kaynağın `min_interval_ms` aralığına uyar, mevcut güvenli çekiciyi (SSRF, boyut/süre sınırı) kullanır.
 * Sayfa yapısı bozulup hiç kampanya bulunamazsa eski kampanyalar "bitti" sayılmaz.
 */
export async function scanSourceCampaigns(db: Pool, sourceId: string, opts: { trigger?: string; fetcher?: typeof safeFetch; skipRateWait?: boolean; now?: Date } = {}): Promise<ScanResult> {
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
  const queue = [home, ...extra]; const seenPages = new Set<string>(); const found = new Map<string, FoundCampaign>(); let pages = 0; let lastErr: string | undefined; let discovered = false; let homeHtml: string | null = null;
  while (queue.length && pages < 2) {
    const url = queue.shift()!; if (seenPages.has(url)) continue; seenPages.add(url);
    await wait();
    try {
      const res = await fetcher(url, { timeoutMs: 15000, maxBytes: 3 * 1024 * 1024 });
      if (res.status >= 400) { lastErr = `${url} → HTTP ${res.status}`; continue; }
      pages++; if (homeHtml === null) homeHtml = res.body;
      for (const c of extractCampaigns(res.body, res.finalUrl, now)) if (!found.has(c.key)) found.set(c.key, c);
      if (!discovered && !extra.length) { discovered = true; const cp = findCampaignPage(res.body, res.finalUrl); if (cp) queue.push(cp); }
    } catch (e: any) { lastErr = `${url} → ${e.message}`; }
  }
  if (homeHtml) { try { await saveShipping(db, s.org_id, s.id, parseShipping(pageText(homeHtml))); } catch (e: any) { console.error('[kargo]', e.message); } }
  if (pages === 0) return done({ sourceId, status: 'error', pages, found: 0, newCount: 0, error: lastErr ?? 'Sayfa okunamadı' });

  const first = Number((await db.query(`SELECT count(*) n FROM campaign_scans WHERE source_id=$1 AND status IN ('ok','empty') AND id<>$2`, [s.id, scan.id])).rows[0].n) === 0;
  let newCount = 0;
  for (const c of found.values()) {
    const r = await db.query(
      `INSERT INTO campaigns(org_id,source_id,key,title,kind,offer_text,discount_pct,ends_at,link_url,image_url,page_url,text_basis,image_only,initial)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT (org_id,source_id,key) DO UPDATE SET title=EXCLUDED.title, kind=EXCLUDED.kind, offer_text=EXCLUDED.offer_text, discount_pct=EXCLUDED.discount_pct,
         ends_at=COALESCE(EXCLUDED.ends_at, campaigns.ends_at), link_url=EXCLUDED.link_url, image_url=COALESCE(EXCLUDED.image_url, campaigns.image_url), page_url=EXCLUDED.page_url,
         text_basis=EXCLUDED.text_basis, image_only=EXCLUDED.image_only, last_seen_at=now(), missed_count=0, gone_at=NULL
       RETURNING (xmax = 0) AS inserted`,
      [s.org_id, s.id, c.key, c.title, c.kind, c.offerText, c.discountPct, c.endsAt, c.linkUrl, c.imageUrl, c.pageUrl, c.textBasis, c.imageOnly, first]);
    if (r.rows[0].inserted && !first) newCount++;
  }
  // Görünmeyenler: art arda 2 taramada yoksa "bitti". Hiç bulunamadıysa sayfa yapısı bozulmuş olabilir; kimse bitmiş sayılmaz.
  if (found.size > 0) {
    await db.query(`UPDATE campaigns SET missed_count=missed_count+1, gone_at=CASE WHEN missed_count+1>=2 THEN now() ELSE gone_at END
                     WHERE source_id=$1 AND gone_at IS NULL AND last_seen_at < (SELECT started_at FROM campaign_scans WHERE id=$2)`, [s.id, scan.id]);
  }
  // Bitiş tarihi geçmiş kampanyalar da bitmiş sayılır.
  await db.query(`UPDATE campaigns SET gone_at=now() WHERE source_id=$1 AND gone_at IS NULL AND ends_at IS NOT NULL AND ends_at < (now() AT TIME ZONE 'Europe/Istanbul')::date`, [s.id]);
  return done({ sourceId, status: found.size ? 'ok' : 'empty', pages, found: found.size, newCount, error: lastErr });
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
