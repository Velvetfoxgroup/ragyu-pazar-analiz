import { Body, Controller, Get, Inject, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import type { Pool } from 'pg';
import { scanSourceCampaigns, ocrAvailable, campaignSpecialDays, SPECIAL_DAY_LABELS, eventsForYear } from '@ragyu/core';
import { DB, Perm, CurrentUser, AuthUser, parse, httpErr, auditFrom } from './infra';

const NEW_HOURS = 72;
let running = false;

const mapCampaign = (c: any) => ({ id: c.id, sourceId: c.source_id, sourceName: c.source_name, title: c.title, kind: c.kind, offerText: c.offer_text, discountPct: c.discount_pct === null ? null : Number(c.discount_pct),
      endsAt: c.ends_at ? new Date(c.ends_at).toISOString().slice(0, 10) : null, linkUrl: c.link_url, imageUrl: c.image_url, pageUrl: c.page_url, textBasis: c.text_basis, imageOnly: c.image_only, description: c.description, productCount: c.product_count, matched: c.matched ?? [], detailAt: c.detail_fetched_at,
      firstSeenAt: c.first_seen_at, lastSeenAt: c.last_seen_at, goneAt: c.gone_at, specialDays: campaignSpecialDays(c).map((key) => ({ key, label: SPECIAL_DAY_LABELS[key] })), isNew: !c.initial && Date.now() - new Date(c.first_seen_at).getTime() < NEW_HOURS * 3600_000 });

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
      `SELECT c.*, s.name AS source_name, o.text AS ocr_text FROM campaigns c JOIN sources s ON s.id=c.source_id LEFT JOIN image_ocr o ON o.source_id=c.source_id AND o.image_url=c.image_url
        WHERE c.org_id=$1 AND c.kind='kampanya' AND (c.gone_at IS NULL OR c.gone_at > now() - interval '14 days') ORDER BY c.first_seen_at DESC, c.title`, [u.orgId])).rows;
    const srcs = (await this.db.query(
      `SELECT s.id, s.name, s.domain, ls.status, ls.started_at, ls.finished_at, ls.found, ls.error, ls.pages FROM sources s
         LEFT JOIN LATERAL (SELECT * FROM campaign_scans x WHERE x.source_id=s.id AND x.status<>'running' ORDER BY x.started_at DESC LIMIT 1) ls ON true
        WHERE s.org_id=$1 AND s.active ORDER BY s.name`, [u.orgId])).rows;
    const unreadable = (await this.db.query(
      `SELECT o.image_url, o.link_url, o.page_url, o.status, s.name AS source_name FROM image_ocr o JOIN sources s ON s.id=o.source_id
        WHERE o.org_id=$1 AND o.status IN ('low','empty') AND o.last_seen_at > now() - interval '3 days' ORDER BY s.name, o.read_at DESC LIMIT 30`, [u.orgId])).rows
      .map((r: any) => ({ imageUrl: r.image_url, linkUrl: r.link_url ?? r.page_url, sourceName: r.source_name, reason: r.status === 'low' ? 'Yazı net okunamadı' : 'Üzerinde okunabilir yazı yok' }));
    const all = rows.map(mapCampaign); const active = all.filter((c) => !c.goneAt);
    const lastScanAt = srcs.reduce<string | null>((m, s) => (s.started_at && (!m || new Date(s.started_at) > new Date(m)) ? s.started_at : m), null);
    return {
      newHours: NEW_HOURS, ocrAvailable: await ocrAvailable(), unreadable,
      summary: { activeCount: active.length, newCount: active.filter((c) => c.isNew).length, matchedCount: active.filter((c) => c.matched.length > 0).length,
        sourcesScanned: srcs.filter((s) => s.status && s.status !== 'error').length, sourcesTotal: srcs.length, lastScanAt },
      new: active.filter((c) => c.isNew),
      active,
      ended: all.filter((c) => c.goneAt),
      sources: srcs.map((s) => ({ sourceId: s.id, name: s.name, domain: s.domain, lastScan: s.status ? { status: s.status, at: s.started_at, found: s.found, pages: s.pages, error: s.error } : null })),
    };
  }

  /** Özel güne göre kampanyalar: başlık/açıklama/afiş yazısında özel gün adı geçenler (Yılbaşı, Bayram, Black Friday ...). Biten kampanyalar da dahildir (son 1 yıl). */
  @Get('campaigns/special-days')
  async specialDays(@CurrentUser() u: AuthUser) {
    const all = await this.tagged(u.orgId, `c.last_seen_at > now() - interval '1 year'`);
    const days = [...Object.keys(SPECIAL_DAY_LABELS)].map((key) => ({ key, label: SPECIAL_DAY_LABELS[key], campaigns: all.filter((c) => c.specialDays.some((x) => x.key === key)) })).filter((d) => d.campaigns.length);
    return { days };
  }

  /** Mevsim ve bayram analizi için: seçilen özel güne (örn. yilbasi-2026) ait kampanyalar. Hazırlık dönemi başlamadan 45 gün öncesinden bitişten 3 gün sonrasına kadar görülenler. */
  @Get('campaigns/by-event')
  async byEvent(@CurrentUser() u: AuthUser, @Query('event') event: string) {
    const m = /^([a-z0-9_]+)-(\d{4})$/.exec(String(event ?? ''));
    const e = m ? eventsForYear(Number(m[2])).find((x) => x.key === m[1]) : null;
    if (!m || !e) throw httpErr(404, 'Özel gün bulunamadı.', 'not_found');
    const from = new Date(new Date(e.windowStart + 'T00:00:00Z').getTime() - 45 * 86400_000).toISOString().slice(0, 10);
    const to = new Date(new Date(e.end + 'T00:00:00Z').getTime() + 3 * 86400_000).toISOString().slice(0, 10);
    const list = (await this.tagged(u.orgId, `c.last_seen_at >= '${from}'::date AND c.first_seen_at < '${to}'::date + 1`)).filter((c) => c.specialDays.some((x) => x.key === e.key));
    return { key: e.key, label: e.label, from, to, campaigns: list };
  }

  private async tagged(orgId: string, cond: string) {
    const rows = (await this.db.query(
      `SELECT c.*, s.name AS source_name, o.text AS ocr_text FROM campaigns c JOIN sources s ON s.id=c.source_id LEFT JOIN image_ocr o ON o.source_id=c.source_id AND o.image_url=c.image_url
        WHERE c.org_id=$1 AND c.kind='kampanya' AND ${cond} ORDER BY c.first_seen_at DESC, c.title`, [orgId])).rows;
    return rows.map(mapCampaign).filter((c) => c.specialDays.length);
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
