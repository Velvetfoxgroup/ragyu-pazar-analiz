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

/** Eşleşme onaydan çıkınca (geçersiz kıl / reddet / incelemeye al / başka ürüne taşı) o eşleşmenin rakip başlığından
 *  otomatik eklenmiş site adını eski üründen geri alır. Yalnızca otomatik eklenenler (auto_site_names) silinir; elle yazılanlara dokunulmaz.
 *  Aynı ürünün başka bir onaylı eşleşmesi aynı başlığı taşıyorsa ad korunur. Geri alınan ad sayısını döndürür. */
export async function unlearnSiteName(db: Pool, competitorProductId: string, productId: string): Promise<number> {
  const cp = (await db.query('SELECT title FROM competitor_products WHERE id=$1', [competitorProductId])).rows[0];
  const key = norm((cp?.title ?? '').replace(/\s+/g, ' ').trim());
  if (!key) return 0;
  const p = (await db.query('SELECT site_names, auto_site_names FROM products WHERE id=$1', [productId])).rows[0];
  if (!p) return 0;
  const drop = (p.auto_site_names ?? []).filter((x: string) => norm(x) === key);
  if (!drop.length) return 0;
  const other = await db.query(
    `SELECT 1 FROM product_links l JOIN product_variants v ON v.id=l.variant_id JOIN competitor_products c ON c.id=l.competitor_product_id
      WHERE v.product_id=$1 AND l.status='approved' AND l.competitor_product_id<>$2 AND lower(regexp_replace(trim(c.title), '\\s+', ' ', 'g'))=$3 LIMIT 1`, [productId, competitorProductId, key]);
  if (other.rowCount) return 0;
  const keep = (a: string[]) => a.filter((x) => norm(x) !== key);
  await db.query('UPDATE products SET site_names=$2, auto_site_names=$3, updated_at=now() WHERE id=$1', [productId, keep(p.site_names ?? []), keep(p.auto_site_names ?? [])]);
  return drop.length;
}
