import { Controller, Delete, Get, Inject, Param, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { parse as parseCsv } from 'csv-parse/sync';
import type { Pool } from 'pg';
import { listEvents, seasonReport, parseHistoryRows, tx } from '@ragyu/core';
import { DB, Perm, CurrentUser, AuthUser, httpErr, auditFrom } from './infra';

/** Mevsim / bayram analizi ve geçmiş yıl fiyat yükleme. Okuma herkese açık; yükleme/silme katalog yazma yetkisi ister. */
@Controller('api')
export class SeasonController {
  constructor(@Inject(DB) private db: Pool) {}

  @Get('season/events')
  async events(@CurrentUser() u: AuthUser) {
    const hist = (await this.db.query('SELECT min(price_date) AS a, max(price_date) AS b, count(*)::int AS n FROM season_history WHERE org_id=$1', [u.orgId])).rows[0];
    const obs = (await this.db.query(`SELECT min(observed_at) AS a FROM price_observations WHERE org_id=$1 AND quality='ok'`, [u.orgId])).rows[0];
    return { events: listEvents(), history: { rows: hist.n, from: hist.a, to: hist.b }, dataSince: obs.a };
  }
  @Get('season/report')
  async report(@CurrentUser() u: AuthUser, @Query('event') event: string) {
    const r = await seasonReport(this.db, u.orgId, String(event ?? ''));
    if (!r) throw httpErr(404, 'Özel gün bulunamadı.', 'not_found'); return r;
  }
  @Get('season/history')
  async batches(@CurrentUser() u: AuthUser) {
    return (await this.db.query(`SELECT b.id, b.filename, b.row_count, b.date_from, b.date_to, b.created_at, us.display_name AS created_by_name FROM season_history_batches b LEFT JOIN users us ON us.id=b.created_by WHERE b.org_id=$1 ORDER BY b.created_at DESC`, [u.orgId])).rows;
  }

  /** CSV: Tarih; Rakip; Ürün Kodu; TL/kg. Rakip adı ve ürün kodu sorgu anında eşleşir; eşleşmeyenler analizde görünmez ama yanıtta bildirilir. */
  @Perm('catalog:write') @Post('season/history/import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  async importHistory(@CurrentUser() u: AuthUser, @UploadedFile() file: any) {
    if (!file) throw httpErr(400, 'Dosya yüklenmedi.', 'no_file');
    const text = file.buffer.toString('utf8').replace(/^﻿/, ''); const first = text.split('\n')[0] ?? '';
    const delim = (first.match(/;/g)?.length ?? 0) >= (first.match(/,/g)?.length ?? 0) && first.includes(';') ? ';' : first.includes('\t') ? '\t' : ',';
    let raw: string[][]; try { raw = parseCsv(text, { delimiter: delim, relax_column_count: true, skip_empty_lines: true }); } catch (e: any) { throw httpErr(400, `CSV okunamadı: ${e.message}`, 'bad_file'); }
    const { ok, bad, headerError } = parseHistoryRows(raw);
    if (headerError) throw httpErr(400, headerError, 'bad_header');
    if (!ok.length) throw httpErr(400, 'Yüklenecek geçerli satır bulunamadı.', 'empty');
    const names = new Set((await this.db.query('SELECT lower(name) n FROM sources WHERE org_id=$1', [u.orgId])).rows.map((r) => r.n));
    const codes = new Set((await this.db.query('SELECT lower(code) c FROM products WHERE org_id=$1', [u.orgId])).rows.map((r) => r.c));
    const unknownSources = [...new Set(ok.filter((x) => !names.has(x.source.toLowerCase())).map((x) => x.source))]; const unknownCodes = [...new Set(ok.filter((x) => !codes.has(x.code.toLowerCase())).map((x) => x.code))];
    const dates = ok.map((x) => x.date).sort();
    const batch = await tx(this.db, async (c) => {
      const b = (await c.query(`INSERT INTO season_history_batches(org_id,filename,row_count,date_from,date_to,created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [u.orgId, String(file.originalname ?? '').slice(0, 200), ok.length, dates[0], dates[dates.length - 1], u.id])).rows[0];
      for (let i = 0; i < ok.length; i += 1000) {
        const part = ok.slice(i, i + 1000);
        await c.query(`INSERT INTO season_history(org_id,batch_id,price_date,source_name,product_code,unit_price) SELECT $1,$2,x.d::date,x.s,x.c,x.p::numeric FROM unnest($3::text[],$4::text[],$5::text[],$6::text[]) AS x(d,s,c,p)`,
          [u.orgId, b.id, part.map((x) => x.date), part.map((x) => x.source), part.map((x) => x.code), part.map((x) => x.price)]);
      }
      return b;
    });
    await auditFrom(this.db, u, 'season.history_imported', 'season_history_batch', batch.id, { rows: ok.length, bad: bad.length });
    return { batchId: batch.id, inserted: ok.length, bad: bad.slice(0, 50), badCount: bad.length, unknownSources, unknownCodes: unknownCodes.slice(0, 50), unknownCodeCount: unknownCodes.length, from: dates[0], to: dates[dates.length - 1] };
  }
  @Perm('catalog:write') @Delete('season/history/:id')
  async remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const x = await this.db.query('DELETE FROM season_history_batches WHERE id=$1 AND org_id=$2', [id, u.orgId]);
    if (!x.rowCount) throw httpErr(404, 'Yükleme bulunamadı.', 'not_found');
    await auditFrom(this.db, u, 'season.history_deleted', 'season_history_batch', id, {}); return { ok: true };
  }
}
