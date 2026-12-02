import { Body, Controller, Get, Inject, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import type { Pool } from 'pg';
import { similarity, parseQtyFromText } from '@ragyu/core';
import { DB, Perm, CurrentUser, AuthUser, parse, httpErr, auditFrom } from './infra';

const NEW_DAYS = 7;

/**
 * Yeni ürün keşfi: sisteme girmiş (elle, dosyayla veya otomatik) ama hiçbir Ragyu ürününe bağlanmamış rakip ürünleri,
 * en benzer Ragyu ürünü önerileriyle listeler. Öneri yalnızca öneridir: "Eşleştir" kaydı onay bekleyen eşleşme olarak açar,
 * onay yine onay yetkilisindedir. Bu liste rakip sitelerin ürün listesini kendiliğinden taramaz.
 */
@Controller('api')
export class DiscoveryController {
  constructor(@Inject(DB) private db: Pool) {}

  @Get('discovery')
  async list(@CurrentUser() u: AuthUser, @Query() q: Record<string, string>) {
    const days = q.days === 'all' ? null : [7, 30].includes(Number(q.days)) ? Number(q.days) : null;
    const dismissed = q.dismissed === '1';
    const p: any[] = [u.orgId]; let w = `cp.org_id=$1 AND NOT EXISTS (SELECT 1 FROM product_links l WHERE l.competitor_product_id=cp.id AND l.status IN ('approved','review','suggested'))
      AND cp.discovery_dismissed_at IS ${dismissed ? 'NOT NULL' : 'NULL'}`;
    if (days) { p.push(days); w += ` AND cp.created_at >= now() - ($${p.length} || ' days')::interval`; }
    if (q.sourceId) { p.push(q.sourceId); w += ` AND cp.source_id=$${p.length}`; }
    const cps = (await this.db.query(
      `SELECT cp.id, cp.title, cp.brand, cp.url, cp.attrs, cp.discovered_by, cp.created_at, cp.discovery_dismissed_at, s.id AS source_id, s.name AS source_name,
              (SELECT o.unit_price FROM price_observations o WHERE o.competitor_product_id=cp.id ORDER BY observed_at DESC LIMIT 1) AS last_unit_price
         FROM competitor_products cp JOIN sources s ON s.id=cp.source_id WHERE ${w} ORDER BY cp.created_at DESC, cp.title LIMIT 500`, p)).rows;
    const vars = (await this.db.query(`SELECT v.id, v.sku, v.pack_qty, v.pack_unit, p.name, p.brand, p.attrs, p.site_names FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.org_id=$1 AND v.active AND p.active`, [u.orgId])).rows;
    const items = cps.map((cp) => {
      const qty = cp.attrs?.pack_qty ? { qty: cp.attrs.pack_qty, unit: cp.attrs.pack_unit } : parseQtyFromText(cp.title);
      const suggestions = vars.map((v) => ({ v, ...similarity({ title: v.name, aliases: v.site_names, brand: v.brand, attrs: v.attrs, packQty: v.pack_qty, packUnit: v.pack_unit }, { title: cp.title, brand: cp.brand, attrs: cp.attrs, packQty: qty ? String(qty.qty) : null, packUnit: qty?.unit ?? null }) }))
        .filter((s) => s.score >= 0.35).sort((a, b) => b.score - a.score).slice(0, 3)
        .map((s) => ({ variantId: s.v.id, productName: s.v.name, sku: s.v.sku, packQty: s.v.pack_qty, packUnit: s.v.pack_unit, score: Math.round(s.score * 100), mismatches: s.mismatches }));
      return { id: cp.id, title: cp.title, brand: cp.brand, url: cp.url, sourceId: cp.source_id, sourceName: cp.source_name, createdAt: cp.created_at, isNew: Date.now() - new Date(cp.created_at).getTime() < NEW_DAYS * 86400_000,
        discoveredBy: cp.discovered_by, lastUnitPrice: cp.last_unit_price, dismissed: !!cp.discovery_dismissed_at, suggestions };
    });
    const newCount = Number((await this.db.query(
      `SELECT count(*) n FROM competitor_products cp WHERE cp.org_id=$1 AND cp.discovery_dismissed_at IS NULL AND cp.created_at >= now() - interval '${NEW_DAYS} days'
         AND NOT EXISTS (SELECT 1 FROM product_links l WHERE l.competitor_product_id=cp.id AND l.status IN ('approved','review','suggested'))`, [u.orgId])).rows[0].n);
    return { newDays: NEW_DAYS, newCount, total: items.length, items };
  }

  /** "Eşleştirmeyeceğim": rakip ürünü keşif listesinden kaldırır (silmez); dismissed=false ile geri alınır. */
  @Perm('match:write') @Post('discovery/:id/dismiss')
  async dismiss(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(z.object({ dismissed: z.boolean().default(true) }), body ?? {});
    const r = await this.db.query(`UPDATE competitor_products SET discovery_dismissed_at=${b.dismissed ? 'now()' : 'NULL'}, discovery_dismissed_by=${b.dismissed ? '$3' : 'NULL'} WHERE id=$1 AND org_id=$2 RETURNING id`, b.dismissed ? [id, u.orgId, u.id] : [id, u.orgId]);
    if (!r.rowCount) throw httpErr(404, 'Rakip ürünü bulunamadı.', 'not_found');
    await auditFrom(this.db, u, b.dismissed ? 'discovery.dismissed' : 'discovery.restored', 'competitor_product', id, {});
    return { ok: true };
  }
}
