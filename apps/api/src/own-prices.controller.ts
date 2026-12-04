import { Body, Controller, Get, Inject, Param, Patch, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { parse as parseCsv } from 'csv-parse/sync';
import { z } from 'zod';
import type { Pool } from 'pg';
import { validateUrlSyntax, UrlBlockedError, runOwnCheck, acceptPendingOwnPrice, importOwnUrls, applyOwnPrice, ownDomains, startOwnBulkCheck, ownBulkStatus } from '@ragyu/core';
import { DB, Perm, CurrentUser, AuthUser, parse, httpErr, auditFrom } from './infra';
import { createRequest, overBulkLimit, DAILY_BULK_LIMIT } from './approvals';

function checkUrl(raw: string): URL {
  try { return validateUrlSyntax(raw); } catch (e) { if (e instanceof UrlBlockedError) throw httpErr(400, e.message, 'url_blocked'); throw e; }
}
const norm = (x: string) => String(x ?? '').toLocaleLowerCase('tr-TR').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/** Ragyu'nun kendi ürün sayfaları: güncel satış fiyatı bu adreslerden okunur (katalog CSV fiyatları eskiyebilir). */
@Controller('api')
export class OwnPricesController {
  constructor(@Inject(DB) private db: Pool) {}

  private async mine(u: AuthUser, id: string) {
    const r = (await this.db.query('SELECT * FROM own_urls WHERE id=$1 AND org_id=$2', [id, u.orgId])).rows[0];
    if (!r) throw httpErr(404, 'Ragyu URL’si bulunamadı.', 'not_found');
    return r;
  }

  /** Sorunlu / bekleyen adreslerin genel görünümü (okunamayan, onay bekleyen, hiç okunmamış). */
  @Get('own-urls')
  async list(@CurrentUser() u: AuthUser, @Query('status') status?: string) {
    const where = status === 'problem' ? `AND (o.last_status IN ('error','review') OR o.last_status IS NULL)` : '';
    const rows = (await this.db.query(
      `SELECT o.*, v.sku, v.pack_qty, v.pack_unit, v.price AS variant_price, p.id AS product_id, p.name AS product_name
         FROM own_urls o JOIN product_variants v ON v.id=o.variant_id JOIN products p ON p.id=v.product_id
        WHERE o.org_id=$1 AND o.active ${where} ORDER BY p.name, v.sku, o.created_at LIMIT 1000`, [u.orgId])).rows;
    return { rows, ownDomains: ownDomains() };
  }

  @Perm('url:write') @Post('variants/:variantId/own-urls')
  async add(@CurrentUser() u: AuthUser, @Param('variantId') variantId: string, @Body() body: unknown) {
    const b = parse(z.object({ url: z.string().min(8).max(2000), note: z.string().max(500).optional() }), body);
    const v = (await this.db.query('SELECT 1 FROM product_variants WHERE id=$1 AND org_id=$2', [variantId, u.orgId])).rows[0];
    if (!v) throw httpErr(404, 'Varyant bulunamadı.', 'not_found');
    const url = checkUrl(b.url).toString();
    const r = await this.db.query(`INSERT INTO own_urls(org_id,variant_id,url,note,created_by) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (variant_id, lower(url)) DO NOTHING RETURNING id`, [u.orgId, variantId, url, b.note ?? null, u.id]);
    if (!r.rowCount) throw httpErr(409, 'Bu URL bu ürün için zaten kayıtlı.', 'duplicate');
    await auditFrom(this.db, u, 'own_url.added', 'own_url', r.rows[0].id, { url, variantId });
    return { id: r.rows[0].id };
  }

  @Perm('url:write') @Patch('own-urls/:id')
  async update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(z.object({ url: z.string().max(2000).optional(), active: z.boolean().optional(), note: z.string().max(500).nullable().optional(), extraction: z.record(z.string(), z.any()).optional() }), body);
    const o = await this.mine(u, id);
    if (b.url && b.url !== o.url) {
      const nu = checkUrl(b.url).toString();
      const dup = await this.db.query('SELECT 1 FROM own_urls WHERE variant_id=$1 AND lower(url)=lower($2) AND id<>$3', [o.variant_id, nu, id]);
      if (dup.rowCount) throw httpErr(409, 'Bu URL bu ürün için zaten kayıtlı.', 'duplicate');
      await this.db.query(`UPDATE own_urls SET url=$2, last_status=NULL, last_error=NULL, pending_price=NULL, consecutive_failures=0, next_check_at=now() WHERE id=$1`, [id, nu]);
      await auditFrom(this.db, u, 'own_url.changed', 'own_url', id, { from: o.url, to: nu });
    }
    if (b.active !== undefined && b.active !== o.active) {
      await this.db.query('UPDATE own_urls SET active=$2, next_check_at=CASE WHEN $2 THEN now() ELSE next_check_at END WHERE id=$1', [id, b.active]);
      await auditFrom(this.db, u, b.active ? 'own_url.activated' : 'own_url.deactivated', 'own_url', id, { url: o.url });
    }
    if (b.note !== undefined) await this.db.query('UPDATE own_urls SET note=$2 WHERE id=$1', [id, b.note]);
    if (b.extraction) { await this.db.query('UPDATE own_urls SET extraction=$2 WHERE id=$1', [id, JSON.stringify(b.extraction)]); await auditFrom(this.db, u, 'own_url.extraction_changed', 'own_url', id, { extraction: b.extraction }); }
    return { ok: true };
  }

  /** Tüm aktif Ragyu sayfalarını şimdi okumaya sıraya koyar (yönetici sınırsız; diğerleri günde 3 kez, fazlası onaya gider). Okumayı işçi sırayla ve araya bekleme koyarak yapar. */
  @Perm('bulk:run') @Post('own-urls/check-all')
  async checkAll(@CurrentUser() u: AuthUser, @Body() body: any) {
    if (await overBulkLimit(this.db, u, 'own_check_all')) return { ...(await createRequest(this.db, u, 'own_check_all', `Ragyu sayfalarını toplu okuma (günlük ${DAILY_BULK_LIMIT} hak doldu)`, { refreshImages: body?.refreshImages === true })), started: false, limitReached: true };
    let r; const refreshImages = body?.refreshImages === true;
    try { r = await startOwnBulkCheck(this.db, u.orgId, u.id, { refreshImages }); } catch (e: any) { throw httpErr(400, e.message, 'nothing_to_check'); }
    if (r.started) await auditFrom(this.db, u, 'own_url.check_all', 'own_bulk_run', r.status.runId, { total: r.status.total, refreshImages });
    return r;
  }

  /** Son toplu okumanın ilerleme ve sonuç özeti. */
  @Get('own-urls/check-all/status')
  async checkAllStatus(@CurrentUser() u: AuthUser) {
    return { run: await ownBulkStatus(this.db, u.orgId), intervalMs: Number(process.env.OWN_REQUEST_GAP_MS ?? 2000) };
  }

  @Perm('check:run') @Post('own-urls/:id/check-now')
  async checkNow(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: any) {
    await this.mine(u, id);
    await auditFrom(this.db, u, 'own_url.check_now', 'own_url', id, {});
    return runOwnCheck(this.db, id, { userId: u.id, refreshImages: body?.refreshImages === true });
  }

  /** Sıçrama nedeniyle onay bekleyen yeni site fiyatını kabul eder. */
  @Perm('match:approve') @Post('own-urls/:id/accept')
  async accept(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const o = await this.mine(u, id);
    try { const r = await acceptPendingOwnPrice(this.db, id); await auditFrom(this.db, u, 'own_url.price_accepted', 'own_url', id, { pending: o.pending_price, price: r.price }); return r; }
    catch (e: any) { throw httpErr(400, e.message, 'nothing_pending'); }
  }

  /** Ragyu URL'lerini ürün koduyla eşleyip toplu yükler (Product Code + Seller URL [+ Seller Name]). Eklenenler hemen sıraya girer. */
  @Perm('url:write') @Post('catalog/import-own-urls')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  async importUrls(@CurrentUser() u: AuthUser, @UploadedFile() file: any) {
    if (!file) throw httpErr(400, 'Dosya yüklenmedi.', 'no_file');
    const text = file.buffer.toString('utf8').replace(/^﻿/, '');
    const first = text.split('\n')[0] ?? '';
    const delim = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ',';
    let raw: string[][];
    try { raw = parseCsv(text, { delimiter: delim, relax_column_count: true, skip_empty_lines: true }); } catch (e: any) { throw httpErr(400, `CSV okunamadı: ${e.message}`, 'bad_file'); }
    const head = (raw[0] ?? []).map(norm);
    const col = (names: string[]) => head.findIndex((h) => names.includes(h));
    const cCode = col(['product_code', 'urun_kodu', 'kod', 'sku']); const cUrl = col(['seller_url', 'url', 'adres', 'satici_url', 'ragyu_url']); const cSeller = col(['seller_name', 'satici', 'satici_adi']);
    if (cCode < 0 || cUrl < 0) throw httpErr(400, 'CSV başlıklarında "Product Code" (veya Ürün Kodu / SKU) ve "Seller URL" (veya URL) sütunları bulunmalı.', 'bad_header');
    const rows = raw.slice(1).map((r) => ({ code: String(r[cCode] ?? ''), url: String(r[cUrl] ?? ''), sellerName: cSeller >= 0 ? String(r[cSeller] ?? '') : undefined }));
    const out = await importOwnUrls(this.db, u.orgId, rows, { userId: u.id });
    await this.db.query(`INSERT INTO import_runs(org_id,kind,file_name,total_rows,ok_rows,error_rows,errors,created_by) VALUES ($1,'own_urls',$2,$3,$4,$5,$6,$7)`,
      [u.orgId, file.originalname ?? null, out.total, out.created, out.errors.length, JSON.stringify(out.errors.slice(0, 200)), u.id]);
    await auditFrom(this.db, u, 'own_urls.imported', 'import', undefined, { file: file.originalname, total: out.total, created: out.created, skipped: out.skipped.length, errors: out.errors.length });
    return out;
  }
}
