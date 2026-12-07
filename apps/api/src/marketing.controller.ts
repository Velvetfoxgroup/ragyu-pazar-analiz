import { Controller, Get, Inject, Query } from '@nestjs/common';
import type { Pool } from 'pg';
import { discountCalendar, campaignOpportunities } from '@ragyu/core';
import { DB, Perm, CurrentUser, AuthUser } from './infra';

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
}
