import type { Pool } from 'pg';
import { findMismatches } from './matching';

export const MAX_SITE_NAMES = 20;
const norm = (s: string) => s.toLocaleLowerCase('tr-TR');

/** Onaylı eşleşmelerde rakip sayfasındaki gerçek ürün adını, eşleşen Ragyu ürünlerinin "site adları" listesine ekler.
 *  Yalnızca status='approved' eşleşmeler kullanılır (önerilmiş/incelemedeki eşleşmeler yanlış adı pekiştirmesin).
 *  Mevcut adlar silinmez; aynı ad (büyük/küçük harf farksız) tekrar eklenmez; kullanıcının sildiği otomatik ad geri gelmez;
 *  ürünle belirgin çelişen (tür/kesim/işlenme) başlık eklenmez. Eklenen ürün sayısını döndürür. */
export async function learnSiteName(db: Pool, competitorProductId: string, rawTitle: string | null | undefined): Promise<number> {
  const title = (rawTitle ?? '').replace(/\s+/g, ' ').trim().slice(0, 250);
  if (!title) return 0;
  const key = norm(title);
  const { rows } = await db.query(
    `SELECT DISTINCT ON (p.id) p.id, p.name, p.brand, p.attrs, p.site_names, p.removed_site_names
       FROM product_links l JOIN product_variants v ON v.id=l.variant_id JOIN products p ON p.id=v.product_id
      WHERE l.competitor_product_id=$1 AND l.status='approved'`, [competitorProductId]);
  let added = 0;
  for (const p of rows) {
    const have: string[] = p.site_names ?? [];
    if (norm(p.name) === key || have.some((x) => norm(x) === key) || (p.removed_site_names ?? []).some((x: string) => norm(x) === key)) continue;
    if (have.length >= MAX_SITE_NAMES) continue;
    const bad = findMismatches({ title: p.name, aliases: have, brand: p.brand, attrs: p.attrs }, { title })
      .filter((m) => m.severity === 'high' && m.field !== 'Paket gramajı' && m.field !== 'Birim');
    if (bad.length) continue;
    const r = await db.query(
      `UPDATE products SET site_names = site_names || $2::text, auto_site_names = auto_site_names || $2::text, updated_at=now()
        WHERE id=$1 AND cardinality(site_names) < $3 AND NOT ($2::text = ANY(site_names))`, [p.id, title, MAX_SITE_NAMES]);
    added += r.rowCount ?? 0;
  }
  return added;
}
