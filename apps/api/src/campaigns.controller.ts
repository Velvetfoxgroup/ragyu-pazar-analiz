import { Body, Controller, Get, Inject, Post } from '@nestjs/common';
import { z } from 'zod';
import type { Pool } from 'pg';
import { scanSourceCampaigns } from '@ragyu/core';
import { DB, Perm, CurrentUser, AuthUser, parse, httpErr, auditFrom } from './infra';

const NEW_HOURS = 72;
let running = false;

/**
 * Rakip kampanyaları: sistem her gün rakip sitelerin ana sayfasındaki afiş/duyuruları okur (işçi süreci).
 * Şimdilik yalnız sistem yöneticisi (MARKETING_ADMIN_ONLY); "şimdi tara" ayrıca tarama yetkisi ister ve siteyi yormamak için aynı siteyi 30 dakikada bir kez taratır.
 */
@Perm('marketing:read') @Controller('api')
export class CampaignsController {
  constructor(@Inject(DB) private db: Pool) {}

  @Get('campaigns')
  async list(@CurrentUser() u: AuthUser) {
    const rows = (await this.db.query(
      `SELECT c.*, s.name AS source_name FROM campaigns c JOIN sources s ON s.id=c.source_id
        WHERE c.org_id=$1 AND (c.gone_at IS NULL OR c.gone_at > now() - interval '14 days') ORDER BY c.first_seen_at DESC, c.title`, [u.orgId])).rows;
    const srcs = (await this.db.query(
      `SELECT s.id, s.name, s.domain, ls.status, ls.started_at, ls.finished_at, ls.found, ls.error, ls.pages FROM sources s
         LEFT JOIN LATERAL (SELECT * FROM campaign_scans x WHERE x.source_id=s.id AND x.status<>'running' ORDER BY x.started_at DESC LIMIT 1) ls ON true
        WHERE s.org_id=$1 AND s.active ORDER BY s.name`, [u.orgId])).rows;
    const map = (c: any) => ({ id: c.id, sourceId: c.source_id, sourceName: c.source_name, title: c.title, kind: c.kind, offerText: c.offer_text, discountPct: c.discount_pct === null ? null : Number(c.discount_pct),
      endsAt: c.ends_at ? new Date(c.ends_at).toISOString().slice(0, 10) : null, linkUrl: c.link_url, imageUrl: c.image_url, pageUrl: c.page_url, textBasis: c.text_basis, imageOnly: c.image_only,
      firstSeenAt: c.first_seen_at, lastSeenAt: c.last_seen_at, goneAt: c.gone_at, isNew: !c.initial && Date.now() - new Date(c.first_seen_at).getTime() < NEW_HOURS * 3600_000 });
    const all = rows.map(map); const active = all.filter((c) => !c.goneAt);
    const lastScanAt = srcs.reduce<string | null>((m, s) => (s.started_at && (!m || new Date(s.started_at) > new Date(m)) ? s.started_at : m), null);
    return {
      newHours: NEW_HOURS,
      summary: { activeCount: active.filter((c) => c.kind === 'kampanya').length, bannerCount: active.filter((c) => c.kind === 'afis').length, newCount: active.filter((c) => c.isNew && c.kind === 'kampanya').length,
        sourcesScanned: srcs.filter((s) => s.status && s.status !== 'error').length, sourcesTotal: srcs.length, lastScanAt },
      new: active.filter((c) => c.isNew && c.kind === 'kampanya'),
      active,
      ended: all.filter((c) => c.goneAt),
      sources: srcs.map((s) => ({ sourceId: s.id, name: s.name, domain: s.domain, lastScan: s.status ? { status: s.status, at: s.started_at, found: s.found, pages: s.pages, error: s.error } : null })),
    };
  }

  /** Şimdi tara: tek bir site (sourceId) ya da tüm siteler. */
  @Perm('marketing:scan') @Post('campaigns/scan')
  async scan(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ sourceId: z.string().uuid().optional() }), body ?? {});
    if (running) throw httpErr(409, 'Bir kampanya taraması zaten sürüyor; bitince tekrar deneyin.', 'busy');
    const ids = b.sourceId ? [b.sourceId] : (await this.db.query('SELECT id FROM sources WHERE org_id=$1 AND active ORDER BY name', [u.orgId])).rows.map((r: any) => r.id);
    if (b.sourceId && !(await this.db.query('SELECT 1 FROM sources WHERE id=$1 AND org_id=$2', [b.sourceId, u.orgId])).rowCount) throw httpErr(404, 'Rakip kaynağı bulunamadı.', 'not_found');
    running = true;
    try {
      const results: any[] = []; let skipped = 0;
      for (const id of ids) {
        const recent = (await this.db.query(`SELECT 1 FROM campaign_scans WHERE source_id=$1 AND started_at > now() - interval '30 minutes' AND status<>'error'`, [id])).rowCount;
        if (recent) { skipped++; continue; }
        results.push(await scanSourceCampaigns(this.db, id, { trigger: 'manual' }));
      }
      await auditFrom(this.db, u, 'campaigns.scan', 'source', b.sourceId, { scanned: results.length, skipped });
      return { scanned: results.length, skipped, newCount: results.reduce((a, r) => a + r.newCount, 0), results };
    } finally { running = false; }
  }
}
