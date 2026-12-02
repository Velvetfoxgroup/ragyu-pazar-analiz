import { Body, Controller, Get, Inject, Param, Patch, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { parse as parseCsv } from 'csv-parse/sync';
import ExcelJS from 'exceljs';
import Decimal from 'decimal.js';
import type { Pool } from 'pg';
import { annotationMaps, comparison, toXlsx, tx, UNITS, parsePrice, normalizeUnitToken, listAdapters, findMismatches, analyzePack, buildPeriods, PACK_ISSUE_LABEL, ROLE_LABELS, ROLES, POSITION_LABEL } from '@ragyu/core';
import { DB, Perm, CurrentUser, AuthUser, parse, httpErr, auditFrom } from './infra';
import { parseFilters } from './reports.controller';

const unit = z.enum(['g', 'kg', 'ml', 'l', 'adet']);
const attrs = z.object({ species: z.string().optional(), cut: z.string().optional(), processing: z.string().optional(), bone: z.enum(['kemikli', 'kemiksiz']).optional(), state: z.enum(['taze', 'donuk']).optional() }).partial();
const variantIn = z.object({ sku: z.string().trim().min(1).max(60), packQty: z.coerce.number().positive(), packUnit: unit, price: z.coerce.number().nonnegative().nullable().optional(), barcode: z.string().max(40).nullable().optional() });
const productIn = z.object({ code: z.string().trim().min(1).max(60), name: z.string().trim().min(1).max(200), category: z.string().max(80).nullable().optional(), subcategory: z.string().max(80).nullable().optional(), brand: z.string().max(80).nullable().optional(), imageUrl: z.string().url().nullable().optional().or(z.literal('')), active: z.boolean().default(true), attrs: attrs.optional(), variants: z.array(variantIn).min(1) });

// ---- Ürün düzenleme paneli (Ürünler listesindeki kalem simgesi) ----
const emptyToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const optText = (label: string, max: number) => z.preprocess(emptyToNull, z.string({ error: `${label} metin olmalı.` }).trim().max(max, `${label} en fazla ${max} karakter olabilir.`).nullable().optional());
const editVariant = z.object({
  id: z.string({ error: 'Varyant kimliği eksik.' }).uuid('Varyant kimliği geçersiz.'),
  sku: z.string({ error: 'SKU metin olmalı.' }).trim().min(1, 'SKU boş olamaz.').max(60, 'SKU en fazla 60 karakter olabilir.').optional(),
  packQty: z.preprocess((v) => (typeof v === 'string' ? Number(v.replace(',', '.')) : v), z.number({ error: 'Paket miktarı sayı olmalı.' }).positive('Paket miktarı sıfırdan büyük olmalı.').max(1_000_000, 'Paket miktarı çok büyük.')
    .refine((n) => Math.abs(n * 10_000 - Math.round(n * 10_000)) < 1e-6, 'Paket miktarı en fazla 4 ondalık basamak içerebilir.')).optional(),
  packUnit: z.enum(['g', 'kg', 'ml', 'l', 'adet'], { error: 'Birim g, kg, ml, l veya adet olmalı.' }).optional(),
  price: z.preprocess((v) => (v === '' ? null : typeof v === 'string' ? Number(v.replace(',', '.')) : v), z.number({ error: 'Fiyat sayı olmalı.' }).nonnegative('Fiyat negatif olamaz.').max(100_000_000, 'Fiyat çok büyük.').nullable()).optional(),
  barcode: optText('Barkod', 40),
  active: z.boolean({ error: 'Durum geçersiz.' }).optional(),
});
const productEdit = z.object({
  name: z.string({ error: 'Ürün adı metin olmalı.' }).trim().min(1, 'Ürün adı boş olamaz.').max(200, 'Ürün adı en fazla 200 karakter olabilir.').optional(),
  category: optText('Kategori', 80), subcategory: optText('Alt kategori', 80), brand: optText('Marka', 80),
  imageUrl: z.preprocess(emptyToNull, z.string().url('Görsel adresi geçerli bir adres olmalı (https://…).').max(2000, 'Görsel adresi çok uzun.').refine((u) => /^https?:\/\//i.test(u), 'Görsel adresi http veya https ile başlamalı.').nullable().optional()),
  active: z.boolean({ error: 'Durum geçersiz.' }).optional(),
  siteNames: z.array(z.string({ error: 'Site adı metin olmalı.' }).trim().max(250, 'Site adı en fazla 250 karakter olabilir.')).max(20, 'En fazla 20 site adı girilebilir.').optional(),
  variants: z.array(editVariant).max(50, 'Çok fazla varyant gönderildi.').optional(),
});
const bulkEditIn = z.object({
  variantIds: z.array(z.string().uuid('Seçim geçersiz.')).min(1, 'Önce en az bir ürün seçin.').max(500, 'Tek seferde en fazla 500 kayıt düzenlenebilir.'),
  dryRun: z.boolean().optional(),
  changes: z.object({
    category: optText('Kategori', 80), subcategory: optText('Alt kategori', 80), brand: optText('Marka', 80),
    active: z.boolean({ error: 'Durum geçersiz.' }).optional(),
    packQty: editVariant.shape.packQty, packUnit: editVariant.shape.packUnit,
  }, { error: 'Değişiklik bilgisi eksik.' }),
});
function parseTr<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const r = schema.safeParse(data);
  if (!r.success) throw httpErr(400, [...new Set(r.error.issues.map((i) => i.message))].join(' '), 'validation');
  return r.data;
}
const toBaseUnit = (un: string) => (un === 'g' || un === 'kg' ? 'kütle' : un === 'ml' || un === 'l' ? 'hacim' : 'adet');
const num = (x: unknown) => (x === null || x === undefined ? null : new Decimal(x as any).toString());

/** Gramaj/ad/marka değişince eşleşmelerin saklı uyuşmazlık listesini yeniden hesaplar (onay durumuna dokunmaz). */
export async function refreshLinkMismatches(c: any, orgId: string, variantIds: string[]) {
  if (!variantIds.length) return;
  const rows = (await c.query(
    `SELECT l.id, v.pack_qty, v.pack_unit, p.name, p.site_names, p.brand, p.attrs AS p_attrs, cp.title, cp.brand AS cp_brand, cp.attrs AS cp_attrs
       FROM product_links l JOIN product_variants v ON v.id=l.variant_id JOIN products p ON p.id=v.product_id JOIN competitor_products cp ON cp.id=l.competitor_product_id
      WHERE l.org_id=$1 AND l.variant_id = ANY($2)`, [orgId, variantIds])).rows;
  for (const r of rows) {
    const mm = findMismatches({ title: r.name, aliases: r.site_names, brand: r.brand, attrs: r.p_attrs, packQty: r.pack_qty, packUnit: r.pack_unit }, { title: r.title, brand: r.cp_brand, attrs: r.cp_attrs, packQty: r.cp_attrs?.pack_qty, packUnit: r.cp_attrs?.pack_unit });
    await c.query('UPDATE product_links SET mismatches=$2, updated_at=now() WHERE id=$1', [r.id, JSON.stringify(mm)]);
  }
}

/**
 * Ragyu fiyatını yazar ve geçmişe ekler. Varyantın fiyatı Ragyu sitesindeki adreslerden otomatik okunuyorsa (price_source='url')
 * katalog içe aktarma gibi toplu yollar fiyatı ezmez: dosyadaki fiyat eskimiş olabilir. Kullanıcı elle düzenlediğinde force: true verilir.
 */
export async function setOwnPrice(db: any, orgId: string, variantId: string, price: Decimal.Value | null, force = false) {
  if (price === null) return;
  const cur = (await db.query('SELECT price, price_source FROM product_variants WHERE id=$1', [variantId])).rows[0];
  if (!force && cur?.price_source === 'url') return;
  if (cur?.price !== null && cur?.price !== undefined && new Decimal(cur.price).eq(price)) return;
  await db.query(`UPDATE product_variants SET price=$2, price_source='manual', price_checked_at=NULL, updated_at=now() WHERE id=$1`, [variantId, new Decimal(price).toString()]);
  await db.query(`INSERT INTO own_price_history(org_id,variant_id,price,source) VALUES ($1,$2,$3,'manual')`, [orgId, variantId, new Decimal(price).toString()]);
}

const HEAD = ['kod', 'ad', 'kategori', 'alt_kategori', 'marka', 'gorsel_url', 'aktif', 'sku', 'paket_miktari', 'birim', 'fiyat_try', 'barkod'];
const ALIAS: Record<string, string[]> = {
  kod: ['kod', 'urun_kodu', 'urun_kod', 'code'], ad: ['ad', 'urun_adi', 'name', 'urun_ad'], kategori: ['kategori', 'category'], alt_kategori: ['alt_kategori', 'altkategori'],
  marka: ['marka', 'brand'], gorsel_url: ['gorsel_url', 'resim', 'gorsel'], aktif: ['aktif', 'durum'], sku: ['sku', 'varyant_sku'], paket_miktari: ['paket_miktari', 'gramaj', 'miktar'],
  birim: ['birim', 'paket_birimi', 'miktar_birimi'], fiyat_try: ['fiyat_try', 'fiyat', 'price', 'satis_fiyati'], barkod: ['barkod', 'gtin', 'barcode'],
};
const norm = (s: string) => String(s).toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

async function readRows(file: { buffer: Buffer; originalname: string }): Promise<Record<string, any>[]> {
  let raw: any[][];
  if (/\.xlsx$/i.test(file.originalname)) {
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(file.buffer as any);
    const ws = wb.worksheets[0];
    raw = []; ws.eachRow({ includeEmpty: false }, (row) => raw.push((row.values as any[]).slice(1).map((v) => (v && typeof v === 'object' && 'result' in v ? v.result : v && typeof v === 'object' && 'text' in v ? v.text : v))));
  } else {
    const text = file.buffer.toString('utf8').replace(/^﻿/, '');
    const delim = (text.split('\n')[0].match(/;/g)?.length ?? 0) > (text.split('\n')[0].match(/,/g)?.length ?? 0) ? ';' : ',';
    raw = parseCsv(text, { delimiter: delim, relax_column_count: true, skip_empty_lines: true });
  }
  if (!raw.length) return [];
  const headers = raw[0].map((h) => norm(String(h ?? '')));
  const map: Record<string, number> = {};
  for (const [k, aliases] of Object.entries(ALIAS)) { const i = headers.findIndex((h) => aliases.includes(h)); if (i >= 0) map[k] = i; }
  return raw.slice(1).map((r, idx) => { const o: Record<string, any> = { __row: idx + 2 }; for (const [k, i] of Object.entries(map)) o[k] = r[i] === undefined || r[i] === null ? '' : r[i]; return o; });
}

@Controller('api')
export class CatalogController {
  constructor(@Inject(DB) private db: Pool) {}

  @Get('meta')
  meta(@CurrentUser() u: AuthUser) {
    return { units: UNITS, adapters: listAdapters(), roles: ROLES.map((k) => ({ key: k, label: ROLE_LABELS[k] })), positions: POSITION_LABEL, me: u.role };
  }

  @Get('categories')
  async categories(@CurrentUser() u: AuthUser) {
    return (await this.db.query(`SELECT DISTINCT category FROM products WHERE org_id=$1 AND category IS NOT NULL AND category<>'' ORDER BY 1`, [u.orgId])).rows.map((r) => r.category);
  }

  @Get('products')
  async list(@CurrentUser() u: AuthUser, @Query() q: Record<string, string>) {
    const rep = await comparison(this.db, u.orgId, parseFilters(q));
    const ann = await annotationMaps(this.db, u.orgId, 'product', [...new Set(rep.rows.map((r) => r.productId))]);
    let rows = rep.rows.map((r) => ({ ...r, tags: ann.tags.get(r.productId) ?? [], noteCount: ann.notes.get(r.productId) ?? 0, packAnalysis: analyzePack(r.name, r.packQty, r.packUnit) }));
    if (q.tag) { const want = q.tag.split(',').map((x) => x.toLocaleLowerCase('tr-TR')); rows = rows.filter((r) => want.every((t) => r.tags.some((x) => x.toLocaleLowerCase('tr-TR') === t))); }
    if (q.packIssue === '1') rows = rows.filter((r) => r.packAnalysis.issue);
    if (q.position) { const set = new Set(q.position.split(',')); rows = rows.filter((r) => set.has(r.position.key)); }
    if (q.unmatched === '1') rows = rows.filter((r) => !r.offers.some((o) => o.linkStatus === 'approved'));
    const sort = q.sort ?? 'name'; const dir = q.dir === 'desc' ? -1 : 1;
    const key = (r: (typeof rows)[number]) => sort === 'ownUnitPrice' ? Number(r.ownUnitPrice ?? -1) : sort === 'min' ? Number(r.stats.min ?? 1e12) : sort === 'count' ? r.stats.count : sort === 'diffPct' ? Number(r.position.diffPct ?? -1e9) : r.name.toLocaleLowerCase('tr-TR');
    rows = [...rows].sort((a, b) => { const x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : 0) * dir; });
    const page = Math.max(1, Number(q.page ?? 1)); const size = Math.min(200, Math.max(1, Number(q.pageSize ?? 25)));
    return { meta: rep.meta, total: rows.length, page, pageSize: size,
      packIssueCount: rows.filter((r) => r.packAnalysis.issue).length,
      rows: rows.slice((page - 1) * size, page * size).map((r) => ({ ...r, packIssue: r.packAnalysis.issue, packIssueLabel: r.packAnalysis.issue ? PACK_ISSUE_LABEL[r.packAnalysis.issue] : null, packSuggestion: r.packAnalysis.suggestion, offers: undefined, outOfStockCount: r.offers.filter((o) => o.eligible && o.inStock === false).length, discountCount: r.offers.filter((o) => o.eligible && !!o.listPrice && Number(o.listPrice) > Number(o.salePrice ?? 0)).length, offerCount: r.offers.length, eligibleCount: r.stats.count, pendingCount: r.offers.filter((o) => o.linkStatus !== 'approved').length })) };
  }

  @Get('products/:id')
  async detail(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const p = (await this.db.query('SELECT * FROM products WHERE id=$1 AND org_id=$2', [id, u.orgId])).rows[0];
    if (!p) throw httpErr(404, 'Ürün bulunamadı.', 'not_found');
    const variants = (await this.db.query('SELECT * FROM product_variants WHERE product_id=$1 ORDER BY pack_qty', [id])).rows;
    const out = [];
    for (const v of variants) {
      const rep = await comparison(this.db, u.orgId, { variantId: v.id, stock: 'all' });
      const row = rep.rows[0];
      const urls = (await this.db.query(
        `SELECT t.*, s.name AS source_name, l.id AS link_id, l.status AS link_status,
                (SELECT json_agg(q ORDER BY q.created_at DESC) FROM (SELECT o.id, o.pack_qty, o.pack_unit, o.status, o.reason, o.valid_from, o.valid_to, o.created_at, cu.display_name AS created_by_name, au.display_name AS approved_by_name
                    FROM qty_overrides o LEFT JOIN users cu ON cu.id=o.created_by LEFT JOIN users au ON au.id=o.approved_by WHERE o.tracked_url_id=t.id) q) AS overrides
           FROM tracked_urls t JOIN sources s ON s.id=t.source_id
           JOIN product_links l ON l.competitor_product_id=t.competitor_product_id AND l.variant_id=$1 WHERE t.org_id=$2 ORDER BY t.active DESC, t.created_at DESC`, [v.id, u.orgId])).rows;
      const history = (await this.db.query(
        `SELECT o.id, o.observed_at, o.sale_price, o.unit_price, o.in_stock, o.quality, o.quality_reasons, o.url, o.scrape_run_id, o.tracked_url_id, o.pack_qty, o.pack_unit, o.qty_source, s.name AS source_name, cp.id AS competitor_product_id
           FROM price_observations o JOIN competitor_products cp ON cp.id=o.competitor_product_id JOIN sources s ON s.id=cp.source_id
          WHERE o.competitor_product_id IN (SELECT competitor_product_id FROM product_links WHERE variant_id=$1 AND status<>'rejected') ORDER BY o.observed_at DESC LIMIT 400`, [v.id])).rows;
      const own = (await this.db.query('SELECT price, valid_from, source FROM own_price_history WHERE variant_id=$1 ORDER BY valid_from DESC LIMIT 100', [v.id])).rows;
      const ownUrls = (await this.db.query('SELECT * FROM own_urls WHERE variant_id=$1 AND org_id=$2 ORDER BY active DESC, created_at', [v.id, u.orgId])).rows;
      out.push({ variant: v, comparison: row, urls, history, ownHistory: own, ownUrls });
    }
    return { product: p, variants: out };
  }

  /**
   * Bir varyantın fiyat / stok / indirim zaman çizgisi (rakip bazında). Yalnızca güvenilir gözlemler; değişmeyen ardışık noktalar
   * sıkıştırılır. `days=0` tüm geçmiş. Olaylar price_events tablosundan gelir (kampanya ve stoksuz dönemler olaylardan türetilir).
   */
  @Get('variants/:variantId/timeline')
  async timeline(@CurrentUser() u: AuthUser, @Param('variantId') variantId: string, @Query('days') daysQ?: string) {
    const v = (await this.db.query('SELECT 1 FROM product_variants WHERE id=$1 AND org_id=$2', [variantId, u.orgId])).rows[0];
    if (!v) throw httpErr(404, 'Paket bulunamadı.', 'not_found');
    const days = [0, 30, 90, 180, 365].includes(Number(daysQ)) ? Number(daysQ) : 90;
    const since = days ? new Date(Date.now() - days * 86400_000) : new Date(0);
    const links = `SELECT competitor_product_id FROM product_links WHERE variant_id=$1 AND org_id=$2 AND status IN ('approved','review','suggested')`;
    const obs = (await this.db.query(
      `SELECT o.competitor_product_id AS cp_id, o.tracked_url_id, o.observed_at, o.sale_price, o.unit_price, o.base_unit, o.list_price, o.discount_pct, o.in_stock, s.name AS source_name, cp.title
         FROM price_observations o JOIN competitor_products cp ON cp.id=o.competitor_product_id JOIN sources s ON s.id=cp.source_id
        WHERE o.competitor_product_id IN (${links}) AND o.quality='ok' AND o.observed_at >= $3 ORDER BY o.competitor_product_id, o.observed_at LIMIT 20000`, [variantId, u.orgId, since])).rows;
    const series = new Map<string, any>();
    for (const o of obs) {
      let sr = series.get(o.cp_id); if (!sr) series.set(o.cp_id, sr = { id: o.cp_id, name: o.source_name, title: o.title, points: [] as any[] });
      const last = sr.points[sr.points.length - 1];
      const pt = { t: new Date(o.observed_at).getTime(), sale: o.sale_price, unit: o.unit_price, per: o.base_unit === 'ml' ? 'l' : 'kg', list: o.list_price, discountPct: o.discount_pct, inStock: o.in_stock, trackedUrlId: o.tracked_url_id };
      if (!last || last.sale !== pt.sale || last.unit !== pt.unit || last.list !== pt.list || last.inStock !== pt.inStock) sr.points.push(pt); else last.lastSeen = pt.t;
    }
    // aynı satıcının birden çok ürün kaydı varsa ürün adıyla ayırt edilir
    const names = new Map<string, number>(); for (const sr of series.values()) names.set(sr.name, (names.get(sr.name) ?? 0) + 1);
    for (const sr of series.values()) if ((names.get(sr.name) ?? 0) > 1) sr.name = `${sr.name} · ${String(sr.title ?? '').slice(0, 30)}`;
    const ev = (await this.db.query(
      `SELECT e.*, s.name AS source_name FROM price_events e JOIN competitor_products cp ON cp.id=e.competitor_product_id JOIN sources s ON s.id=cp.source_id
        WHERE e.competitor_product_id IN (${links}) ORDER BY e.occurred_at, e.id`, [variantId, u.orgId])).rows;
    const evs = ev.map((e) => ({ trackedUrlId: e.tracked_url_id, type: e.event_type, occurredAt: new Date(e.occurred_at).toISOString(), discountPct: e.discount_pct, listPrice: e.list_price, newPrice: e.new_price, campaign: e.campaign }));
    const periods = buildPeriods(evs);
    const urlSource = new Map(ev.map((e) => [e.tracked_url_id, e.source_name]));
    const cutoff = since.getTime();
    const label = (p: any) => ({ ...p, sourceName: urlSource.get(p.trackedUrlId) ?? '' });
    return {
      days, series: [...series.values()],
      periods: { campaigns: periods.campaigns.filter((p) => !p.end || new Date(p.end).getTime() >= cutoff).map(label), stockouts: periods.stockouts.filter((p) => !p.end || new Date(p.end).getTime() >= cutoff).map(label) },
      events: ev.filter((e) => !e.is_initial && new Date(e.occurred_at).getTime() >= cutoff).slice(-200).reverse().map((e) => ({ id: e.id, type: e.event_type, at: e.occurred_at, sourceName: e.source_name, oldPrice: e.old_price, newPrice: e.new_price, changePct: e.change_pct, discountPct: e.discount_pct, oldDiscountPct: e.old_discount_pct, listPrice: e.list_price })),
    };
  }

  @Perm('catalog:write') @Post('products')
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(productIn, body);
    const id = await tx(this.db, async (c) => {
      const dup = await c.query('SELECT 1 FROM products WHERE org_id=$1 AND lower(code)=lower($2)', [u.orgId, b.code]);
      if (dup.rowCount) throw httpErr(409, 'Bu ürün kodu zaten var.', 'duplicate');
      const p = (await c.query(`INSERT INTO products(org_id,code,name,category,subcategory,brand,image_url,active,attrs) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [u.orgId, b.code, b.name, b.category ?? null, b.subcategory ?? null, b.brand ?? null, b.imageUrl || null, b.active, JSON.stringify(b.attrs ?? {})])).rows[0];
      for (const v of b.variants) {
        const r = await c.query(`INSERT INTO product_variants(org_id,product_id,sku,pack_qty,pack_unit,barcode) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [u.orgId, p.id, v.sku, v.packQty, v.packUnit, v.barcode ?? null]);
        if (v.price !== undefined && v.price !== null) await setOwnPrice(c, u.orgId, r.rows[0].id, v.price);
      }
      return p.id;
    });
    await auditFrom(this.db, u, 'product.created', 'product', id, { code: b.code });
    return { id };
  }

  /** Düzenleme panelinin verisi: ürün + tüm varyantları (karşılaştırma hesaplamadan, hafif). */
  @Perm('catalog:write') @Get('products/:id/edit')
  async editData(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const p = (await this.db.query('SELECT id, code, name, site_names, auto_site_names, category, subcategory, brand, image_url, active FROM products WHERE id=$1 AND org_id=$2', [id, u.orgId])).rows[0];
    if (!p) throw httpErr(404, 'Ürün bulunamadı.', 'not_found');
    const variants = (await this.db.query('SELECT id, sku, pack_qty, pack_unit, price, barcode, active FROM product_variants WHERE product_id=$1 ORDER BY pack_qty, sku', [id])).rows;
    return { product: p, variants: variants.map((v) => ({ ...v, pack: analyzePack(p.name, v.pack_qty, v.pack_unit) })) };
  }


  /** Toplu düzenleme: seçili varyantların ürünlerine kategori/marka/durum, seçili varyantlara gramaj uygular. dryRun=true yalnızca etkiyi hesaplar. */
  @Perm('catalog:write') @Post('products/bulk-edit')
  async bulkEdit(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parseTr(bulkEditIn, body);
    const ch = b.changes; const has = (k: string) => !!body && typeof (body as any).changes === 'object' && k in (body as any).changes;
    const prodChange = (['category', 'subcategory', 'brand'] as const).filter(has); const wantActive = ch.active !== undefined;
    const wantPack = ch.packQty !== undefined || ch.packUnit !== undefined;
    if (!prodChange.length && !wantActive && !wantPack) throw httpErr(400, 'Uygulanacak bir değişiklik seçilmedi.', 'validation');
    if ((ch.packQty === undefined) !== (ch.packUnit === undefined)) throw httpErr(400, 'Gramaj için paket miktarı ve birim birlikte seçilmeli.', 'validation');
    const ids = [...new Set(b.variantIds)];
    const out = await tx(this.db, async (c) => {
      const vs = (await c.query(`SELECT v.*, p.name AS p_name FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.org_id=$1 AND v.id = ANY($2) ORDER BY p.name, v.sku FOR UPDATE OF v`, [u.orgId, ids])).rows;
      if (vs.length !== ids.length) throw httpErr(404, 'Seçilen kayıtların bir kısmı bulunamadı.', 'not_found');
      const pids = [...new Set(vs.map((v) => v.product_id))];
      const ps = (await c.query('SELECT * FROM products WHERE org_id=$1 AND id = ANY($2) FOR UPDATE', [u.orgId, pids])).rows;
      type Diff = Record<string, { from: unknown; to: unknown }>;
      const pChanges = new Map<string, Diff>();
      for (const p of ps) {
        const m: Diff = {};
        for (const k of prodChange) if ((p[k] ?? null) !== (ch[k] ?? null)) m[k] = { from: p[k] ?? null, to: ch[k] ?? null };
        if (wantActive && p.active !== ch.active) m.active = { from: p.active, to: ch.active };
        if (Object.keys(m).length) pChanges.set(p.id, m);
      }
      const vChanges = new Map<string, Diff>(); const warnings: string[] = [];
      if (wantPack) for (const v of vs) {
        const m: Diff = {};
        if (!new Decimal(v.pack_qty).eq(ch.packQty!)) m.pack_qty = { from: num(v.pack_qty), to: new Decimal(ch.packQty!).toString() };
        if (v.pack_unit !== ch.packUnit) m.pack_unit = { from: v.pack_unit, to: ch.packUnit };
        if (Object.keys(m).length) { vChanges.set(v.id, m); if (toBaseUnit(v.pack_unit) !== toBaseUnit(ch.packUnit!)) warnings.push(`${v.sku}: birim türü değişiyor; farklı türdeki rakip teklifler TL/kg kıyasına girmez.`); }
      }
      const vIds = [...vChanges.keys()];
      const links = vIds.length ? (await c.query(`SELECT count(*)::int AS n, count(*) FILTER (WHERE status='approved')::int AS approved FROM product_links WHERE org_id=$1 AND variant_id = ANY($2) AND status IN ('approved','review','suggested')`, [u.orgId, vIds])).rows[0] : { n: 0, approved: 0 };
      const changedVariantIds = new Set([...vChanges.keys(), ...vs.filter((v) => pChanges.has(v.product_id)).map((v) => v.id)]);
      const summary = { selectedVariants: vs.length, products: pids.length, productsChanged: pChanges.size, variantsChanged: vChanges.size, unchanged: vs.length - changedVariantIds.size, affectedLinks: links.n, affectedApprovedLinks: links.approved, warnings,
        sample: vs.slice(0, 8).map((v) => ({ name: v.p_name, sku: v.sku, packFrom: `${Number(v.pack_qty)} ${v.pack_unit}`, packTo: vChanges.has(v.id) ? `${Number(ch.packQty ?? v.pack_qty)} ${ch.packUnit ?? v.pack_unit}` : null })) };
      if (b.dryRun) return { ...summary, applied: false as const };
      for (const [pid, m] of pChanges) {
        const cols = Object.keys(m);
        await c.query(`UPDATE products SET ${cols.map((col, i) => `${col}=$${i + 3}`).join(', ')}, updated_at=now() WHERE id=$1 AND org_id=$2`, [pid, u.orgId, ...cols.map((col) => m[col].to)]);
      }
      for (const [vid, m] of vChanges) {
        const cols = Object.keys(m);
        await c.query(`UPDATE product_variants SET ${cols.map((col, i) => `${col}=$${i + 2}`).join(', ')}, updated_at=now() WHERE id=$1`, [vid, ...cols.map((col) => m[col].to)]);
      }
      await refreshLinkMismatches(c, u.orgId, vIds);
      return { ...summary, applied: true as const, pChanges, vChanges };
    });
    if (!out.applied) return out;
    const { pChanges, vChanges, ...res } = out;
    // Her ürün ve varyant için ayrı denetim kaydı.
    for (const [pid, m] of pChanges) await auditFrom(this.db, u, 'product.updated', 'product', pid, { bulk: true, changes: m });
    for (const [vid, m] of vChanges) await auditFrom(this.db, u, 'variant.updated', 'variant', vid, { bulk: true, changes: m });
    return res;
  }


  /** Ürün ve paketlerinin düzenleme geçmişi (denetim kaydından). */
  @Perm('catalog:write') @Get('products/:id/history')
  async history(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const p = (await this.db.query('SELECT 1 FROM products WHERE id=$1 AND org_id=$2', [id, u.orgId])).rows[0];
    if (!p) throw httpErr(404, 'Ürün bulunamadı.', 'not_found');
    const vids = (await this.db.query('SELECT id FROM product_variants WHERE product_id=$1', [id])).rows.map((r) => r.id);
    const rows = (await this.db.query(
      `SELECT id, actor_name, action, entity_type, entity_id, details, at FROM audit_log WHERE org_id=$1 AND ((entity_type='product' AND entity_id=$2) OR (entity_type='variant' AND entity_id = ANY($3))) AND action IN ('product.created','product.updated','variant.created','variant.updated') ORDER BY at DESC, id DESC LIMIT 200`,
      [u.orgId, id, vids])).rows;
    const skus = new Map((await this.db.query('SELECT id, sku FROM product_variants WHERE product_id=$1', [id])).rows.map((r) => [r.id, r.sku]));
    return { rows: rows.map((r) => ({ id: r.id, at: r.at, actor: r.actor_name, action: r.action, bulk: !!r.details?.bulk, import: !!r.details?.import, target: r.entity_type === 'variant' ? `Paket ${skus.get(r.entity_id) ?? ''}`.trim() : 'Ürün', changes: r.details?.changes ?? null })) };
  }

  /**
   * Excel/CSV ile toplu gramaj güncelleme. Varsayılan olarak yalnızca ÖNİZLEME döner; `apply=1` ile aynı dosya yüklenince uygulanır.
   * Sütunlar: sku (veya barkod), paket_miktari (gramaj), birim.
   */
  @Perm('catalog:write') @Post('catalog/pack-import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  async packImport(@CurrentUser() u: AuthUser, @UploadedFile() file: any, @Query('apply') apply?: string) {
    if (!file) throw httpErr(400, 'Dosya yüklenmedi.', 'no_file');
    let rows: Record<string, any>[];
    try { rows = await readRows(file); } catch (e: any) { throw httpErr(400, `Dosya okunamadı: ${e.message}`, 'bad_file'); }
    if (!rows.length) throw httpErr(400, 'Dosyada veri satırı yok. Sütunlar: sku, paket_miktari, birim.', 'empty');
    if (rows.length > 2000) throw httpErr(400, 'Tek dosyada en fazla 2000 satır yüklenebilir.', 'too_many');
    if (!rows.some((r) => r.paket_miktari !== undefined) ) throw httpErr(400, 'Dosyada gramaj sütunu bulunamadı (paket_miktari veya gramaj).', 'no_column');
    const doApply = apply === '1';
    type Out = { row: number; sku: string; name?: string; from?: string; to?: string; status: 'degisecek' | 'ayni' | 'hata'; message?: string };
    const out: Out[] = []; const plan: { id: string; sku: string; qty: Decimal; unit: string; from: any }[] = []; const seen = new Set<string>();
    const result = await tx(this.db, async (c) => {
      for (const r of rows) {
        const key = String(r.sku ?? '').trim(); const bc = String(r.barkod ?? '').trim();
        const o: Out = { row: r.__row, sku: key || bc, status: 'hata' };
        try {
          if (!key && !bc) throw new Error('SKU veya barkod boş.');
          const v = (await c.query(`SELECT v.*, p.name FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.org_id=$1 AND (($2<>'' AND lower(v.sku)=lower($2)) OR ($2='' AND $3<>'' AND v.barcode=$3)) LIMIT 2`, [u.orgId, key, bc])).rows;
          if (!v.length) throw new Error('Bu SKU/barkod katalogda bulunamadı.');
          if (seen.has(v[0].id)) throw new Error('Bu paket dosyada birden fazla satırda var.');
          seen.add(v[0].id); o.name = v[0].name; o.sku = v[0].sku;
          const rawQ = String(r.paket_miktari ?? '').trim(); if (!rawQ) throw new Error('Paket miktarı boş.');
          if (/-/.test(rawQ)) throw new Error(`Paket miktarı geçersiz: "${rawQ}"`);
          const q = parsePrice(typeof r.paket_miktari === 'number' ? r.paket_miktari : rawQ, { dotDecimal: true });
          if (!q || q.lte(0)) throw new Error(`Paket miktarı geçersiz: "${rawQ}"`);
          if (q.mul(10000).minus(q.mul(10000).round()).abs().gt(1e-6) || q.gt(1_000_000)) throw new Error(`Paket miktarı kabul edilemez: "${rawQ}"`);
          const un = String(r.birim ?? '').trim() ? normalizeUnitToken(String(r.birim)) : null;
          if (!un) throw new Error('Birim boş veya tanınmıyor (g, kg, ml, l, adet).');
          o.from = `${Number(v[0].pack_qty)} ${v[0].pack_unit}`; o.to = `${q.toNumber()} ${un}`;
          if (new Decimal(v[0].pack_qty).eq(q) && v[0].pack_unit === un) { o.status = 'ayni'; }
          else { o.status = 'degisecek'; plan.push({ id: v[0].id, sku: v[0].sku, qty: q, unit: un, from: v[0] }); }
        } catch (e: any) { o.status = 'hata'; o.message = e.message; }
        out.push(o);
      }
      const counts = { total: rows.length, willChange: plan.length, same: out.filter((x) => x.status === 'ayni').length, errors: out.filter((x) => x.status === 'hata').length };
      let links = 0;
      if (plan.length) links = (await c.query(`SELECT count(*)::int AS n FROM product_links WHERE org_id=$1 AND variant_id = ANY($2) AND status IN ('approved','review','suggested')`, [u.orgId, plan.map((x) => x.id)])).rows[0].n;
      if (doApply) {
        if (counts.errors) throw httpErr(400, `${counts.errors} satırda hata var; hataları düzeltip dosyayı yeniden yükleyin. Hiçbir değişiklik uygulanmadı.`, 'has_errors');
        for (const x of plan) await c.query('UPDATE product_variants SET pack_qty=$2, pack_unit=$3, updated_at=now() WHERE id=$1', [x.id, x.qty.toString(), x.unit]);
        await refreshLinkMismatches(c, u.orgId, plan.map((x) => x.id));
      }
      return { ...counts, affectedLinks: links };
    });
    if (doApply) for (const x of plan) await auditFrom(this.db, u, 'variant.updated', 'variant', x.id, { import: true, file: file.originalname, changes: { pack_qty: { from: num(x.from.pack_qty), to: x.qty.toString() }, pack_unit: { from: x.from.pack_unit, to: x.unit } } });
    return { applied: doApply, ...result, rows: out.slice(0, 500), truncated: out.length > 500 };
  }

  /** Ürün (ve isteğe bağlı varyantları) tek işlemde günceller. Gönderilmeyen alan değişmez; boş kategori/marka/barkod/görsel alanı temizler. */
  @Perm('catalog:write') @Patch('products/:id')
  async update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const b = parseTr(productEdit, body);
    const has = (k: string) => !!body && typeof body === 'object' && k in (body as any);
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    const warnings: string[] = [];
    await tx(this.db, async (c) => {
      const cur = (await c.query('SELECT * FROM products WHERE id=$1 AND org_id=$2 FOR UPDATE', [id, u.orgId])).rows[0];
      if (!cur) throw httpErr(404, 'Ürün bulunamadı.', 'not_found');
      const next: Record<string, any> = {};
      if (b.name !== undefined) next.name = b.name;
      for (const [k, col] of [['category', 'category'], ['subcategory', 'subcategory'], ['brand', 'brand'], ['imageUrl', 'image_url']] as const) if (has(k)) next[col] = (b as any)[k] ?? null;
      if (b.active !== undefined) next.active = b.active;
      if (b.siteNames !== undefined) {
        const seen = new Set<string>(); const names = b.siteNames.map((x) => x.replace(/\s+/g, ' ').trim()).filter((x) => x && !seen.has(x.toLocaleLowerCase('tr-TR')) && seen.add(x.toLocaleLowerCase('tr-TR')));
        if (JSON.stringify(names) !== JSON.stringify(cur.site_names ?? [])) {
          // Otomatik eklenen bir ad kullanıcı tarafından silindiyse "silinenler"e alınır (bir daha otomatik eklenmez); elle geri yazılırsa listeden çıkar.
          const keys = new Set(names.map((x) => x.toLocaleLowerCase('tr-TR')));
          const auto = (cur.auto_site_names ?? []).filter((x: string) => keys.has(x.toLocaleLowerCase('tr-TR')));
          const dropped = (cur.auto_site_names ?? []).filter((x: string) => !keys.has(x.toLocaleLowerCase('tr-TR')));
          const removed = [...(cur.removed_site_names ?? []).filter((x: string) => !keys.has(x.toLocaleLowerCase('tr-TR'))), ...dropped];
          changes['urun.site_names'] = { from: cur.site_names ?? [], to: names };
          await c.query('UPDATE products SET site_names=$3, auto_site_names=$4, removed_site_names=$5, updated_at=now() WHERE id=$1 AND org_id=$2', [id, u.orgId, names, auto, removed]);
        }
      }
      const cols = Object.keys(next).filter((col) => (cur[col] ?? null) !== next[col]);
      for (const col of cols) changes[`urun.${col}`] = { from: cur[col] ?? null, to: next[col] };
      if (cols.length) await c.query(`UPDATE products SET ${cols.map((col, i) => `${col}=$${i + 3}`).join(', ')}, updated_at=now() WHERE id=$1 AND org_id=$2`, [id, u.orgId, ...cols.map((col) => next[col])]);

      const touched: string[] = [];
      const vs = (await c.query('SELECT * FROM product_variants WHERE product_id=$1 AND org_id=$2 FOR UPDATE', [id, u.orgId])).rows;
      for (const vin of b.variants ?? []) {
        const v = vs.find((x) => x.id === vin.id);
        if (!v) throw httpErr(404, 'Varyant bu ürüne ait değil veya bulunamadı.', 'not_found');
        if (vin.sku !== undefined && vin.sku.toLowerCase() !== String(v.sku).toLowerCase()) {
          const dup = await c.query('SELECT 1 FROM product_variants WHERE org_id=$1 AND lower(sku)=lower($2) AND id<>$3', [u.orgId, vin.sku, v.id]);
          if (dup.rowCount) throw httpErr(409, `"${vin.sku}" SKU’su başka bir varyantta kullanılıyor.`, 'duplicate');
        }
        const nv: Record<string, any> = {};
        if (vin.sku !== undefined) nv.sku = vin.sku;
        if (vin.packQty !== undefined) nv.pack_qty = new Decimal(vin.packQty).toString();
        if (vin.packUnit !== undefined) nv.pack_unit = vin.packUnit;
        if (has('variants') && (body as any).variants.find((x: any) => x?.id === vin.id && 'barcode' in x)) nv.barcode = vin.barcode ?? null;
        if (vin.active !== undefined) nv.active = vin.active;
        const label = `varyant.${v.sku}`;
        const cc = Object.keys(nv).filter((col) => (col === 'pack_qty' ? !new Decimal(v.pack_qty).eq(nv[col]) : (v[col] ?? null) !== nv[col]));
        if (cc.length) {
          for (const col of cc) changes[`${label}.${col}`] = { from: col === 'pack_qty' ? num(v.pack_qty) : v[col] ?? null, to: nv[col] };
          await c.query(`UPDATE product_variants SET ${cc.map((col, i) => `${col}=$${i + 2}`).join(', ')}, updated_at=now() WHERE id=$1`, [v.id, ...cc.map((col) => nv[col])]);
          if (cc.includes('pack_qty') || cc.includes('pack_unit')) {
            touched.push(v.id);
            if (toBaseUnit(v.pack_unit) !== toBaseUnit(nv.pack_unit ?? v.pack_unit)) warnings.push(`${nv.sku ?? v.sku}: birim türü değişti; farklı türdeki (ör. adet ↔ kg) rakip teklifler TL/kg kıyasına girmez.`);
          }
        }
        if (vin.price !== undefined && vin.price !== null && (v.price === null || !new Decimal(v.price).eq(vin.price))) {
          await setOwnPrice(c, u.orgId, v.id, vin.price, true);
          changes[`${label}.price`] = { from: num(v.price), to: num(vin.price) };
        }
      }
      const prodTouched = changes['urun.name'] || changes['urun.brand'] || changes['urun.site_names'];
      if (touched.length || prodTouched) await refreshLinkMismatches(c, u.orgId, touched.length && !prodTouched ? touched : vs.map((x) => x.id));
    });
    if (Object.keys(changes).length) await auditFrom(this.db, u, 'product.updated', 'product', id, { changes });
    return { ok: true, changed: Object.keys(changes), warnings };
  }

  @Perm('catalog:write') @Post('products/:id/variants')
  async addVariant(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const v = parse(variantIn, body);
    const ok = await this.db.query('SELECT 1 FROM products WHERE id=$1 AND org_id=$2', [id, u.orgId]); if (!ok.rowCount) throw httpErr(404, 'Ürün bulunamadı.', 'not_found');
    const dup = await this.db.query('SELECT 1 FROM product_variants WHERE org_id=$1 AND lower(sku)=lower($2)', [u.orgId, v.sku]); if (dup.rowCount) throw httpErr(409, 'Bu SKU zaten var.', 'duplicate');
    const r = await this.db.query(`INSERT INTO product_variants(org_id,product_id,sku,pack_qty,pack_unit,barcode) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [u.orgId, id, v.sku, v.packQty, v.packUnit, v.barcode ?? null]);
    if (v.price !== undefined && v.price !== null) await setOwnPrice(this.db, u.orgId, r.rows[0].id, v.price);
    await auditFrom(this.db, u, 'variant.created', 'variant', r.rows[0].id, v);
    return { id: r.rows[0].id };
  }

  @Perm('catalog:write') @Patch('variants/:id')
  async updateVariant(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(variantIn.partial().extend({ active: z.boolean().optional() }), body);
    const cur = (await this.db.query('SELECT * FROM product_variants WHERE id=$1 AND org_id=$2', [id, u.orgId])).rows[0];
    if (!cur) throw httpErr(404, 'Varyant bulunamadı.', 'not_found');
    await this.db.query(`UPDATE product_variants SET pack_qty=COALESCE($2,pack_qty), pack_unit=COALESCE($3,pack_unit), barcode=COALESCE($4,barcode), active=COALESCE($5,active), updated_at=now() WHERE id=$1`, [id, b.packQty ?? null, b.packUnit ?? null, b.barcode ?? null, b.active ?? null]);
    if (b.price !== undefined && b.price !== null) await setOwnPrice(this.db, u.orgId, id, b.price, true);
    await auditFrom(this.db, u, 'variant.updated', 'variant', id, b);
    return { ok: true };
  }

  // ---------------------------------------------------------------- içe/dışa aktarma
  @Get('catalog/template.:fmt')
  async template(@Param('fmt') fmt: string, @Res() res: any) {
    const sample = [
      ['RGY-001', 'Dana Antrikot', 'Dana', 'Biftek', 'Ragyu', '', 'evet', 'RGY-001-500', 500, 'g', '1375,00', ''],
      ['RGY-001', 'Dana Antrikot', 'Dana', 'Biftek', 'Ragyu', '', 'evet', 'RGY-001-1000', 1, 'kg', '2700,00', ''],
    ];
    if (fmt === 'xlsx') {
      const buf = await toXlsx('Katalog şablonu', ['Aynı ürün kodu birden fazla satırda ise her satır ayrı varyant (gramaj) olur.'], HEAD.map((h) => ({ header: h, key: h, width: 18 })), sample.map((r) => Object.fromEntries(HEAD.map((h, i) => [h, r[i]]))));
      res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="katalog-sablonu.xlsx"' }); return res.send(buf);
    }
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="katalog-sablonu.csv"' });
    return res.send('﻿' + [HEAD, ...sample].map((r) => r.join(';')).join('\n'));
  }

  @Perm('catalog:write') @Post('catalog/import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  async import(@CurrentUser() u: AuthUser, @UploadedFile() file: any, @Query('defaultPack') defaultPack?: string, @Query('source') source = 'import') {
    if (!file) throw httpErr(400, 'Dosya yüklenmedi.', 'no_file');
    let rows: Record<string, any>[];
    try { rows = await readRows(file); } catch (e: any) { throw httpErr(400, `Dosya okunamadı: ${e.message}`, 'bad_file'); }
    const dp = defaultPack ? (() => { const m = defaultPack.match(/^([\d.,]+)\s*([a-zA-Z]+)$/); return m ? { qty: new Decimal(m[1].replace(',', '.')), unit: normalizeUnitToken(m[2]) } : null; })() : null;
    const errors: { row: number; message: string }[] = []; let ok = 0; const warnings: string[] = [];
    for (const r of rows) {
      try {
        const code = String(r.kod ?? r.sku ?? '').trim() || String(r.sku ?? '').trim(); const sku = String(r.sku ?? r.kod ?? '').trim();
        const name = String(r.ad ?? '').trim();
        if (!code) throw new Error('Ürün kodu (kod/SKU) boş.');
        if (!name) throw new Error('Ürün adı boş.');
        let qty: Decimal | null = null; let un = normalizeUnitToken(String(r.birim ?? ''));
        if (r.paket_miktari !== undefined && String(r.paket_miktari).trim() !== '') { qty = parsePrice(String(r.paket_miktari), { dotDecimal: true }); if (!qty || qty.lte(0)) throw new Error(`Paket miktarı geçersiz: "${r.paket_miktari}"`); if (!un) throw new Error('Birim boş veya tanınmıyor (g, kg, ml, l, adet).'); }
        else if (dp && dp.unit) { qty = dp.qty; un = dp.unit; if (!warnings.length) warnings.push(`Paket miktarı olmayan satırlar için varsayılan ${defaultPack} uygulandı. Gerçek gramajları doğrulayın.`); }
        else throw new Error('Paket miktarı boş (varsayılan gramaj da verilmedi).');
        let price: Decimal | null = null;
        if (r.fiyat_try !== undefined && String(r.fiyat_try).trim() !== '') { price = parsePrice(typeof r.fiyat_try === 'number' ? r.fiyat_try : String(r.fiyat_try)); if (!price || price.lt(0)) throw new Error(`Fiyat geçersiz: "${r.fiyat_try}"`); }
        const aktif = r.aktif === undefined || r.aktif === '' ? true : !/^(hayir|hayır|pasif|0|false|no)$/i.test(String(r.aktif).trim());
        await tx(this.db, async (c) => {
          let p = (await c.query('SELECT id FROM products WHERE org_id=$1 AND lower(code)=lower($2)', [u.orgId, code])).rows[0];
          if (p) await c.query(`UPDATE products SET name=$2, category=COALESCE(NULLIF($3,''),category), subcategory=COALESCE(NULLIF($4,''),subcategory), brand=COALESCE(NULLIF($5,''),brand), image_url=COALESCE(NULLIF($6,''),image_url), active=$7, updated_at=now() WHERE id=$1`,
            [p.id, name, r.kategori ?? '', r.alt_kategori ?? '', r.marka ?? '', r.gorsel_url ?? '', aktif]);
          else p = (await c.query(`INSERT INTO products(org_id,code,name,category,subcategory,brand,image_url,active,source) VALUES ($1,$2,$3,NULLIF($4,''),NULLIF($5,''),NULLIF($6,''),NULLIF($7,''),$8,$9) RETURNING id`,
            [u.orgId, code, name, r.kategori ?? '', r.alt_kategori ?? '', r.marka ?? '', r.gorsel_url ?? '', aktif, source])).rows[0];
          let v = (await c.query('SELECT id FROM product_variants WHERE org_id=$1 AND lower(sku)=lower($2)', [u.orgId, sku])).rows[0];
          if (v) await c.query('UPDATE product_variants SET product_id=$2, pack_qty=$3, pack_unit=$4, barcode=COALESCE(NULLIF($5,\'\'),barcode), updated_at=now() WHERE id=$1', [v.id, p.id, qty!.toString(), un, String(r.barkod ?? '')]);
          else v = (await c.query(`INSERT INTO product_variants(org_id,product_id,sku,pack_qty,pack_unit,barcode,source) VALUES ($1,$2,$3,$4,$5,NULLIF($6,''),$7) RETURNING id`, [u.orgId, p.id, sku, qty!.toString(), un, String(r.barkod ?? ''), source])).rows[0];
          if (price) await setOwnPrice(c, u.orgId, v.id, price);
        });
        ok++;
      } catch (e: any) { errors.push({ row: r.__row, message: e.message }); }
    }
    const run = (await this.db.query(`INSERT INTO import_runs(org_id,kind,file_name,total_rows,ok_rows,error_rows,errors,created_by) VALUES ($1,'products',$2,$3,$4,$5,$6,$7) RETURNING id`,
      [u.orgId, file.originalname, rows.length, ok, errors.length, JSON.stringify(errors), u.id])).rows[0];
    await auditFrom(this.db, u, 'catalog.imported', 'import', run.id, { file: file.originalname, total: rows.length, ok, errors: errors.length });
    return { id: run.id, total: rows.length, ok, errorCount: errors.length, errors, warnings };
  }

  @Get('catalog/import/:id/errors.csv')
  async errorsCsv(@CurrentUser() u: AuthUser, @Param('id') id: string, @Res() res: any) {
    const r = (await this.db.query('SELECT errors FROM import_runs WHERE id=$1 AND org_id=$2', [id, u.orgId])).rows[0];
    if (!r) throw httpErr(404, 'İçe aktarma kaydı bulunamadı.', 'not_found');
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="hata-raporu.csv"' });
    res.send('﻿satir;hata\n' + (r.errors as any[]).map((e) => `${e.row};"${String(e.message).replace(/"/g, '""')}"`).join('\n'));
  }

  @Get('catalog/export.xlsx')
  async export(@CurrentUser() u: AuthUser, @Res() res: any) {
    const { rows } = await this.db.query(`SELECT p.code, p.name, p.category, p.subcategory, p.brand, p.image_url, p.active, p.source, v.sku, v.pack_qty, v.pack_unit, v.price, v.barcode FROM products p JOIN product_variants v ON v.product_id=p.id WHERE p.org_id=$1 ORDER BY p.name, v.pack_qty`, [u.orgId]);
    const buf = await toXlsx('Katalog', [`Dışa aktarım: ${new Date().toLocaleString('tr-TR')}`], [
      { header: 'Kod', key: 'code' }, { header: 'Ad', key: 'name', width: 34 }, { header: 'Kategori', key: 'category' }, { header: 'Alt kategori', key: 'subcategory' }, { header: 'Marka', key: 'brand' }, { header: 'SKU', key: 'sku', width: 18 },
      { header: 'Paket miktarı', key: 'pack_qty' }, { header: 'Birim', key: 'pack_unit' }, { header: 'Fiyat (TRY)', key: 'price', fmt: 'try' }, { header: 'Barkod', key: 'barcode' }, { header: 'Aktif', key: 'active' }, { header: 'Kaynak', key: 'source' }], rows);
    res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="katalog.xlsx"' }); res.send(buf);
  }
}
