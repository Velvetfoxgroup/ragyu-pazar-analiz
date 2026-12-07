import { Body, Controller, Get, Inject, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import type { Pool } from 'pg';
import { discountCalendar, campaignOpportunities, stockOutOpportunities, shippingOverview, newProductNotices } from '@ragyu/core';
import { DB, Perm, CurrentUser, AuthUser, parse } from './infra';

/** Pazarlama: rakip indirim takvimi ve kampanya fırsat önerisi. Şimdilik yalnız sistem yöneticisi (MARKETING_ADMIN_ONLY). */
@Perm('marketing:read') @Controller('api/marketing')
export class MarketingController {
  constructor(@Inject(DB) private db: Pool) {}

  @Get('calendar')
  calendar(@CurrentUser() u: AuthUser, @Query('days') days?: string) { return discountCalendar(this.db, u.orgId, Number(days) || 90); }

  /** Maliyet/marj alanları salt-okunur rolden gizlenir (menü herkese açılsa bile). */
  @Get('opportunities')
  async opportunities(@CurrentUser() u: AuthUser, @Query('days') days?: string) {
    const r = await campaignOpportunities(this.db, u.orgId, Number(days) || 7);
    if (u.role === 'viewer') r.rows = r.rows.map((x) => ({ ...x, lowestPrice: null, marginAtCounter: null, note: x.limited ? 'Karşı fiyat alt sınır nedeniyle sınırlı.' : x.note }));
    return r;
  }

  /** Stoğu tükenen rakip ürünler: öne çıkma fırsatı. */
  @Get('stock-outs')
  stockOuts(@CurrentUser() u: AuthUser) { return stockOutOpportunities(this.db, u.orgId); }

  /** Rakiplerin kargo ve minimum sepet koşulu ve değişiklik geçmişi (ana sayfa yazısından okunur). */
  @Get('shipping')
  shipping(@CurrentUser() u: AuthUser) { return shippingOverview(this.db, u.orgId); }

  /** Yeni rakip ürün bildirimleri (varsayılan: okunmamışlar). */
  @Get('new-products')
  newProducts(@CurrentUser() u: AuthUser, @Query('all') all?: string) { return newProductNotices(this.db, u.orgId, all === '1'); }

  @Get('summary')
  async summary(@CurrentUser() u: AuthUser) { return { newProducts: Number((await this.db.query(`SELECT count(*) n FROM marketing_notices WHERE org_id=$1 AND read_at IS NULL`, [u.orgId])).rows[0].n) }; }

  @Post('new-products/read')
  async read(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ ids: z.array(z.string().uuid()).max(200).optional(), all: z.boolean().optional() }), body ?? {});
    const r = await this.db.query(`UPDATE marketing_notices SET read_at=now(), read_by=$2 WHERE org_id=$1 AND read_at IS NULL AND ($3::boolean OR id = ANY($4::uuid[]))`, [u.orgId, u.id, !!b.all, b.ids ?? []]);
    return { updated: r.rowCount ?? 0 };
  }
}
