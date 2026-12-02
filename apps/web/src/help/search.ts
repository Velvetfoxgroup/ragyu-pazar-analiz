/**
 * Yardım arama motoru (tarayıcıda çalışır, dış hizmet kullanmaz).
 * - Türkçe karakter duyarsız: “şifre” = “sifre”, “ISI” = “ısı” = “isi”.
 * - Yazım hatasına toleranslı: “alram”, “fyat gecmisi”, “eşleşmme” gibi yazımlar bulunur.
 * - Ek duyarlı: “alarmlar”, “raporları” gibi çekimli sözcükler kök sözcükle eşleşir.
 * - Başlık, anahtar sözcük/eş anlamlı, özet, adımlar ve sık sorulanlarda arar; “Bunu mu demek istediniz?” listesi için sıralı öneri döner.
 */
import { HELP, type HelpSection } from './content';

const MAP: Record<string, string> = { ı: 'i', İ: 'i', ş: 's', Ş: 's', ğ: 'g', Ğ: 'g', ü: 'u', Ü: 'u', ö: 'o', Ö: 'o', ç: 'c', Ç: 'c', â: 'a', î: 'i', û: 'u' };
/** Küçük harfe çevirir, Türkçe karakterleri ASCII karşılığına indirir. */
export function fold(s: string): string {
  return String(s ?? '').replace(/[ıİşŞğĞüÜöÖçÇâîû]/g, (c) => MAP[c] ?? c).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}
const STOP = new Set(['ne', 'nasil', 'nedir', 'neden', 'bir', 'bu', 'su', 'mi', 'mu', 'ben', 'biz', 'icin', 'ile', 've', 'veya', 'da', 'de', 'ki', 'var', 'yok', 'olur', 'olarak', 'nerede', 'nereden', 'yapilir', 'yapabilirim', 'istiyorum', 'gorebilirim', 'nasıl']);
export function tokens(s: string): string[] {
  return fold(s).split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !STOP.has(t));
}

/** Damerau-Levenshtein (yer değiştirme dahil: “alram” ↔ “alarm” = 2 değil 1…), en fazla `max` farka kadar. */
export function editDistance(a: string, b: string, max = 2): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const n = a.length, m = b.length;
  const d: number[][] = Array.from({ length: n + 1 }, (_, i) => [i, ...Array(m).fill(0)]);
  for (let j = 0; j <= m; j++) d[0][j] = j;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[n][m];
}

/** Bir sorgu sözcüğünün bir belge sözcüğüne ne kadar uyduğu (0–1). */
export function termScore(q: string, d: string): number {
  if (q === d) return 1;
  if (q.length >= 3 && d.length >= 3 && (d.startsWith(q) || q.startsWith(d)) && Math.min(q.length, d.length) >= 3) {
    // “alarmlar” ↔ “alarm”, “ras” ↔ “rastgele”; ne kadar kısa kalırsa o kadar düşük
    const ratio = Math.min(q.length, d.length) / Math.max(q.length, d.length);
    return q.length < 4 ? 0.5 : 0.65 + 0.3 * ratio;
  }
  if (q.length >= 4) {
    const tol = q.length >= 9 ? 2 : 1;
    const dist = editDistance(q, d, tol);
    if (dist <= tol) return dist === 1 ? 0.7 : 0.55;
    // köke yakın ek almış sözcük (“eslesmme” ↔ “eslesmeler”): ilk harflerle karşılaştır
    if (d.length > q.length && editDistance(q, d.slice(0, q.length), tol) <= tol && q.length >= 5) return 0.5;
  }
  return 0;
}

interface Entry { section: HelpSection; faqIndex: number | null; title: string; snippet: string; fields: { w: number; terms: string[]; phrase: string }[] }
function field(w: number, text: string) { return { w, terms: Array.from(new Set(tokens(text))), phrase: fold(text) }; }

function buildIndex(sections: HelpSection[]): Entry[] {
  const out: Entry[] = [];
  for (const s of sections) {
    out.push({
      section: s, faqIndex: null, title: s.title, snippet: s.summary,
      fields: [field(6, s.title), ...s.keywords.map((k) => field(5, k)), field(3, s.summary), field(2, s.purpose), field(1, [...s.steps, ...s.reading].join(' ')), field(2, s.faq.map((f) => f.q).join(' '))],
    });
    s.faq.forEach((f, i) => out.push({ section: s, faqIndex: i, title: f.q, snippet: `${s.title} bölümünde`, fields: [field(6, f.q), field(2, f.a), field(1.5, s.title), ...s.keywords.slice(0, 6).map((k) => field(1, k))] }));
  }
  return out;
}
let cache: { src: HelpSection[]; idx: Entry[] } | null = null;

export interface Suggestion { sectionId: string; faqIndex: number | null; title: string; snippet: string; score: number }

/**
 * `query` için en uygun önerileri döner. Boş/çok kısa sorguda boş liste verir.
 * Her sorgu sözcüğü bir alandaki en iyi sözcükle eşleşir; alan ağırlığıyla çarpılır; tüm sözcüklerin bulunması ödüllendirilir.
 */
export function searchHelp(query: string, opts: { sections?: HelpSection[]; limit?: number } = {}): Suggestion[] {
  const sections = opts.sections ?? HELP;
  const q = tokens(query); const qPhrase = fold(query).trim();
  if (!q.length && qPhrase.length < 2) return [];
  if (!cache || cache.src !== sections) cache = { src: sections, idx: buildIndex(sections) };
  const terms = q.length ? q : [qPhrase];
  const results: Suggestion[] = [];
  for (const e of cache.idx) {
    let total = 0; let matched = 0;
    for (const t of terms) {
      let best = 0;
      for (const f of e.fields) {
        let m = 0;
        for (const d of f.terms) { const sc = termScore(t, d); if (sc > m) m = sc; if (m === 1) break; }
        if (m === 0 && t.length >= 3 && f.phrase.includes(t)) m = 0.6; // çok sözcüklü ifadenin içinde geçiyor
        if (m * f.w > best) best = m * f.w;
      }
      if (best > 0) { matched++; total += best; }
    }
    if (!matched) continue;
    // tüm sözcükler bulunmuşsa ödül, yarısından azı bulunmuşsa ceza
    const cover = matched / terms.length;
    let score = total * (0.4 + 0.6 * cover);
    if (cover === 1 && qPhrase.length >= 3) { for (const f of e.fields) { if (f.w >= 5 && f.phrase.includes(qPhrase)) { score += 4 * f.w / 6; break; } } }
    if (e.faqIndex === null) score *= 1.1; // konu başlıkları, aynı puanlı SSS’nin önüne geçsin
    if (cover < 0.5 && terms.length > 2) continue;
    results.push({ sectionId: e.section.id, faqIndex: e.faqIndex, title: e.title, snippet: e.snippet, score });
  }
  results.sort((a, b) => b.score - a.score);
  // Aynı bölümden en fazla bir konu başlığı + bir soru göster
  const seen = new Map<string, number>(); const out: Suggestion[] = [];
  for (const r of results) { const n = seen.get(r.sectionId) ?? 0; if (n >= 2) continue; seen.set(r.sectionId, n + 1); out.push(r); if (out.length >= (opts.limit ?? 6)) break; }
  const top = out[0]?.score ?? 0;
  return out.filter((r) => r.score >= Math.max(2, top * 0.25));
}
