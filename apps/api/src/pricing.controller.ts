import { Body, Controller, Get, Inject, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import type { Pool } from 'pg';
import { pricingReport, parseCostLines, tx } from '@ragyu/core';
import { DB, Perm, CurrentUser, AuthUser, parse, httpErr, auditFrom } from './infra';
import { parseFilters } from './reports.controller';

const num = (label: string, max = 1e9) => z.number({ error: `${label} sayı olmalı.` }).min(0, `${label} 0’dan küçük olamaz.`).max(max, `${label} çok büyük.`).nullable().optional();
const Settings = z.object({
  cost: num('Maliyet'), minMarginPct: num('En düşük marj', 99.9), minPrice: num('Alt limit'), maxPrice: num('Üst limit'),
  offsetPct: z.number().min(-50, 'Hedef farkı en az −%50 olabilir.').max(50, 'Hedef farkı en fazla %50 olabilir.').default(0),
}).refine((s) => s.minPrice == null || s.maxPrice == null || s.minPrice <= s.maxPrice, { message: 'Alt limit üst limitten büyük olamaz.' });

/** Fiyat önerisi ve marj. Maliyet ve marj bilgisi hassastır: salt-okunur (viewer) rol görmez. */
@Controller('api')
export class PricingController {
  constructor(@Inject(DB) private db: Pool) {}
  private guard(u: AuthUser) { if (u.role === 'viewer') throw httpErr(403, 'Maliyet ve marj bilgisini görme yetkiniz yok.', 'forbidden'); }

  @Get('pricing/suggestions')
  async suggestions(@CurrentUser() u: AuthUser, @Query() q: any) { this.guard(u); return pricingReport(this.db, u.orgId, parseFilters(q)); }

  @Perm('catalog:write') @Put('variants/:id/pricing')
  async save(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const s = parse(Settings, body);
    if (!(await this.db.query('SELECT 1 FROM product_variants WHERE id=$1 AND org_id=$2', [id, u.orgId])).rowCount) throw httpErr(404, 'Paket bulunamadı.', 'not_found');
    await this.db.query(
      `INSERT INTO variant_pricing(variant_id,org_id,cost,min_margin_pct,min_price,max_price,target_offset_pct,updated_by,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now())
       ON CONFLICT (variant_id) DO UPDATE SET cost=$3, min_margin_pct=$4, min_price=$5, max_price=$6, target_offset_pct=$7, updated_by=$8, updated_at=now()`,
      [id, u.orgId, s.cost ?? null, s.minMarginPct ?? null, s.minPrice ?? null, s.maxPrice ?? null, s.offsetPct, u.id]);
    await auditFrom(this.db, u, 'pricing.saved', 'variant', id, { hasCost: s.cost != null, minMarginPct: s.minMarginPct ?? null, minPrice: s.minPrice ?? null, maxPrice: s.maxPrice ?? null, offsetPct: s.offsetPct });
    return { ok: true };
  }

  /** Toplu maliyet: satırlar {sku, cost}. Bilinmeyen SKU ve okunamayan maliyetler raporlanır; diğerleri kaydedilir. Mevcut limitlere dokunulmaz. */
  @Perm('catalog:write') @Post('pricing/bulk-costs')
  async bulk(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ lines: z.array(z.object({ sku: z.string().max(100), cost: z.string().max(40) })).min(1, 'Satır yok.').max(3000, 'En fazla 3000 satır.') }), body);
    const { ok, bad } = parseCostLines(b.lines);
    const skus = ok.map((x) => x.sku.toLowerCase());
    const found = new Map((await this.db.query('SELECT id, lower(sku) AS sku FROM product_variants WHERE org_id=$1 AND lower(sku)=ANY($2::text[])', [u.orgId, skus])).rows.map((r) => [r.sku, r.id]));
    const unknown: { sku: string }[] = []; let saved = 0;
    await tx(this.db, async (c) => {
      for (const x of ok) {
        const id = found.get(x.sku.toLowerCase()); if (!id) { unknown.push({ sku: x.sku }); continue; }
        await c.query(`INSERT INTO variant_pricing(variant_id,org_id,cost,updated_by,updated_at) VALUES ($1,$2,$3,$4,now()) ON CONFLICT (variant_id) DO UPDATE SET cost=$3, updated_by=$4, updated_at=now()`, [id, u.orgId, x.cost, u.id]); saved++;
      }
    });
    await auditFrom(this.db, u, 'pricing.bulk_costs', 'variant', undefined, { saved, unknown: unknown.length, bad: bad.length });
    return { saved, unknown, bad };
  }
}
