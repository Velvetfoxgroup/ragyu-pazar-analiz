import fs from 'node:fs';
import { parse as parseCsv } from 'csv-parse/sync';
import { getPool, migrate, closePool } from '../db';
import { importOwnUrls } from '../own-prices';

/**
 * Ragyu ürün sayfası adreslerini CSV'den toplu yükler (arayüzdeki "İçe / dışa aktar" ile aynı işlem).
 *   npm run own-urls:import -- veri/rakip-satici-urlleri.csv
 * Sütunlar: Product Code (veya SKU / Ürün Kodu), Seller URL (veya URL), isteğe bağlı Seller Name (ragyu.com.tr olmayan satırlar atlanır).
 */
async function main() {
  const file = process.argv[2];
  if (!file) { console.error('Kullanım: npm run own-urls:import -- <dosya.csv>'); process.exit(1); }
  const text = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
  const first = text.split('\n')[0] ?? '';
  const delimiter = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  const raw: string[][] = parseCsv(text, { delimiter, relax_column_count: true, skip_empty_lines: true });
  const norm = (x: string) => String(x ?? '').toLocaleLowerCase('tr-TR').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const head = raw[0].map(norm); const col = (n: string[]) => head.findIndex((h) => n.includes(h));
  const cCode = col(['product_code', 'urun_kodu', 'kod', 'sku']); const cUrl = col(['seller_url', 'url', 'adres', 'satici_url', 'ragyu_url']); const cSeller = col(['seller_name', 'satici', 'satici_adi']);
  if (cCode < 0 || cUrl < 0) { console.error('CSV başlıklarında Product Code ve Seller URL sütunları bulunmalı.'); process.exit(1); }
  const db = getPool(); await migrate(db);
  const org = (await db.query('SELECT id FROM organizations ORDER BY created_at LIMIT 1')).rows[0];
  if (!org) { console.error('Kurum bulunamadı; önce kurulumu tamamlayın.'); process.exit(1); }
  const out = await importOwnUrls(db, org.id, raw.slice(1).map((r) => ({ code: String(r[cCode] ?? ''), url: String(r[cUrl] ?? ''), sellerName: cSeller >= 0 ? String(r[cSeller] ?? '') : undefined })));
  console.log(`${out.total} satır: ${out.created} eklendi, ${out.skipped.length} atlandı, ${out.errors.length} hatalı.`);
  for (const e of out.errors) console.log(`  satır ${e.row}: ${e.message}`);
  await closePool();
}
main().catch((e) => { console.error(e); process.exit(1); });
