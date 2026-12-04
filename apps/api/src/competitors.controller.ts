import { Body, Controller, Get, Inject, Param, Patch, Post, Put, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { parse as parseCsv } from 'csv-parse/sync';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import type { Pool } from 'pg';
import { startOwnBulkCheck, annotationMaps, can, validateUrlSyntax, UrlBlockedError, findMismatches, learnSiteName, unlearnSiteName, similarity, parseQtyFromText, tx, listAdapters, adapterKeyForHost, deactivateUrls, activateUrls, getAutoPassive, setAutoPassive } from '@ragyu/core';
import { DB, Perm, CurrentUser, AuthUser, parse, httpErr, auditFrom, QueueService } from './infra';
import { createRequest, overBulkLimit, DAILY_BULK_LIMIT, KIND_LABEL, type ApprovalKind } from './approvals';

const unit = z.enum(['g', 'kg', 'ml', 'l', 'adet']);
/** URL tekilleştirme: www., sondaki eğik çizgi ve büyük/küçük harf farkı yok sayılır. */
const NORM_URL = (col: string) => `lower(regexp_replace(regexp_replace(${col}, '^(https?://)www\\.', '\\1'), '/+$', ''))`;
const hostOf = (u: URL) => u.hostname.toLowerCase().replace(/^www\./, '');

function checkUrl(raw: string): URL {
  try { return validateUrlSyntax(raw); } catch (e) { if (e instanceof UrlBlockedError) throw httpErr(400, e.message, 'url_blocked'); throw e; }
}

@Controller('api')
export class CompetitorsController {
  constructor(@Inject(DB) private db: Pool, @Inject(QueueService) private queue: QueueService) {}

  // ------------------------------------------------------------ kaynaklar (rakip siteler)
  @Get('sources')
  async sources(@CurrentUser() u: AuthUser) {
    const r = await this.db.query(
      `SELECT s.*, (SELECT count(*)::int FROM tracked_urls t WHERE t.source_id=s.id AND t.active) AS active_urls,
              (SELECT count(*)::int FROM tracked_urls t WHERE t.source_id=s.id AND NOT t.active AND t.deactivated_reason IS NULL) AS inactive_urls,
              (SELECT count(*)::int FROM tracked_urls t WHERE t.source_id=s.id AND NOT t.active AND t.deactivated_reason IN ('manual','auto_404')) AS passive_urls,
              (SELECT count(*)::int FROM tracked_urls t WHERE t.source_id=s.id AND t.active AND t.last_status='error') AS failing_urls,
              (SELECT count(*)::int FROM competitor_products c WHERE c.source_id=s.id) AS product_count
         FROM sources s WHERE s.org_id=$1 ORDER BY lower(s.name)`, [u.orgId]);
    const now = Date.now();
    const ann = await annotationMaps(this.db, u.orgId, 'source', r.rows.map((s) => s.id));
    return { adapters: listAdapters(), sources: r.rows.map((s) => {
      const age = s.last_success_at ? (now - new Date(s.last_success_at).getTime()) / 3600_000 : null;
      return { ...s, tags: ann.tags.get(s.id) ?? [], noteCount: ann.notes.get(s.id) ?? 0, freshness: !s.active ? 'inactive' : age === null ? 'never' : age > s.stale_after_hours ? 'stale' : 'fresh', ageHours: age };
    }) };
  }

  @Perm('source:request') @Post('sources')
  async createSource(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ name: z.string().min(2).max(80), domain: z.string().min(3).max(120), adapterKey: z.string().default('generic-html'), config: z.record(z.string(), z.any()).default({}), checkIntervalMinutes: z.number().int().min(5).max(10080).default(360), staleAfterHours: z.number().int().min(1).max(720).default(48), minIntervalMs: z.number().int().min(500).max(60000).default(2000) }), body);
    if (!can(u.role, 'source:manage')) return createRequest(this.db, u, 'source_create', `Yeni kaynak: ${b.name} (${b.domain})`, b);
    return this.applyCreateSource(u, b);
  }

  async applyCreateSource(u: AuthUser, b: any) {
    const domain = b.domain.toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
    const r = await this.db.query(`INSERT INTO sources(org_id,name,domain,adapter_key,config,check_interval_minutes,stale_after_hours,min_interval_ms) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT (org_id, lower(domain)) DO NOTHING RETURNING id`, [u.orgId, b.name, domain, b.adapterKey, JSON.stringify(b.config), b.checkIntervalMinutes, b.staleAfterHours, b.minIntervalMs]);
    if (!r.rowCount) throw httpErr(409, 'Bu alan adı zaten tanımlı.', 'duplicate');
    await auditFrom(this.db, u, 'source.created', 'source', r.rows[0].id, { domain });
    return { id: r.rows[0].id };
  }

  @Perm('read') @Patch('sources/:id')
  async updateSource(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    // Sistem yöneticisi doğrudan uygular; editör değişikliği onaya gönderir (uygulama, yönetici onayında).
    const direct = can(u.role, 'source:manage');
    if (!direct && !can(u.role, 'source:request')) throw httpErr(403, 'Bu işlem için yetkiniz yok.', 'forbidden');
    const interval = z.number({ error: 'Kontrol aralığı sayı olmalıdır.' }).int('Kontrol aralığı tam sayı (dakika) olmalıdır.').min(5, 'Kontrol aralığı en az 5 dakika olabilir.').max(10080, 'Kontrol aralığı en fazla 10080 dakika (7 gün) olabilir.');
    const b = parse(z.object({ name: z.string().optional(), adapterKey: z.string().optional(), config: z.record(z.string(), z.any()).optional(), active: z.boolean().optional(), checkIntervalMinutes: interval.optional(), staleAfterHours: z.number().int().min(1).optional(), minIntervalMs: z.number().int().min(500).optional() }), body);
    if (!direct) {
      const src = (await this.db.query(`SELECT name FROM sources WHERE id=$1 AND org_id=$2`, [id, u.orgId])).rows[0];
      if (!src) throw httpErr(404, 'Kaynak bulunamadı.', 'not_found');
      return createRequest(this.db, u, 'source_update', `Kaynak ayarı değişikliği: ${src.name} (${Object.keys(b).join(', ')})`, { id, changes: b });
    }
    return this.applyUpdateSource(u, id, b);
  }

  async applyUpdateSource(u: AuthUser, id: string, b: any) {
    const old = (await this.db.query(`SELECT check_interval_minutes FROM sources WHERE id=$1 AND org_id=$2`, [id, u.orgId])).rows[0];
    if (!old) throw httpErr(404, 'Kaynak bulunamadı.', 'not_found');
    const r = await this.db.query(`UPDATE sources SET name=COALESCE($3,name), adapter_key=COALESCE($4,adapter_key), config=COALESCE($5::jsonb,config), active=COALESCE($6,active), check_interval_minutes=COALESCE($7,check_interval_minutes), stale_after_hours=COALESCE($8,stale_after_hours), min_interval_ms=COALESCE($9,min_interval_ms) WHERE id=$1 AND org_id=$2 RETURNING id`,
      [id, u.orgId, b.name ?? null, b.adapterKey ?? null, b.config ? JSON.stringify(b.config) : null, b.active ?? null, b.checkIntervalMinutes ?? null, b.staleAfterHours ?? null, b.minIntervalMs ?? null]);
    if (!r.rowCount) throw httpErr(404, 'Kaynak bulunamadı.', 'not_found');
    const changed = b.checkIntervalMinutes != null && b.checkIntervalMinutes !== old.check_interval_minutes;
    if (changed) {
      // Yeni aralık bir sonraki planlı kontrolü de etkilesin: en son başarılı kontrolden itibaren yeni aralık kadar sonrası.
      // Hatalı (geri çekilmede) ve hiç kontrol edilmemiş (kademeli başlatılan) URL'lerin zamanlaması korunur.
      await this.db.query(`UPDATE tracked_urls SET next_check_at = GREATEST(now(), last_success_at + ($3 || ' minutes')::interval)
        WHERE source_id=$1 AND org_id=$2 AND active AND last_success_at IS NOT NULL AND consecutive_failures=0`, [id, u.orgId, String(b.checkIntervalMinutes)]);
    }
    await auditFrom(this.db, u, 'source.updated', 'source', id, changed ? { ...b, checkIntervalFrom: old.check_interval_minutes, checkIntervalTo: b.checkIntervalMinutes } : b);
    return { ok: true };
  }

  // ------------------------------------------------------------ manuel rakip URL'si
  @Perm('url:write') @Post('variants/:variantId/urls')
  async addUrl(@CurrentUser() u: AuthUser, @Param('variantId') variantId: string, @Body() body: unknown) {
    const b = parse(z.object({ url: z.string().min(8).max(2000), title: z.string().max(200).optional(), expectedQty: z.coerce.number().positive().optional(), expectedUnit: unit.optional(), note: z.string().max(500).optional() }), body);
    const url = checkUrl(b.url);
    const v = (await this.db.query(`SELECT v.*, p.name AS product_name, p.attrs AS p_attrs, p.brand, p.site_names FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.id=$1 AND v.org_id=$2`, [variantId, u.orgId])).rows[0];
    if (!v) throw httpErr(404, 'Varyant bulunamadı.', 'not_found');
    const dupe = await this.db.query(`SELECT 1 FROM tracked_urls t JOIN product_links l ON l.competitor_product_id=t.competitor_product_id WHERE t.org_id=$1 AND t.active AND t.url=$2 AND l.variant_id=$3`, [u.orgId, url.toString(), variantId]);
    if (dupe.rowCount) throw httpErr(409, 'Bu URL bu ürün için zaten izleniyor.', 'duplicate');
    const res = await tx(this.db, async (c) => {
      const domain = hostOf(url);
      let src = (await c.query(`SELECT id FROM sources WHERE org_id=$1 AND lower(domain) IN ($2,$3)`, [u.orgId, domain, 'www.' + domain])).rows[0];
      let createdSource = false;
      if (!src) { src = (await c.query(`INSERT INTO sources(org_id,name,domain,adapter_key) VALUES ($1,$2,$3,$4) RETURNING id`, [u.orgId, domain, domain, adapterKeyForHost(domain)])).rows[0]; createdSource = true; }
      const attrs: any = {}; const q = b.expectedQty && b.expectedUnit ? { qty: b.expectedQty, unit: b.expectedUnit } : null;
      if (q) { attrs.pack_qty = String(q.qty); attrs.pack_unit = q.unit; }
      const titleAuto = !b.title?.trim();
      const title = b.title?.trim() || decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() ?? domain).replace(/[-_]+/g, ' ');
      const cp = (await c.query(`INSERT INTO competitor_products(org_id,source_id,title,url,attrs,discovered_by,title_auto) VALUES ($1,$2,$3,$4,$5,'manual',$6) RETURNING id`, [u.orgId, src.id, title, url.toString(), JSON.stringify(attrs), titleAuto])).rows[0];
      const mm = findMismatches({ title: v.product_name, aliases: v.site_names, brand: v.brand, attrs: v.p_attrs, packQty: v.pack_qty, packUnit: v.pack_unit }, { title, packQty: q?.qty ?? null, packUnit: q?.unit ?? null });
      // Elle girilen eşleşme de onay akışından geçer; yalnızca kendi eklediğini onaylama yetkisi olan (yönetici) doğrudan onaylayabilir. Editörün eklediği onaya düşer.
      const approve = can(u.role, 'match:self_approve');
      const link = (await c.query(`INSERT INTO product_links(org_id,variant_id,competitor_product_id,status,origin,mismatches,note,created_by,reviewed_by,reviewed_at) VALUES ($1,$2,$3,$4,'manual',$5,$6,$7,$8,$9) RETURNING id`,
        [u.orgId, variantId, cp.id, approve ? 'approved' : 'review', JSON.stringify(mm), b.note ?? null, u.id, approve ? u.id : null, approve ? new Date() : null])).rows[0];
      const t = (await c.query(`INSERT INTO tracked_urls(org_id,source_id,competitor_product_id,url,origin,created_by) VALUES ($1,$2,$3,$4,'manual',$5) RETURNING id`, [u.orgId, src.id, cp.id, url.toString(), u.id])).rows[0];
      return { sourceId: src.id, createdSource, competitorProductId: cp.id, linkId: link.id, trackedUrlId: t.id, linkStatus: approve ? 'approved' : 'review', mismatches: mm };
    });
    await auditFrom(this.db, u, 'url.added', 'tracked_url', res.trackedUrlId, { url: url.toString(), variantId, linkStatus: res.linkStatus });
    return res;
  }

  @Perm('url:write') @Patch('urls/:id')
  async updateUrl(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(z.object({ url: z.string().max(2000).optional(), active: z.boolean().optional(), extraction: z.record(z.string(), z.any()).optional() }), body);
    const t = (await this.db.query('SELECT * FROM tracked_urls WHERE id=$1 AND org_id=$2', [id, u.orgId])).rows[0];
    if (!t) throw httpErr(404, 'URL bulunamadı.', 'not_found');
    let newId: string | null = null;
    if (b.url && b.url !== t.url) {
      const nu = checkUrl(b.url).toString();
      // Eski satır ve gözlemleri korunur; yeni URL yeni kayıt olur, eskisi pasifleşir ve yenisine bağlanır.
      newId = await tx(this.db, async (c) => {
        const n = (await c.query(`INSERT INTO tracked_urls(org_id,source_id,competitor_product_id,url,origin,active,extraction,created_by) VALUES ($1,$2,$3,$4,$5,true,$6,$7) RETURNING id`,
          [u.orgId, t.source_id, t.competitor_product_id, nu, t.origin, JSON.stringify(b.extraction ?? t.extraction), u.id])).rows[0].id;
        await c.query(`UPDATE tracked_urls SET active=false, deactivated_at=now(), deactivated_reason='replaced', replaced_by=$2 WHERE id=$1`, [id, n]);
        await c.query(`UPDATE competitor_products SET url=$2 WHERE id=$1`, [t.competitor_product_id, nu]);
        return n;
      });
      await auditFrom(this.db, u, 'url.changed', 'tracked_url', newId!, { from: t.url, to: nu, previousId: id });
      return { ok: true, trackedUrlId: newId };
    }
    if (b.active !== undefined && b.active !== t.active) {
      if (b.active) await activateUrls(this.db, u.orgId, [id]); else await deactivateUrls(this.db, u.orgId, [id], 'manual');
      await auditFrom(this.db, u, b.active ? 'url.activated' : 'url.deactivated', 'tracked_url', id, { url: t.url });
    }
    if (b.extraction) {
      await this.db.query('UPDATE tracked_urls SET extraction=$2 WHERE id=$1', [id, JSON.stringify(b.extraction)]);
      await auditFrom(this.db, u, 'url.extraction_changed', 'tracked_url', id, { extraction: b.extraction });
    }
    return { ok: true, trackedUrlId: id };
  }

  /** Toplu pasife alma / yeniden etkinleştirme. */
  @Perm('url:write') @Post('urls/bulk-active')
  async bulkActive(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ ids: z.array(z.string().uuid()).min(1).max(2000), active: z.boolean() }), body);
    const done = b.active ? await activateUrls(this.db, u.orgId, b.ids) : await deactivateUrls(this.db, u.orgId, b.ids, 'manual');
    await auditFrom(this.db, u, b.active ? 'url.bulk_activated' : 'url.bulk_deactivated', 'tracked_url', undefined, { count: done.length, ids: done.slice(0, 100) });
    return { changed: done.length };
  }

  /** Hata veren (aktif) adresler: toplu pasife alma için liste. 404/410 alanlar işaretlidir. */
  @Get('failing-urls')
  async failingUrls(@CurrentUser() u: AuthUser) {
    const rows = (await this.db.query(
      `SELECT t.id, t.url, t.last_error, t.last_attempt_at, t.last_success_at, t.consecutive_failures, t.not_found_count, t.not_found_since,
              s.name AS source_name, cp.title,
              (SELECT r.http_status FROM scrape_runs r WHERE r.tracked_url_id=t.id ORDER BY r.started_at DESC LIMIT 1) AS http_status,
              (SELECT string_agg(DISTINCT p.name, ', ') FROM product_links l JOIN product_variants v ON v.id=l.variant_id JOIN products p ON p.id=v.product_id WHERE l.competitor_product_id=t.competitor_product_id AND l.status<>'rejected') AS our_products
         FROM tracked_urls t JOIN sources s ON s.id=t.source_id JOIN competitor_products cp ON cp.id=t.competitor_product_id
        WHERE t.org_id=$1 AND t.active AND t.last_status='error' ORDER BY t.not_found_count DESC, t.consecutive_failures DESC, t.last_attempt_at DESC LIMIT 1000`, [u.orgId])).rows;
    return { items: rows, auto: await getAutoPassive(this.db, u.orgId) };
  }

  /** Pasife alınmış adresler (elle veya otomatik); geri açılabilir. */
  @Get('passive-urls')
  async passiveUrls(@CurrentUser() u: AuthUser) {
    return (await this.db.query(
      `SELECT t.id, t.url, t.deactivated_at, t.deactivated_reason, t.last_error, t.last_success_at, t.not_found_count,
              s.name AS source_name, cp.title,
              (SELECT string_agg(DISTINCT p.name, ', ') FROM product_links l JOIN product_variants v ON v.id=l.variant_id JOIN products p ON p.id=v.product_id WHERE l.competitor_product_id=t.competitor_product_id AND l.status<>'rejected') AS our_products
         FROM tracked_urls t JOIN sources s ON s.id=t.source_id JOIN competitor_products cp ON cp.id=t.competitor_product_id
        WHERE t.org_id=$1 AND NOT t.active AND t.deactivated_reason IN ('manual','auto_404') ORDER BY t.deactivated_at DESC NULLS LAST LIMIT 2000`, [u.orgId])).rows;
  }

  @Get('settings/auto-passive')
  async getAuto(@CurrentUser() u: AuthUser) { return getAutoPassive(this.db, u.orgId); }

  @Perm('source:manage') @Put('settings/auto-passive')
  async putAuto(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ enabled: z.boolean(), days: z.number().int().min(1).max(60) }), body);
    await setAutoPassive(this.db, u.orgId, b);
    await auditFrom(this.db, u, 'settings.auto_passive', 'settings', undefined, b);
    return b;
  }

  @Perm('check:run') @Post('urls/:id/check-now')
  async checkNow(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const t = (await this.db.query('SELECT 1 FROM tracked_urls WHERE id=$1 AND org_id=$2', [id, u.orgId])).rows[0];
    if (!t) throw httpErr(404, 'URL bulunamadı.', 'not_found');
    await auditFrom(this.db, u, 'url.check_now', 'tracked_url', id, {});
    return this.queue.checkNow(id, u.id);
  }

  @Get('urls/:id/history')
  async history(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const t = (await this.db.query(`SELECT t.*, s.name AS source_name FROM tracked_urls t JOIN sources s ON s.id=t.source_id WHERE t.id=$1 AND t.org_id=$2`, [id, u.orgId])).rows[0];
    if (!t) throw httpErr(404, 'URL bulunamadı.', 'not_found');
    const runs = (await this.db.query(`SELECT id, url, trigger, started_at, finished_at, status, http_status, error, extracted FROM scrape_runs WHERE tracked_url_id=$1 ORDER BY started_at DESC LIMIT 50`, [id])).rows;
    // Aynı rakip ürünün tüm URL'lerinden gelen gözlemler: URL değişse de geçmiş görünür.
    const obs = (await this.db.query(`SELECT o.id, o.observed_at, o.url, o.tracked_url_id, o.scrape_run_id, o.sale_price, o.list_price, o.unit_price, o.pack_qty, o.pack_unit, o.qty_source, o.in_stock, o.quality, o.quality_reasons FROM price_observations o WHERE o.competitor_product_id=$1 ORDER BY o.observed_at DESC LIMIT 200`, [t.competitor_product_id])).rows;
    return { url: t, runs, observations: obs };
  }


  /**
   * Toplu rakip URL içe aktarma (ör. PriceRest "Tüm Satıcı URL'leri" CSV). Sütunlar: Product Code / Seller URL (+ isteğe bağlı Seller Name, Title).
   * Kayıtlar "inceleme bekliyor" eşleşmesi olarak açılır (onaylı DEĞİL). URL'ler varsayılan olarak pasif eklenir;
   * kaynak adaptörü doğrulanınca kaynak bazında topluca etkinleştirilir. Ragyu'nun kendi sitesi (OWN_DOMAINS) atlanır.
   */
  @Perm('url:write') @Post('catalog/import-urls')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  async importUrls(@CurrentUser() u: AuthUser, @UploadedFile() file: any, @Query('activate') activate?: string) {
    if (!file) throw httpErr(400, 'Dosya yüklenmedi.', 'no_file');
    const text = file.buffer.toString('utf8').replace(/^\uFEFF/, '');
    const delim = (text.split('\n')[0].match(/;/g)?.length ?? 0) > (text.split('\n')[0].match(/,/g)?.length ?? 0) ? ';' : ',';
    let raw: string[][];
    try { raw = parseCsv(text, { delimiter: delim, relax_column_count: true, skip_empty_lines: true }); } catch (e: any) { throw httpErr(400, `CSV okunamadı: ${e.message}`, 'bad_file'); }
    const norm = (x: string) => String(x ?? '').toLocaleLowerCase('tr-TR').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    const head = (raw[0] ?? []).map(norm);
    const col = (names: string[]) => head.findIndex((h) => names.includes(h));
    const cCode = col(['product_code', 'urun_kodu', 'kod', 'sku']); const cUrl = col(['seller_url', 'url', 'adres', 'satici_url']);
    const cTitle = col(['title', 'baslik', 'rakip_urun_adi']);
    if (cCode < 0 || cUrl < 0) throw httpErr(400, 'CSV başlıklarında "Product Code" (veya Ürün Kodu) ve "Seller URL" (veya URL) sütunları bulunmalı.', 'bad_header');
    const own = (process.env.OWN_DOMAINS ?? 'ragyu.com.tr').split(',').map((d) => d.trim().toLowerCase()).filter(Boolean);
    const isActive = activate === '1' || activate === 'true';
    const out = { total: raw.length - 1, created: 0, skipped: [] as { row: number; message: string }[], errors: [] as { row: number; message: string }[], sourcesCreated: [] as string[] };
    for (let i = 1; i < raw.length; i++) {
      const rowNo = i + 1; const r = raw[i];
      try {
        const code = String(r[cCode] ?? '').trim(); const rawUrl = String(r[cUrl] ?? '').trim();
        if (!code) throw new Error('Ürün kodu boş.'); if (!rawUrl) throw new Error('URL boş.');
        const url = checkUrl(rawUrl); const domain = hostOf(url);
        if (own.includes(domain)) { out.skipped.push({ row: rowNo, message: `Ragyu'nun kendi sitesi (${domain}) rakip sayılmaz; atlandı.` }); continue; }
        const v = (await this.db.query(`SELECT v.id, v.pack_qty, v.pack_unit FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.org_id=$1 AND (lower(v.sku)=lower($2) OR lower(p.code)=lower($2)) ORDER BY (lower(v.sku)=lower($2)) DESC LIMIT 2`, [u.orgId, code])).rows;
        if (!v.length) throw new Error(`"${code}" kodlu ürün katalogda yok. Önce kataloğu içe aktarın.`);
        const dupe = await this.db.query(`SELECT 1 FROM tracked_urls t JOIN product_links l ON l.competitor_product_id=t.competitor_product_id WHERE t.org_id=$1 AND ${NORM_URL('t.url')} = ${NORM_URL('$2::text')} AND l.variant_id=$3`, [u.orgId, url.toString(), v[0].id]);
        if (dupe.rowCount) { out.skipped.push({ row: rowNo, message: 'Bu URL bu ürün için zaten kayıtlı.' }); continue; }
        await tx(this.db, async (c) => {
          let src = (await c.query(`SELECT id FROM sources WHERE org_id=$1 AND lower(domain) IN ($2,$3)`, [u.orgId, domain, 'www.' + domain])).rows[0];
          if (!src) { src = (await c.query(`INSERT INTO sources(org_id,name,domain,adapter_key) VALUES ($1,$2,$2,$3) RETURNING id`, [u.orgId, domain, adapterKeyForHost(domain)])).rows[0]; out.sourcesCreated.push(domain); }
          const given = cTitle >= 0 ? String(r[cTitle] ?? '').trim() : '';
          const title = given || decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() ?? domain).replace(/[-_]+/g, ' ');
          const cp = (await c.query(`INSERT INTO competitor_products(org_id,source_id,title,url,discovered_by,title_auto) VALUES ($1,$2,$3,$4,'import',$5) RETURNING id`, [u.orgId, src.id, title, url.toString(), !given])).rows[0];
          await c.query(`INSERT INTO product_links(org_id,variant_id,competitor_product_id,status,origin,note,created_by) VALUES ($1,$2,$3,'review','manual','Toplu URL içe aktarma',$4)`, [u.orgId, v[0].id, cp.id, u.id]);
          await c.query(`INSERT INTO tracked_urls(org_id,source_id,competitor_product_id,url,origin,active,created_by) VALUES ($1,$2,$3,$4,'manual',$5,$6)`, [u.orgId, src.id, cp.id, url.toString(), isActive, u.id]);
        });
        out.created++;
      } catch (e: any) { out.errors.push({ row: rowNo, message: e.message }); }
    }
    await auditFrom(this.db, u, 'urls.imported', 'import', undefined, { file: file.originalname, total: out.total, created: out.created, skipped: out.skipped.length, errors: out.errors.length, activated: isActive, sourcesCreated: out.sourcesCreated });
    return out;
  }


  /**
   * Rakip ürün ÖNERİLERİ içe aktarma (ör. PriceRest "product_suggestions" Excel/CSV). Her satır "önerildi" durumunda eşleşme olur;
   * kaynak dosyadaki "Matching Score" GÜVENİLİR sayılmaz (örn. kuzu küşleme ↔ kıyma 100 puan görülmüştür): puan ve uyuşmazlıklar
   * burada yeniden hesaplanır, eşiğin (minScore, varsayılan 0.35) altındakiler alınmaz. Hiçbiri onaylı sayılmaz; URL'ler pasif eklenir.
   * Aynı ürün için zaten kayıtlı URL'ler (Tüm Satıcı URL'leri içe aktarmasıyla çakışanlar dahil) tekilleştirilir.
   */
  @Perm('match:write') @Post('catalog/import-suggestions')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 15 * 1024 * 1024 } }))
  async importSuggestions(@CurrentUser() u: AuthUser, @UploadedFile() file: any, @Query('minScore') minScoreQ?: string) {
    if (!file) throw httpErr(400, 'Dosya yüklenmedi.', 'no_file');
    const minScore = minScoreQ ? Math.min(1, Math.max(0, Number(minScoreQ))) : 0.35;
    let raw: any[][];
    try {
      if (/\.xlsx$/i.test(file.originalname)) {
        const wb = new ExcelJS.Workbook(); await wb.xlsx.load(file.buffer as any); raw = [];
        wb.worksheets[0].eachRow({ includeEmpty: false }, (row) => raw.push((row.values as any[]).slice(1).map((v) => (v && typeof v === 'object' && 'text' in v ? v.text : v && typeof v === 'object' && 'result' in v ? v.result : v))));
      } else {
        const text = file.buffer.toString('utf8').replace(/^\uFEFF/, ''); const d = (text.split('\n')[0].match(/;/g)?.length ?? 0) > (text.split('\n')[0].match(/,/g)?.length ?? 0) ? ';' : ',';
        raw = parseCsv(text, { delimiter: d, relax_column_count: true, skip_empty_lines: true });
      }
    } catch (e: any) { throw httpErr(400, `Dosya okunamadı: ${e.message}`, 'bad_file'); }
    const norm = (x: any) => String(x ?? '').toLocaleLowerCase('tr-TR').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    const head = (raw[0] ?? []).map(norm); const col = (n: string[]) => head.findIndex((h) => n.includes(h));
    const codeCols = head.map((h: string, i: number) => (['sku', 'product_code'].includes(h) ? i : -1)).filter((i: number) => i >= 0); const cCode = codeCols[0] ?? -1; const cUrl = col(['suggestion_url']); const cName = col(['suggestion_name']); const cSite = col(['suggestion_website']);
    if (cCode < 0 || cUrl < 0 || cName < 0) throw httpErr(400, 'Başlıklarda SKU (veya Product Code), Suggestion Name ve Suggestion URL sütunları bulunmalı.', 'bad_header');
    const own = (process.env.OWN_DOMAINS ?? 'ragyu.com.tr').split(',').map((d) => d.trim().toLowerCase());
    const variants = new Map<string, any>();
    const vrows = (await this.db.query(`SELECT v.id, v.sku, v.pack_qty, v.pack_unit, p.code, p.name, p.brand, p.attrs, p.site_names FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.org_id=$1`, [u.orgId])).rows;
    for (const v of vrows) { variants.set(String(v.sku).toLowerCase(), v); variants.set(String(v.code).toLowerCase(), v); }
    const out = { total: raw.length - 1, created: 0, belowThreshold: 0, duplicates: 0, errors: [] as { row: number; message: string }[], sourcesCreated: [] as string[] };
    for (let i = 1; i < raw.length; i++) {
      const r = raw[i]; const rowNo = i + 1;
      try {
        const code = codeCols.map((ci: number) => String(r[ci] ?? '').trim()).find((x: string) => x) ?? ''; const rawUrl = String(r[cUrl] ?? '').trim(); const title = String(r[cName] ?? '').trim();
        if (!code || !rawUrl || !title) throw new Error('Kod, öneri adı veya URL boş.');
        const v = variants.get(code.toLowerCase()); if (!v) throw new Error(`"${code}" kodlu ürün katalogda yok.`);
        const url = checkUrl(rawUrl); const domain = hostOf(url);
        if (own.includes(domain)) { out.duplicates++; continue; }
        const q = parseQtyFromText(title);
        const sim = similarity({ title: v.name, aliases: v.site_names, brand: v.brand, attrs: v.attrs, packQty: v.pack_qty, packUnit: v.pack_unit }, { title, packQty: q ? String(q.qty) : null, packUnit: q?.unit ?? null });
        // Gramaj farkı tek başına elemez (TL/kg ile kıyaslanır); ürün çelişkisi puanı düşürür.
        if (sim.score < minScore) { out.belowThreshold++; continue; }
        const dupe = await this.db.query(`SELECT 1 FROM tracked_urls t JOIN product_links l ON l.competitor_product_id=t.competitor_product_id WHERE t.org_id=$1 AND ${NORM_URL('t.url')} = ${NORM_URL('$2::text')} AND l.variant_id=$3`, [u.orgId, url.toString(), v.id]);
        if (dupe.rowCount) { out.duplicates++; continue; }
        await tx(this.db, async (c) => {
          let src = (await c.query(`SELECT id FROM sources WHERE org_id=$1 AND lower(domain) IN ($2,$3)`, [u.orgId, domain, 'www.' + domain])).rows[0];
          if (!src) { src = (await c.query(`INSERT INTO sources(org_id,name,domain,adapter_key) VALUES ($1,$2,$2,$3) RETURNING id`, [u.orgId, domain, adapterKeyForHost(domain)])).rows[0]; out.sourcesCreated.push(domain); }
          const cp = (await c.query(`INSERT INTO competitor_products(org_id,source_id,title,url,attrs,discovered_by) VALUES ($1,$2,$3,$4,$5,'import') RETURNING id`, [u.orgId, src.id, title, url.toString(), JSON.stringify(q ? { pack_qty: q.qty.toString(), pack_unit: q.unit } : {})])).rows[0];
          await c.query(`INSERT INTO product_links(org_id,variant_id,competitor_product_id,status,origin,score,mismatches,note,created_by) VALUES ($1,$2,$3,'suggested','auto',$4,$5,'Dış öneri dosyası (puan yeniden hesaplandı)',$6) ON CONFLICT DO NOTHING`, [u.orgId, v.id, cp.id, sim.score.toFixed(3), JSON.stringify(sim.mismatches), u.id]);
          await c.query(`INSERT INTO tracked_urls(org_id,source_id,competitor_product_id,url,origin,active,created_by) VALUES ($1,$2,$3,$4,'auto',false,$5)`, [u.orgId, src.id, cp.id, url.toString(), u.id]);
        });
        out.created++;
      } catch (e: any) { out.errors.push({ row: rowNo, message: e.message }); }
    }
    await auditFrom(this.db, u, 'suggestions.imported', 'import', undefined, { file: file.originalname, minScore, ...out, errors: out.errors.length });
    return out;
  }

  /** Kaynağın pasif izlenen URL'lerini etkinleştirir; ilk kontroller kaynağın istek aralığıyla kademelendirilir (ani yük yok). */
  @Perm('bulk:run') @Post('sources/:id/activate-urls')
  async activateUrls(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    if (await overBulkLimit(this.db, u, 'bulk_activate')) {
      const src = (await this.db.query('SELECT name FROM sources WHERE id=$1 AND org_id=$2', [id, u.orgId])).rows[0];
      if (!src) throw httpErr(404, 'Kaynak bulunamadı.', 'not_found');
      return { activated: 0, ...(await createRequest(this.db, u, 'bulk_activate', `Toplu tarama: ${src.name} (günlük ${DAILY_BULK_LIMIT} hak doldu)`, { id })), limitReached: true };
    }
    return this.applyActivate(u, id);
  }

  async applyActivate(u: AuthUser, id: string) {
    const r = await this.db.query(`WITH s AS (SELECT min_interval_ms FROM sources WHERE id=$1 AND org_id=$2),
      t AS (SELECT t.id, row_number() OVER (ORDER BY t.created_at) rn FROM tracked_urls t WHERE t.source_id=$1 AND t.org_id=$2 AND NOT t.active AND t.deactivated_reason IS NULL)
      UPDATE tracked_urls x SET active=true, deactivated_at=NULL, deactivated_reason=NULL, next_check_at=now() + (t.rn * (SELECT min_interval_ms FROM s) || ' milliseconds')::interval FROM t WHERE x.id=t.id RETURNING x.id`, [id, u.orgId]);
    await auditFrom(this.db, u, 'source.urls_activated', 'source', id, { count: r.rowCount });
    return { activated: r.rowCount };
  }

  // ------------------------------------------------------------ onay istekleri (editör -> sistem yöneticisi)
  @Get('approvals')
  async approvals(@CurrentUser() u: AuthUser, @Query('status') status?: string) {
    const st = status ? status.split(',') : ['pending'];
    const all = can(u.role, 'source:manage');
    const r = await this.db.query(`SELECT id, kind, summary, payload, status, requested_name, decided_name, decided_at, decision_note, result, created_at FROM approval_requests
      WHERE org_id=$1 AND status = ANY($2) AND ($3::boolean OR requested_by=$4) ORDER BY created_at DESC LIMIT 200`, [u.orgId, st, all, u.id]);
    return { canDecide: all, dailyLimit: DAILY_BULK_LIMIT, rows: r.rows.map((x) => ({ ...x, kindLabel: KIND_LABEL[x.kind as ApprovalKind] ?? x.kind })) };
  }

  @Get('approvals/summary')
  async approvalsSummary(@CurrentUser() u: AuthUser) {
    const all = can(u.role, 'source:manage');
    const r = await this.db.query(`SELECT count(*)::int AS n FROM approval_requests WHERE org_id=$1 AND status='pending' AND ($2::boolean OR requested_by=$3)`, [u.orgId, all, u.id]);
    return { pending: r.rows[0].n };
  }

  @Perm('source:manage') @Post('approvals/:id/:decision')
  async decideApproval(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('decision') decision: string, @Body() body: unknown) {
    if (!['approve', 'reject'].includes(decision)) throw httpErr(404, 'Bulunamadı.', 'not_found');
    const b = parse(z.object({ note: z.string().max(300).optional() }), body ?? {});
    const claim = await this.db.query(`UPDATE approval_requests SET status=$3, decided_by=$4, decided_name=$5, decided_at=now(), decision_note=$6
      WHERE id=$1 AND org_id=$2 AND status='pending' RETURNING *`, [id, u.orgId, decision === 'approve' ? 'approved' : 'rejected', u.id, `${u.displayName} (${u.username})`, b.note ?? null]);
    const req = claim.rows[0];
    if (!req) throw httpErr(404, 'Bekleyen istek bulunamadı (başkası karar vermiş olabilir).', 'not_found');
    let result: any = null;
    if (decision === 'approve') {
      try {
        const p = req.payload;
        if (req.kind === 'source_create') result = await this.applyCreateSource(u, p);
        else if (req.kind === 'source_update') result = await this.applyUpdateSource(u, p.id, p.changes);
        else if (req.kind === 'bulk_activate') result = await this.applyActivate(u, p.id);
        else if (req.kind === 'own_check_all') { const r = await startOwnBulkCheck(this.db, u.orgId, req.requested_by, { refreshImages: p.refreshImages === true }); result = { started: r.started, total: r.status.total }; await auditFrom(this.db, u, 'own_url.check_all', 'own_bulk_run', r.status.runId, { total: r.status.total, viaApproval: id }); }
      } catch (e: any) {
        await this.db.query(`UPDATE approval_requests SET status='failed', result=$2 WHERE id=$1`, [id, JSON.stringify({ error: e.message })]);
        await auditFrom(this.db, u, 'approval.failed', 'approval_request', id, { kind: req.kind, error: e.message });
        throw httpErr(400, `Onaylandı ancak uygulanamadı: ${e.message}`, 'apply_failed');
      }
      await this.db.query(`UPDATE approval_requests SET result=$2 WHERE id=$1`, [id, JSON.stringify(result ?? {})]);
    }
    await auditFrom(this.db, u, `approval.${decision}d`, 'approval_request', id, { kind: req.kind, summary: req.summary, requestedBy: req.requested_name, note: b.note });
    return { ok: true, result };
  }

  /** Genel adaptörle kalmış kaynaklara, alan adı bilinen site adaptörünü atar (yalnız adaptör anahtarı değişir; URL'ler pasif kalır). */
  @Perm('source:manage') @Post('sources/assign-adapters')
  async assignAdapters(@CurrentUser() u: AuthUser) {
    const rows = (await this.db.query(`SELECT id, domain FROM sources WHERE org_id=$1 AND adapter_key='generic-html'`, [u.orgId])).rows;
    const changed: { domain: string; adapter: string }[] = [];
    for (const s of rows) {
      const key = adapterKeyForHost(s.domain);
      if (key === 'generic-html') continue;
      await this.db.query(`UPDATE sources SET adapter_key=$3 WHERE id=$1 AND org_id=$2`, [s.id, u.orgId, key]);
      changed.push({ domain: s.domain, adapter: key });
    }
    await auditFrom(this.db, u, 'source.adapters_assigned', 'source', undefined, { changed });
    return { changed };
  }

  // ------------------------------------------------------------ gramaj düzeltmesi
  @Perm('gram:write') @Post('urls/:id/qty-override')
  async override(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(z.object({ packQty: z.coerce.number().positive(), packUnit: unit, reason: z.string().min(3).max(300), validFrom: z.coerce.date().optional(), validTo: z.coerce.date().nullable().optional() }), body);
    const t = (await this.db.query('SELECT 1 FROM tracked_urls WHERE id=$1 AND org_id=$2', [id, u.orgId])).rows[0];
    if (!t) throw httpErr(404, 'URL bulunamadı.', 'not_found');
    if (b.validTo && b.validFrom && b.validTo <= b.validFrom) throw httpErr(400, 'Bitiş tarihi başlangıçtan sonra olmalıdır.', 'bad_range');
    const auto = can(u.role, 'gram:approve');
    const r = await this.db.query(`INSERT INTO qty_overrides(org_id,tracked_url_id,pack_qty,pack_unit,reason,status,valid_from,valid_to,created_by,approved_by) VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7,now()),$8,$9,$10) RETURNING id, status`,
      [u.orgId, id, b.packQty, b.packUnit, b.reason, auto ? 'approved' : 'pending', b.validFrom ?? null, b.validTo ?? null, u.id, auto ? u.id : null]);
    await auditFrom(this.db, u, 'qty_override.created', 'qty_override', r.rows[0].id, { trackedUrlId: id, ...b, status: r.rows[0].status });
    return r.rows[0];
  }

  @Perm('gram:approve') @Post('qty-overrides/:id/:decision')
  async decideOverride(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('decision') decision: string) {
    if (!['approve', 'reject'].includes(decision)) throw httpErr(404, 'Bulunamadı.', 'not_found');
    const r = await this.db.query(`UPDATE qty_overrides SET status=$3, approved_by=$4 WHERE id=$1 AND org_id=$2 AND status='pending' RETURNING id`, [id, u.orgId, decision === 'approve' ? 'approved' : 'rejected', u.id]);
    if (!r.rowCount) throw httpErr(404, 'Bekleyen düzeltme bulunamadı.', 'not_found');
    await auditFrom(this.db, u, `qty_override.${decision}d`, 'qty_override', id, {});
    return { ok: true };
  }

  // ------------------------------------------------------------ eşleşmeler
  @Get('links')
  async links(@CurrentUser() u: AuthUser, @Query('status') status?: string) {
    const st = status ? status.split(',') : ['review', 'suggested'];
    const r = await this.db.query(
      `SELECT l.*, p.name AS product_name, p.code, v.sku, v.pack_qty, v.pack_unit, cp.title AS competitor_title, cp.url AS competitor_url, s.name AS source_name,
              ru.display_name AS reviewed_by_name,
              (SELECT unit_price FROM price_observations o WHERE o.competitor_product_id=cp.id ORDER BY observed_at DESC LIMIT 1) AS last_unit_price
         FROM product_links l JOIN product_variants v ON v.id=l.variant_id JOIN products p ON p.id=v.product_id
         JOIN competitor_products cp ON cp.id=l.competitor_product_id JOIN sources s ON s.id=cp.source_id LEFT JOIN users ru ON ru.id=l.reviewed_by
        WHERE l.org_id=$1 AND l.status = ANY($2) ORDER BY l.updated_at DESC LIMIT 500`, [u.orgId, st]);
    return r.rows;
  }

  @Perm('match:write') @Post('links')
  async createLink(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ variantId: z.string().uuid(), competitorProductId: z.string().uuid(), note: z.string().max(500).optional() }), body);
    const v = (await this.db.query(`SELECT v.*, p.name, p.brand, p.attrs, p.site_names FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.id=$1 AND v.org_id=$2`, [b.variantId, u.orgId])).rows[0];
    const cp = (await this.db.query('SELECT * FROM competitor_products WHERE id=$1 AND org_id=$2', [b.competitorProductId, u.orgId])).rows[0];
    if (!v || !cp) throw httpErr(404, 'Ürün bulunamadı.', 'not_found');
    const mm = findMismatches({ title: v.name, aliases: v.site_names, brand: v.brand, attrs: v.attrs, packQty: v.pack_qty, packUnit: v.pack_unit }, { title: cp.title, brand: cp.brand, attrs: cp.attrs, packQty: cp.attrs?.pack_qty, packUnit: cp.attrs?.pack_unit });
    const r = await this.db.query(`INSERT INTO product_links(org_id,variant_id,competitor_product_id,status,origin,mismatches,note,created_by) VALUES ($1,$2,$3,'review','manual',$4,$5,$6)
      ON CONFLICT (variant_id,competitor_product_id) DO UPDATE SET status='review', mismatches=EXCLUDED.mismatches, updated_at=now() RETURNING id`, [u.orgId, b.variantId, b.competitorProductId, JSON.stringify(mm), b.note ?? null, u.id]);
    await auditFrom(this.db, u, 'link.created', 'link', r.rows[0].id, b);
    return { id: r.rows[0].id, mismatches: mm };
  }

  @Post('links/:id/status')
  async setStatus(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    if (!can(u.role, 'match:write') && !can(u.role, 'match:approve')) throw httpErr(403, 'Bu işlem için yetkiniz yok.', 'forbidden');
    const b = parse(z.object({ status: z.enum(['approved', 'rejected', 'invalidated', 'review']), note: z.string().max(500).optional() }), body);
    const l = (await this.db.query('SELECT * FROM product_links WHERE id=$1 AND org_id=$2', [id, u.orgId])).rows[0];
    if (!l) throw httpErr(404, 'Eşleşme bulunamadı.', 'not_found');
    // Onay ve geçersiz kılma yalnızca onay yetkisi olanlarda; düzenleyici reddedebilir veya incelemeye alabilir.
    if ((b.status === 'approved' || b.status === 'invalidated') && !can(u.role, 'match:approve')) throw httpErr(403, 'Eşleşmeyi onaylama/geçersiz kılma yetkiniz yok.', 'forbidden');
    if (b.status === 'approved' && l.created_by === u.id && !can(u.role, 'match:self_approve')) throw httpErr(403, 'Kendi eklediğiniz eşleşmeyi siz onaylayamazsınız; sistem yöneticisi onaylar.', 'self_approval');
    if (b.status === 'approved' && (l.mismatches as any[]).length && !b.note?.trim()) throw httpErr(400, 'Uyuşmazlık görünen eşleşmeyi onaylamak için gerekçe yazın.', 'note_required');
    await this.db.query(`UPDATE product_links SET status=$2, note=COALESCE($3,note), reviewed_by=$4, reviewed_at=now(), updated_at=now() WHERE id=$1`, [id, b.status, b.note ?? null, u.id]);
    await auditFrom(this.db, u, `link.${b.status}`, 'link', id, { from: l.status, note: b.note, mismatches: l.mismatches });
    if (l.status === 'approved' && b.status !== 'approved') {
      // Onaydan çıkan eşleşmenin otomatik eklediği site adı eski üründen geri alınır.
      const pid = (await this.db.query('SELECT product_id FROM product_variants WHERE id=$1', [l.variant_id])).rows[0]?.product_id;
      if (pid) await unlearnSiteName(this.db, l.competitor_product_id, pid).catch(() => 0);
    }
    if (b.status === 'approved') {
      // URL'den türetilmemiş (gerçek) rakip başlığı varsa hemen site adlarına eklenir; türetilmişse ilk taramada eklenir.
      const cp = (await this.db.query('SELECT title, title_auto FROM competitor_products WHERE id=$1', [l.competitor_product_id])).rows[0];
      if (cp && !cp.title_auto) await learnSiteName(this.db, l.competitor_product_id, cp.title).catch(() => 0);
    }
    return { ok: true };
  }

  /** Toplu onay: yalnızca onay bekleyen ve uyuşmazlık uyarısı OLMAYAN eşleşmeler onaylanır (sunucuda zorlanır).
   *  Uyuşmazlık uyarılı olanlar atlanır; onları tek tek gerekçeyle onaylamak gerekir. Her kayıt için ayrı denetim kaydı yazılır. */
  @Perm('match:approve') @Post('links/bulk-approve')
  async bulkApprove(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ ids: z.array(z.string().uuid()).min(1).max(500) }), body);
    const { rows } = await this.db.query(
      `UPDATE product_links l SET status='approved', reviewed_by=$3, reviewed_at=now(), updated_at=now(), note=COALESCE(l.note,'Toplu onay')
        FROM (SELECT id, status AS prev FROM product_links WHERE id = ANY($1) AND org_id=$2 AND status IN ('review','suggested') AND jsonb_array_length(COALESCE(mismatches,'[]'::jsonb))=0 AND (created_by IS DISTINCT FROM $3 OR $4::boolean) FOR UPDATE) p
       WHERE l.id=p.id RETURNING l.id, l.competitor_product_id, p.prev`, [b.ids, u.orgId, u.id, can(u.role, 'match:self_approve')]);
    let learned = 0;
    for (const r of rows) {
      await auditFrom(this.db, u, 'link.approved', 'link', r.id, { from: r.prev, bulk: true });
      const cp = (await this.db.query('SELECT title, title_auto FROM competitor_products WHERE id=$1', [r.competitor_product_id])).rows[0];
      if (cp && !cp.title_auto) learned += await learnSiteName(this.db, r.competitor_product_id, cp.title).catch(() => 0);
    }
    const approvedIds = new Set(rows.map((r) => r.id));
    const left = b.ids.filter((id) => !approvedIds.has(id));
    const skippedMismatch = left.length ? (await this.db.query(`SELECT count(*)::int AS n FROM product_links WHERE id = ANY($1) AND org_id=$2 AND status IN ('review','suggested') AND jsonb_array_length(COALESCE(mismatches,'[]'::jsonb))>0`, [left, u.orgId])).rows[0].n : 0;
    await auditFrom(this.db, u, 'link.bulk_approved', 'link', undefined, { requested: b.ids.length, approved: rows.length, skippedMismatch });
    return { requested: b.ids.length, approved: rows.length, skippedMismatch, skippedOther: left.length - skippedMismatch, siteNamesLearned: learned };
  }

  /** Eşleşmeyi başka bir Ragyu varyantına taşı (her durumdaki eşleşme için).
   *  Onay yetkisi olan kullanıcı onaylı bir eşleşmeyi taşırsa ve yeni üründe uyuşmazlık uyarısı yoksa (ya da gerekçe verilirse) eşleşme onaylı kalır;
   *  aksi halde incelemeye düşer. Eski üründe bu eşleşmenin otomatik eklediği site adı geri alınır. */
  @Perm('match:write') @Post('links/:id/reassign')
  async reassign(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(z.object({ variantId: z.string().uuid(), note: z.string().max(500).optional() }), body);
    const l = (await this.db.query('SELECT * FROM product_links WHERE id=$1 AND org_id=$2', [id, u.orgId])).rows[0];
    const v = (await this.db.query(`SELECT v.*, p.name, p.brand, p.attrs, p.site_names FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.id=$1 AND v.org_id=$2`, [b.variantId, u.orgId])).rows[0];
    if (!l || !v) throw httpErr(404, 'Kayıt bulunamadı.', 'not_found');
    if (l.variant_id === b.variantId) throw httpErr(400, 'Eşleşme zaten bu üründe.', 'same_variant');
    const cp = (await this.db.query('SELECT * FROM competitor_products WHERE id=$1', [l.competitor_product_id])).rows[0];
    const mm = findMismatches({ title: v.name, aliases: v.site_names, brand: v.brand, attrs: v.attrs, packQty: v.pack_qty, packUnit: v.pack_unit }, { title: cp.title, brand: cp.brand, attrs: cp.attrs, packQty: cp.attrs?.pack_qty, packUnit: cp.attrs?.pack_unit });
    const oldProductId = (await this.db.query('SELECT product_id FROM product_variants WHERE id=$1', [l.variant_id])).rows[0]?.product_id;
    const keep = l.status === 'approved' && can(u.role, 'match:self_approve') && (!mm.length || !!b.note?.trim());
    const status = keep ? 'approved' : 'review';
    try {
      await this.db.query(`UPDATE product_links SET variant_id=$2, status=$3, mismatches=$4, note=COALESCE($5,note), reviewed_by=$6, reviewed_at=${keep ? 'now()' : 'NULL'}, updated_at=now() WHERE id=$1`, [id, b.variantId, status, JSON.stringify(mm), b.note?.trim() || null, keep ? u.id : null]);
    } catch (e: any) { if (e.code === '23505') throw httpErr(409, 'Bu ürün için bu rakip eşleşmesi zaten var.', 'duplicate'); throw e; }
    if (l.status === 'approved' && oldProductId && oldProductId !== v.product_id) await unlearnSiteName(this.db, l.competitor_product_id, oldProductId).catch(() => 0);
    if (keep && !cp.title_auto) await learnSiteName(this.db, l.competitor_product_id, cp.title).catch(() => 0);
    await auditFrom(this.db, u, 'link.reassigned', 'link', id, { fromVariant: l.variant_id, toVariant: b.variantId, fromStatus: l.status, toStatus: status, mismatches: mm, note: b.note });
    return { ok: true, status, mismatches: mm };
  }

  /** Eşleşmemiş rakip ürünleri için benzerlik tabanlı öneri üretir. Öneriler yalnızca "önerildi" olur; insan onayı gerekir. */
  @Perm('match:write') @Post('matching/suggest')
  async suggest(@CurrentUser() u: AuthUser) {
    const { rows: cps } = await this.db.query(`SELECT cp.* FROM competitor_products cp WHERE cp.org_id=$1 AND NOT EXISTS (SELECT 1 FROM product_links l WHERE l.competitor_product_id=cp.id)`, [u.orgId]);
    const { rows: vars } = await this.db.query(`SELECT v.id, v.pack_qty, v.pack_unit, p.name, p.brand, p.attrs, p.site_names FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.org_id=$1 AND v.active AND p.active`, [u.orgId]);
    let created = 0;
    for (const cp of cps) {
      const q = cp.attrs?.pack_qty ? { qty: cp.attrs.pack_qty, unit: cp.attrs.pack_unit } : parseQtyFromText(cp.title);
      const scored = vars.map((v) => ({ v, ...similarity({ title: v.name, aliases: v.site_names, brand: v.brand, attrs: v.attrs, packQty: v.pack_qty, packUnit: v.pack_unit }, { title: cp.title, brand: cp.brand, attrs: cp.attrs, packQty: q ? String(q.qty) : null, packUnit: q?.unit ?? null }) }))
        .filter((s) => s.score >= 0.35).sort((a, b) => b.score - a.score).slice(0, 3);
      for (const s of scored) {
        const r = await this.db.query(`INSERT INTO product_links(org_id,variant_id,competitor_product_id,status,origin,score,mismatches,created_by) VALUES ($1,$2,$3,'suggested','auto',$4,$5,$6) ON CONFLICT DO NOTHING`, [u.orgId, s.v.id, cp.id, s.score.toFixed(3), JSON.stringify(s.mismatches), u.id]);
        created += r.rowCount ?? 0;
      }
    }
    await auditFrom(this.db, u, 'matching.suggested', 'link', undefined, { created });
    return { created };
  }

  @Perm('catalog:write') @Post('competitor-products')
  async createCp(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ sourceId: z.string().uuid(), title: z.string().min(2), brand: z.string().optional(), url: z.string().optional(), packQty: z.coerce.number().positive().optional(), packUnit: unit.optional() }), body);
    const attrs = b.packQty && b.packUnit ? { pack_qty: String(b.packQty), pack_unit: b.packUnit } : {};
    const r = await this.db.query(`INSERT INTO competitor_products(org_id,source_id,title,brand,url,attrs,discovered_by) SELECT $1,s.id,$3,$4,$5,$6,'import' FROM sources s WHERE s.id=$2 AND s.org_id=$1 RETURNING id`, [u.orgId, b.sourceId, b.title, b.brand ?? null, b.url ?? null, JSON.stringify(attrs)]);
    if (!r.rowCount) throw httpErr(404, 'Kaynak bulunamadı.', 'not_found');
    await auditFrom(this.db, u, 'competitor_product.created', 'competitor_product', r.rows[0].id, { title: b.title, sourceId: b.sourceId });
    return { id: r.rows[0].id };
  }
}
