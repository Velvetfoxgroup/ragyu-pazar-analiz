import { Controller, Get, Query } from '@nestjs/common';
import { Inject } from '@nestjs/common';
import type { Pool } from 'pg';
import { topDiscounts } from '@ragyu/core';
import { DB, Perm, CurrentUser, AuthUser } from './infra';

/** En çok indirim uygulanan ürünler: giriş yapmış her kullanıcıya açıktır (yönetici kısıtı yok). */
@Perm('read') @Controller('api/top-discounts')
export class TopDiscountsController {
  constructor(@Inject(DB) private db: Pool) {}
  @Get() list(@CurrentUser() u: AuthUser, @Query('days') days?: string) { return topDiscounts(this.db, u.orgId, Number(days) || 30); }
}
