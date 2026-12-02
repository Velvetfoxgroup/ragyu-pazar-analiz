import { Body, Controller, Get, Inject, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import type { Pool } from 'pg';
import { comparison, priceChanges } from '@ragyu/core';
import { DB, CurrentUser, AuthUser, parse, httpErr } from './infra';

const MAX_SELECTION = 20; const DEFAULT_COUNT = 8;

/**
 * Mobil özet ekranı (/mobil). Giriş yapan her rol görür; maliyet/marj gibi alanlar bu yanıtlarda hiç yoktur (yalnızca rakip fiyatı ve Ragyu satış fiyatı).
 * Seçim kullanıcıya özeldir (user_mobile_selection).
 */
@Controller('api')
export class MobileController {
  constructor(@Inject(DB) private db: Pool) {}

  /** Son 24 saatin en önemli değişimleri: en büyük fiyat değişimleri, yeni stoksuz kalanlar, alarmlar. */
  @Get('mobile/summary')
  async summary(@CurrentUser() u: AuthUser) {
    const pc = await priceChanges(this.db, u.orgId, { windowHours: 24, maxPerSource: 500 });
    const all = pc.sources.flatMap((s) => s.changes).sort((a, b) => Math.abs(Number(b.changePct)) - Math.abs(Number(a.changePct)));
    const top = all.slice(0, 5);
    const names = top.length ? (await this.db.query(
      `SELECT DISTINCT ON (t.id) t.id AS tracked_url_id, p.name FROM tracked_urls t JOIN product_links l ON l.competitor_product_id=t.competitor_product_id AND l.status='approved'
         JOIN product_variants v ON v.id=l.variant_id JOIN products p ON p.id=v.product_id WHERE t.id = ANY($1::uuid[]) ORDER BY t.id, l.created_at`, [top.map((c) => c.trackedUrlId)])).rows : [];
    const nameOf = new Map(names.map((r) => [r.tracked_url_id, r.name]));
    const stockouts = (await this.db.query(
      `SELECT e.occurred_at, cp.title, s.name AS source_name,
              (SELECT p.name FROM product_links l JOIN product_variants v ON v.id=l.variant_id JOIN products p ON p.id=v.product_id WHERE l.competitor_product_id=cp.id AND l.status='approved' ORDER BY l.created_at LIMIT 1) AS product_name
         FROM price_events e JOIN competitor_products cp ON cp.id=e.competitor_product_id JOIN sources s ON s.id=cp.source_id
        WHERE e.org_id=$1 AND e.event_type='stock_out' AND NOT e.is_initial AND e.occurred_at >= now() - interval '24 hours'
          AND NOT EXISTS (SELECT 1 FROM price_events e2 WHERE e2.tracked_url_id=e.tracked_url_id AND e2.event_type='stock_in' AND e2.occurred_at > e.occurred_at)
        ORDER BY e.occurred_at DESC LIMIT 20`, [u.orgId])).rows;
    const al = (await this.db.query(
      `SELECT a.id, a.message, a.status, a.created_at, s.name AS source_name, p.name AS product_name
         FROM price_alert_events a JOIN competitor_products cp ON cp.id=a.competitor_product_id JOIN sources s ON s.id=cp.source_id
         LEFT JOIN product_variants v ON v.id=a.variant_id LEFT JOIN products p ON p.id=v.product_id
        WHERE a.org_id=$1 AND a.created_at >= now() - interval '24 hours' ORDER BY a.created_at DESC LIMIT 20`, [u.orgId])).rows;
    return {
      generatedAt: new Date().toISOString(), windowHours: 24,
      changes: { total: pc.totals.changed, items: top.map((c) => ({ title: nameOf.get(c.trackedUrlId) ?? c.title, source: c.sourceName, oldUnitPrice: c.oldUnitPrice, newUnitPrice: c.newUnitPrice, per: c.per, changePct: c.changePct, direction: c.direction, at: c.observedAt })) },
      stockouts: { total: stockouts.length, items: stockouts.slice(0, 5).map((r) => ({ title: r.product_name ?? r.title, source: r.source_name, at: r.occurred_at })) },
      alerts: { total: al.length, unread: al.filter((a) => a.status === 'open').length, items: al.slice(0, 5).map((a) => ({ id: a.id, message: a.message, product: a.product_name, source: a.source_name, status: a.status, at: a.created_at })) },
    };
  }

  /** Seçili (yoksa en çok eşleşmesi olan) ürünlerin rakip fiyat karşılaştırması. */
  @Get('mobile/compare')
  async compare(@CurrentUser() u: AuthUser) {
    const sel = (await this.db.query(`SELECT variant_id FROM user_mobile_selection WHERE user_id=$1 ORDER BY position, created_at`, [u.id])).rows.map((r) => r.variant_id as string);
    const custom = sel.length > 0;
    const ids = custom ? sel : (await this.db.query(
      `SELECT v.id FROM product_variants v JOIN products p ON p.id=v.product_id JOIN product_links l ON l.variant_id=v.id AND l.status='approved'
        WHERE v.org_id=$1 AND v.active AND p.active GROUP BY v.id, p.name ORDER BY count(*) DESC, p.name LIMIT ${DEFAULT_COUNT}`, [u.orgId])).rows.map((r) => r.id as string);
    const rep = await comparison(this.db, u.orgId, {});
    const byId = new Map(rep.rows.map((r) => [r.variantId, r]));
    const rows = ids.flatMap((id) => { const r = byId.get(id); return r ? [r] : []; }).map((r) => ({
      variantId: r.variantId, name: r.name, packQty: r.packQty, packUnit: r.packUnit, ownUnitPrice: r.ownUnitPrice, per: r.per,
      position: { key: r.position.key, label: r.position.label, diffPct: r.position.diffPct }, minUnitPrice: r.stats.min, minSource: r.stats.minSource, offerCount: r.stats.count,
      offers: r.offers.filter((o) => o.eligible).slice(0, 4).map((o) => ({ source: o.sourceName, unitPrice: o.unitPrice, inStock: o.inStock })),
    }));
    return { custom, rows };
  }

  @Get('mobile/selection')
  async selection(@CurrentUser() u: AuthUser) {
    const rows = (await this.db.query(
      `SELECT v.id AS variant_id, p.name, v.pack_qty, v.pack_unit FROM user_mobile_selection s JOIN product_variants v ON v.id=s.variant_id JOIN products p ON p.id=v.product_id
        WHERE s.user_id=$1 AND v.org_id=$2 ORDER BY s.position, s.created_at`, [u.id, u.orgId])).rows;
    return { items: rows.map((r) => ({ variantId: r.variant_id, name: r.name, packQty: r.pack_qty, packUnit: r.pack_unit })), max: MAX_SELECTION };
  }

  @Put('mobile/selection')
  async save(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ variantIds: z.array(z.string().uuid()).max(MAX_SELECTION, `En fazla ${MAX_SELECTION} ürün seçebilirsiniz.`) }), body);
    const ids = [...new Set(b.variantIds)];
    if (ids.length) {
      const ok = (await this.db.query(`SELECT id FROM product_variants WHERE org_id=$1 AND id = ANY($2::uuid[])`, [u.orgId, ids])).rows.length;
      if (ok !== ids.length) throw httpErr(400, 'Seçilen ürünlerden biri bulunamadı.', 'validation');
    }
    const c = await this.db.connect();
    try {
      await c.query('BEGIN'); await c.query(`DELETE FROM user_mobile_selection WHERE user_id=$1`, [u.id]);
      for (const [i, id] of ids.entries()) await c.query(`INSERT INTO user_mobile_selection(user_id, variant_id, position) VALUES ($1,$2,$3)`, [u.id, id, i]);
      await c.query('COMMIT');
    } catch (e) { await c.query('ROLLBACK').catch(() => 0); throw e; } finally { c.release(); }
    return { saved: ids.length };
  }

  /** Seçim ekranındaki ürün araması (ad / kod). */
  @Get('mobile/search')
  async search(@CurrentUser() u: AuthUser, @Query('q') q?: string) {
    const term = (q ?? '').trim().toLocaleLowerCase('tr-TR'); if (term.length < 2) return { items: [] };
    const rows = (await this.db.query(
      `SELECT v.id AS variant_id, p.name, v.pack_qty, v.pack_unit FROM product_variants v JOIN products p ON p.id=v.product_id
        WHERE v.org_id=$1 AND v.active AND p.active AND (lower(p.name) LIKE $2 OR lower(p.code) LIKE $2) ORDER BY p.name, v.pack_qty LIMIT 20`, [u.orgId, `%${term}%`])).rows;
    return { items: rows.map((r) => ({ variantId: r.variant_id, name: r.name, packQty: r.pack_qty, packUnit: r.pack_unit })) };
  }
}
