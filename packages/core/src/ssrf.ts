import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';

export class UrlBlockedError extends Error {}

export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (net.isIPv6(ip)) {
    const s = ip.toLowerCase();
    if (s === '::' || s === '::1') return true;
    const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    return /^f[cd]/.test(s) || /^fe[89ab]/.test(s) || s.startsWith('ff');
  }
  return true;
}

export function allowedHostsFromEnv(): string[] {
  return (process.env.SCRAPER_ALLOW_HOSTS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
}

/** Yalnızca genel internet adreslerine giden http(s) URL'lerini kabul eder. */
export function validateUrlSyntax(raw: string, allow: string[] = allowedHostsFromEnv()): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new UrlBlockedError('Geçersiz URL.'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new UrlBlockedError('Yalnızca http/https adresleri kabul edilir.');
  if (u.username || u.password) throw new UrlBlockedError('URL içinde kullanıcı bilgisi olamaz.');
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const hostPort = `${host}:${u.port || (u.protocol === 'https:' ? '443' : '80')}`;
  const allowed = allow.includes(host) || allow.includes(hostPort);
  if (allowed) return u;
  if (u.port && !['80', '443'].includes(u.port)) throw new UrlBlockedError('Yalnızca 80/443 portları kabul edilir.');
  if (net.isIP(host)) { if (isPrivateIp(host)) throw new UrlBlockedError('Yerel/dahili ağ adreslerine erişim engellendi.'); return u; }
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.lan') || !host.includes('.')) {
    throw new UrlBlockedError('Yerel/dahili ağ adreslerine erişim engellendi.');
  }
  return u;
}

function safeLookup(allow: string[]): any {
  return (hostname: string, options: any, cb: any) => {
    dns.lookup(hostname, { ...options, all: true }, (err, addrs: any) => {
      if (err) return cb(err);
      const list = Array.isArray(addrs) ? addrs : [{ address: addrs, family: 4 }];
      const bad = list.find((a: any) => isPrivateIp(a.address));
      if (bad && !allow.includes(hostname.toLowerCase())) return cb(new UrlBlockedError('Alan adı yerel/dahili bir adrese çözümleniyor; engellendi.'));
      if (options?.all) return cb(null, list);
      cb(null, list[0].address, list[0].family);
    });
  };
}

export interface FetchOpts { timeoutMs?: number; maxBytes?: number; maxRedirects?: number; allow?: string[]; userAgent?: string }
export interface FetchResult { status: number; body: string; finalUrl: string; contentType: string }

export async function safeFetch(rawUrl: string, opts: FetchOpts = {}): Promise<FetchResult> {
  const allow = opts.allow ?? allowedHostsFromEnv();
  const timeoutMs = opts.timeoutMs ?? 10000;
  const maxBytes = opts.maxBytes ?? 2 * 1024 * 1024;
  const maxRedirects = opts.maxRedirects ?? 3;
  let url = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const u = validateUrlSyntax(url, allow);
    const res = await once(u, { timeoutMs, maxBytes, allow, userAgent: opts.userAgent });
    if (res.status >= 300 && res.status < 400 && res.location) {
      url = new URL(res.location, u).toString();
      continue; // her yönlendirme yeniden doğrulanır
    }
    return { status: res.status, body: res.body, finalUrl: u.toString(), contentType: res.contentType };
  }
  throw new UrlBlockedError('Çok fazla yönlendirme.');
}

function once(u: URL, o: { timeoutMs: number; maxBytes: number; allow: string[]; userAgent?: string }) {
  return new Promise<{ status: number; body: string; location?: string; contentType: string }>((resolve, reject) => {
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(u, {
      method: 'GET', lookup: safeLookup(o.allow), timeout: o.timeoutMs,
      headers: { 'User-Agent': o.userAgent ?? 'RagyuPazarAnaliz/1.0 (+fiyat izleme)', Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'tr-TR,tr;q=0.9' },
    }, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) { res.resume(); return resolve({ status, body: '', location: String(res.headers.location), contentType: '' }); }
      const chunks: Buffer[] = []; let size = 0;
      res.on('data', (c: Buffer) => { size += c.length; if (size > o.maxBytes) { req.destroy(new Error('Yanıt boyut sınırını aştı.')); } else chunks.push(c); });
      res.on('end', () => resolve({ status, body: Buffer.concat(chunks).toString('utf8'), contentType: String(res.headers['content-type'] ?? '') }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('İstek zaman aşımına uğradı.')));
    req.on('error', reject);
    req.end();
  });
}

export interface ImageProbe { ok: boolean; reason?: string }
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
/**
 * Görsel adresini doğrular: https, genel internet, 2xx, `image/*` içerik tipi, makul boyut (varsayılan en çok 10 MB).
 * Önce HEAD denenir; bazı CDN'ler HEAD'i ya da bot görünümlü istekleri reddeder, bu yüzden tarayıcı benzeri kimlikle
 * 1 baytlık Range GET ile yeniden denenir (içerik indirilmez). Yönlendirmeler her adımda yeniden doğrulanır.
 */
export async function probeImage(rawUrl: string, opts: { timeoutMs?: number; maxBytes?: number; allow?: string[] } = {}): Promise<ImageProbe> {
  const allow = opts.allow ?? allowedHostsFromEnv(); const maxBytes = opts.maxBytes ?? 10 * 1024 * 1024; const timeoutMs = opts.timeoutMs ?? 8000;
  const attempt = async (method: 'HEAD' | 'GET'): Promise<ImageProbe> => {
    let url = rawUrl;
    try {
      for (let hop = 0; hop <= 3; hop++) {
        const u = validateUrlSyntax(url, allow);
        if (u.protocol !== 'https:') return { ok: false, reason: 'Görsel adresi https olmalı.' };
        const r = await new Promise<{ status: number; type: string; len: number | null; location?: string }>((resolve, reject) => {
          const headers: Record<string, string> = { 'User-Agent': BROWSER_UA, Accept: 'image/avif,image/webp,image/*,*/*;q=0.8', 'Accept-Language': 'tr-TR,tr;q=0.9' };
          if (method === 'GET') headers.Range = 'bytes=0-0';
          const req = https.request(u, { method, lookup: safeLookup(allow), timeout: timeoutMs, headers }, (res) => {
            res.resume();
            const range = String(res.headers['content-range'] ?? '').match(/\/(\d+)$/);
            const raw = range ? Number(range[1]) : res.headers['content-length'] !== undefined && res.statusCode !== 206 ? Number(res.headers['content-length']) : NaN;
            resolve({ status: res.statusCode ?? 0, type: String(res.headers['content-type'] ?? ''), len: Number.isFinite(raw) ? raw : null, location: res.headers.location ? String(res.headers.location) : undefined });
          });
          req.on('timeout', () => req.destroy(new Error('zaman aşımı'))); req.on('error', reject); req.end();
        });
        if (r.status >= 300 && r.status < 400 && r.location) { url = new URL(r.location, u).toString(); continue; }
        if (r.status < 200 || r.status >= 300) return { ok: false, reason: `Görsel sunucusu ${r.status} döndürdü.` };
        if (!/^image\//i.test(r.type)) return { ok: false, reason: `Görsel içerik tipi geçersiz (${r.type || 'yok'}).` };
        if (r.len !== null && (r.len <= 0 || r.len > maxBytes)) return { ok: false, reason: `Görsel boyutu uygun değil (${r.len} bayt).` };
        return { ok: true };
      }
      return { ok: false, reason: 'Çok fazla yönlendirme.' };
    } catch (e: any) { return { ok: false, reason: `Görsele erişilemedi: ${e.message ?? e}` }; }
  };
  const first = await attempt('HEAD');
  if (first.ok || /boyutu uygun değil|https olmalı/.test(first.reason ?? '')) return first;
  const second = await attempt('GET');
  return second.ok ? second : { ok: false, reason: `${second.reason} (HEAD: ${first.reason})` };
}
