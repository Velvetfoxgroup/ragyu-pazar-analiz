import { Body, Controller, Delete, Get, Inject, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import type { Pool } from 'pg';
import { DB, Perm, CurrentUser, AuthUser, parse, httpErr, auditFrom } from './infra';

const Rule = z.object({
  name: z.string().trim().max(80).optional(),
  type: z.enum(['below_own', 'change_pct']),
  thresholdPct: z.number().min(0, 'Eşik 0’dan küçük olamaz.').max(100, 'Eşik en fazla %100 olabilir.'),
  direction: z.enum(['any', 'up', 'down']).default('any'),
  productId: z.string().uuid().nullish(), sourceId: z.string().uuid().nullish(), active: z.boolean().default(true),
}).refine((r) => r.type !== 'change_pct' || r.thresholdPct > 0, { message: 'Fiyat değişim alarmında eşik 0’dan büyük olmalı.' });
const autoName = (r: z.infer<typeof Rule>) => r.type === 'below_own' ? `Rakip bizim fiyatımızın altına inerse${r.thresholdPct > 0 ? ` (%${r.thresholdPct} pay ile)` : ''}` : `Rakip fiyatı %${r.thresholdPct} ${r.direction === 'up' ? 'artarsa' : r.direction === 'down' ? 'düşerse' : 'değişirse'}`;

/** Fiyat alarmı kuralları ve bildirimleri. Bildirimleri herkes görür; kural yazma ve “okundu” işareti uyarı yetkisi (alert:resolve) ister. */
@Controller('api')
export class PriceAlertsController {
  constructor(@Inject(DB) private db: Pool) {}

  @Get('price-alerts')
  async list(@CurrentUser() u: AuthUser, @Query('status') status?: string, @Query('limit') limit?: string) {
    const lim = Math.min(500, Number(limit) || 100);
    const rows = (await this.db.query(
      `SELECT a.id, a.alert_type, a.message, a.status, a.created_at, a.comp_old_unit, a.comp_new_unit, a.own_unit, a.diff_pct, a.variant_id, a.rule_id, r.name AS rule_name,
              s.name AS source_name, cp.title AS competitor_title, p.id AS product_id, p.code AS product_code, p.name AS product_name
         FROM price_alert_events a JOIN competitor_products cp ON cp.id=a.competitor_product_id JOIN sources s ON s.id=cp.source_id JOIN price_alert_rules r ON r.id=a.rule_id
         LEFT JOIN product_variants v ON v.id=a.variant_id LEFT JOIN products p ON p.id=v.product_id
        WHERE a.org_id=$1 AND ($2::text IS NULL OR a.status=$2) ORDER BY a.created_at DESC LIMIT ${lim}`, [u.orgId, status === 'open' || status === 'read' ? status : null])).rows;
    return { rows };
  }
  @Get('price-alerts/summary')
  async summary(@CurrentUser() u: AuthUser) {
    return { open: Number((await this.db.query(`SELECT count(*) n FROM price_alert_events WHERE org_id=$1 AND status='open'`, [u.orgId])).rows[0].n) };
  }
  @Perm('alert:resolve') @Post('price-alerts/read')
  async read(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ ids: z.array(z.string().uuid()).max(500).optional(), all: z.boolean().optional() }), body);
    if (!b.all && !b.ids?.length) throw httpErr(400, 'Okundu işaretlenecek alarm seçilmedi.', 'validation');
    const r = await this.db.query(`UPDATE price_alert_events SET status='read', read_at=now(), read_by=$2 WHERE org_id=$1 AND status='open' AND ($3::boolean OR id = ANY($4::uuid[]))`, [u.orgId, u.id, !!b.all, b.ids ?? []]);
    await auditFrom(this.db, u, 'price_alert.read', 'price_alert', undefined, { count: r.rowCount, all: !!b.all });
    return { updated: r.rowCount };
  }

  @Get('price-alert-rules')
  async rules(@CurrentUser() u: AuthUser) {
    return (await this.db.query(
      `SELECT r.*, p.name AS product_name, s.name AS source_name, (SELECT count(*)::int FROM price_alert_events a WHERE a.rule_id=r.id) AS alert_count
         FROM price_alert_rules r LEFT JOIN products p ON p.id=r.product_id LEFT JOIN sources s ON s.id=r.source_id WHERE r.org_id=$1 ORDER BY r.created_at`, [u.orgId])).rows;
  }
  private async check(u: AuthUser, r: z.infer<typeof Rule>) {
    if (r.productId && !(await this.db.query('SELECT 1 FROM products WHERE id=$1 AND org_id=$2', [r.productId, u.orgId])).rowCount) throw httpErr(404, 'Ürün bulunamadı.', 'not_found');
    if (r.sourceId && !(await this.db.query('SELECT 1 FROM sources WHERE id=$1 AND org_id=$2', [r.sourceId, u.orgId])).rowCount) throw httpErr(404, 'Rakip bulunamadı.', 'not_found');
  }
  @Perm('alert:resolve') @Post('price-alert-rules')
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const r = parse(Rule, body); await this.check(u, r);
    const row = (await this.db.query(`INSERT INTO price_alert_rules(org_id,name,rule_type,threshold_pct,direction,product_id,source_id,active,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [u.orgId, r.name || autoName(r), r.type, r.thresholdPct, r.type === 'below_own' ? 'any' : r.direction, r.productId ?? null, r.sourceId ?? null, r.active, u.id])).rows[0];
    await auditFrom(this.db, u, 'price_alert_rule.created', 'price_alert_rule', row.id, r); return { id: row.id };
  }
  @Perm('alert:resolve') @Put('price-alert-rules/:id')
  async update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const r = parse(Rule, body); await this.check(u, r);
    const x = await this.db.query(`UPDATE price_alert_rules SET name=$3, rule_type=$4, threshold_pct=$5, direction=$6, product_id=$7, source_id=$8, active=$9 WHERE id=$1 AND org_id=$2`,
      [id, u.orgId, r.name || autoName(r), r.type, r.thresholdPct, r.type === 'below_own' ? 'any' : r.direction, r.productId ?? null, r.sourceId ?? null, r.active]);
    if (!x.rowCount) throw httpErr(404, 'Kural bulunamadı.', 'not_found');
    await auditFrom(this.db, u, 'price_alert_rule.updated', 'price_alert_rule', id, r); return { ok: true };
  }
  @Perm('alert:resolve') @Delete('price-alert-rules/:id')
  async remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const x = await this.db.query('DELETE FROM price_alert_rules WHERE id=$1 AND org_id=$2', [id, u.orgId]);
    if (!x.rowCount) throw httpErr(404, 'Kural bulunamadı.', 'not_found');
    await auditFrom(this.db, u, 'price_alert_rule.deleted', 'price_alert_rule', id, {}); return { ok: true };
  }
}
