import { Controller, Get, Inject, Param, Query, Res } from '@nestjs/common';
import type { Pool } from 'pg';
import { can, toXlsx, toCsv, XlsxCol, worklist, unmatched, priceChanges } from '@ragyu/core';
import { DB, CurrentUser, AuthUser, httpErr, auditFrom } from './infra';
import { XLSX } from './reports.controller';

const dtTr = (v: any) => (v ? new Date(v).toLocaleString('tr-TR') : '');
const LINK_STATUS: Record<string, string> = { suggested: 'Önerildi', review: 'İnceleme bekliyor', approved: 'Onaylandı', rejected: 'Reddedildi', invalidated: 'Geçersizleşti' };
const mism = (m: any) => (Array.isArray(m) ? m.map((x) => `${x.field}: ${x.ours} ≠ ${x.theirs}`).join('; ') : '');

interface Sheet { title: string; file: string; meta: string[]; cols: XlsxCol[]; rows: Record<string, any>[] }

/**
 * Raporlar dışındaki ana tabloların Excel/CSV çıktısı (Eşleşmeler, Kaynaklar, Günlük çalışma listesi, Fiyat değişimleri, Denetim).
 * Çıktı ekrandaki tabloyla aynı süzgeci kullanır; salt okunur ve yalnızca kendi kuruluşunun verisini verir.
 */
@Controller('api')
export class ExportController {
  constructor(@Inject(DB) private db: Pool) {}

  @Get('export/:table')
  async export(@CurrentUser() u: AuthUser, @Param('table') table: string, @Query() q: Record<string, string>, @Res() res: any) {
    const sheet = await this.build(u, table, q);
    await auditFrom(this.db, u, 'table.exported', 'export', undefined, { table, rows: sheet.rows.length, format: q.format === 'csv' ? 'csv' : 'xlsx' });
    if (q.format === 'csv') { res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${sheet.file}.csv"`, 'Cache-Control': 'no-store' }); return res.send(toCsv(sheet.cols, sheet.rows)); }
    const buf = await toXlsx(sheet.title, [`Hazırlanma: ${new Date().toLocaleString('tr-TR')}`, ...sheet.meta], sheet.cols, sheet.rows);
    res.set({ 'Content-Type': XLSX, 'Content-Disposition': `attachment; filename="${sheet.file}.xlsx"`, 'Cache-Control': 'no-store' }); return res.send(buf);
  }

  private async build(u: AuthUser, table: string, q: Record<string, string>): Promise<Sheet> {
    const org = u.orgId;
    if (table === 'links') {
      const done = q.tab === 'done';
      const st = done ? ['approved', 'rejected', 'invalidated'] : ['review', 'suggested'];
      const r = await this.db.query(
        `SELECT l.status, l.origin, l.score, l.mismatches, l.updated_at, p.name AS product_name, p.code, v.sku, v.pack_qty, v.pack_unit, cp.title AS competitor_title, cp.url AS competitor_url, s.name AS source_name, ru.display_name AS reviewed_by_name,
                (SELECT unit_price FROM price_observations o WHERE o.competitor_product_id=cp.id ORDER BY observed_at DESC LIMIT 1) AS last_unit_price
           FROM product_links l JOIN product_variants v ON v.id=l.variant_id JOIN products p ON p.id=v.product_id JOIN competitor_products cp ON cp.id=l.competitor_product_id JOIN sources s ON s.id=cp.source_id LEFT JOIN users ru ON ru.id=l.reviewed_by
          WHERE l.org_id=$1 AND l.status = ANY($2) ORDER BY l.updated_at DESC LIMIT 20000`, [org, st]);
      return { title: done ? 'Karara bağlanan eşleşmeler' : 'Onay bekleyen eşleşmeler', file: done ? 'eslesmeler-karara-baglananlar' : 'eslesmeler-onay-bekleyenler', meta: [], rows: r.rows.map((x) => ({ ...x, status: LINK_STATUS[x.status] ?? x.status, origin: x.origin === 'manual' ? 'elle' : 'otomatik öneri', pack: `${Number(x.pack_qty)} ${x.pack_unit}`, score: x.score ? Math.round(Number(x.score) * 100) : '', mism: mism(x.mismatches), at: dtTr(x.updated_at) })),
        cols: [{ header: 'Ürün kodu', key: 'code' }, { header: 'Ragyu ürünü', key: 'product_name', width: 34 }, { header: 'SKU', key: 'sku' }, { header: 'Paket', key: 'pack' }, { header: 'Rakip ürünü', key: 'competitor_title', width: 40 }, { header: 'Rakip', key: 'source_name', width: 20 }, { header: 'Rakip TL/kg', key: 'last_unit_price', fmt: 'try' },
          { header: 'Durum', key: 'status' }, { header: 'Benzerlik %', key: 'score' }, { header: 'Uyuşmazlık', key: 'mism', width: 40 }, { header: 'Kaynak', key: 'origin' }, { header: 'İnceleyen', key: 'reviewed_by_name' }, { header: 'Güncelleme', key: 'at', width: 18 }, { header: 'Rakip adresi', key: 'competitor_url', width: 50 }] };
    }
    if (table === 'unmatched-ragyu') {
      const r = await unmatched(this.db, org);
      return { title: 'Rakibi olmayan Ragyu ürünleri', file: 'eslesmeyen-ragyu-urunleri', meta: ['Onaylı rakip eşleşmesi olmayan aktif Ragyu ürünleri.'], rows: r.variants.map((x: any) => ({ ...x, pack: `${Number(x.pack_qty)} ${x.pack_unit}` })),
        cols: [{ header: 'Ürün kodu', key: 'code' }, { header: 'Ürün', key: 'name', width: 34 }, { header: 'SKU', key: 'sku' }, { header: 'Kategori', key: 'category' }, { header: 'Paket', key: 'pack' }, { header: 'Onay bekleyen eşleşme', key: 'pending_count' }] };
    }
    if (table === 'unmatched-rakip') {
      const r = await unmatched(this.db, org);
      return { title: 'Bağlanmamış rakip ürünleri', file: 'eslesmeyen-rakip-urunleri', meta: ['Hiçbir Ragyu ürününe bağlanmamış rakip ürünleri.'], rows: r.competitorProducts,
        cols: [{ header: 'Rakip', key: 'source_name', width: 20 }, { header: 'Rakip ürünü', key: 'title', width: 44 }, { header: 'Marka', key: 'brand' }, { header: 'Son TL/kg', key: 'last_unit_price', fmt: 'try' }, { header: 'Adres', key: 'url', width: 50 }] };
    }
    if (table === 'discovery') {
      const r = await this.db.query(
        `SELECT cp.title, cp.brand, cp.url, cp.created_at, s.name AS source_name, (SELECT o.unit_price FROM price_observations o WHERE o.competitor_product_id=cp.id ORDER BY observed_at DESC LIMIT 1) AS last_unit_price
           FROM competitor_products cp JOIN sources s ON s.id=cp.source_id
          WHERE cp.org_id=$1 AND cp.discovery_dismissed_at IS NULL AND NOT EXISTS (SELECT 1 FROM product_links l WHERE l.competitor_product_id=cp.id AND l.status IN ('approved','review','suggested')) ORDER BY cp.created_at DESC LIMIT 20000`, [org]);
      return { title: 'Yeni rakip ürünleri', file: 'yeni-rakip-urunleri', meta: ['Hiçbir Ragyu ürününe bağlanmamış ve yok sayılmamış rakip ürünleri.'], rows: r.rows.map((x) => ({ ...x, at: dtTr(x.created_at) })),
        cols: [{ header: 'Sisteme girdiği zaman', key: 'at', width: 18 }, { header: 'Rakip', key: 'source_name', width: 20 }, { header: 'Rakip ürünü', key: 'title', width: 44 }, { header: 'Marka', key: 'brand' }, { header: 'Son TL/kg', key: 'last_unit_price', fmt: 'try' }, { header: 'Adres', key: 'url', width: 50 }] };
    }
    if (table === 'sources') {
      const r = await this.db.query(
        `SELECT s.name, s.domain, s.adapter_key, s.active, s.check_interval_minutes, s.stale_after_hours, s.last_attempt_at, s.last_success_at,
                (SELECT count(*)::int FROM tracked_urls t WHERE t.source_id=s.id AND t.active) AS active_urls,
                (SELECT count(*)::int FROM tracked_urls t WHERE t.source_id=s.id AND t.active AND t.last_status='error') AS failing_urls,
                (SELECT count(*)::int FROM tracked_urls t WHERE t.source_id=s.id AND NOT t.active AND t.deactivated_reason IN ('manual','auto_404')) AS passive_urls,
                (SELECT count(*)::int FROM competitor_products c WHERE c.source_id=s.id) AS product_count
           FROM sources s WHERE s.org_id=$1 ORDER BY lower(s.name)`, [org]);
      const now = Date.now();
      return { title: 'Kaynaklar', file: 'kaynaklar', meta: [], rows: r.rows.map((x) => { const age = x.last_success_at ? (now - new Date(x.last_success_at).getTime()) / 3600_000 : null; return { ...x, state: !x.active ? 'Pasif' : age === null ? 'Hiç veri yok' : age > x.stale_after_hours ? 'Güncel değil' : 'Güncel', last_attempt_at: dtTr(x.last_attempt_at), last_success_at: dtTr(x.last_success_at) }; }),
        cols: [{ header: 'Kaynak', key: 'name', width: 24 }, { header: 'Alan adı', key: 'domain', width: 26 }, { header: 'Adaptör', key: 'adapter_key', width: 20 }, { header: 'Veri durumu', key: 'state' }, { header: 'Son deneme', key: 'last_attempt_at', width: 18 }, { header: 'Son başarılı kontrol', key: 'last_success_at', width: 18 },
          { header: 'İzlenen URL', key: 'active_urls' }, { header: 'Hatalı URL', key: 'failing_urls' }, { header: 'Pasif URL', key: 'passive_urls' }, { header: 'Rakip ürünü', key: 'product_count' }, { header: 'Kontrol aralığı (dk)', key: 'check_interval_minutes' }, { header: 'Eskime süresi (sa)', key: 'stale_after_hours' }] };
    }
    if (table === 'failing-urls' || table === 'passive-urls') {
      const failing = table === 'failing-urls';
      const r = await this.db.query(
        `SELECT t.url, t.last_error, t.last_attempt_at, t.last_success_at, t.not_found_count, t.deactivated_at, t.deactivated_reason, s.name AS source_name, cp.title,
                (SELECT string_agg(DISTINCT p.name, ', ') FROM product_links l JOIN product_variants v ON v.id=l.variant_id JOIN products p ON p.id=v.product_id WHERE l.competitor_product_id=t.competitor_product_id AND l.status<>'rejected') AS our_products
           FROM tracked_urls t JOIN sources s ON s.id=t.source_id JOIN competitor_products cp ON cp.id=t.competitor_product_id
          WHERE t.org_id=$1 AND ${failing ? "t.active AND t.last_status='error'" : "NOT t.active AND t.deactivated_reason IN ('manual','auto_404')"} ORDER BY s.name, cp.title LIMIT 20000`, [org]);
      return { title: failing ? 'Hata veren ürünler' : 'Pasif ürünler', file: failing ? 'hata-veren-urunler' : 'pasif-urunler', meta: [], rows: r.rows.map((x) => ({ ...x, last_attempt_at: dtTr(x.last_attempt_at), last_success_at: dtTr(x.last_success_at), deactivated_at: dtTr(x.deactivated_at), why: x.deactivated_reason === 'auto_404' ? 'Otomatik (art arda 404)' : 'Elle' })),
        cols: [{ header: 'Rakip', key: 'source_name', width: 20 }, { header: 'Rakip ürünü', key: 'title', width: 44 }, { header: 'Bizim ürünümüz', key: 'our_products', width: 34 }, ...(failing ? [{ header: 'Hata', key: 'last_error', width: 40 }, { header: 'Son deneme', key: 'last_attempt_at', width: 18 }, { header: '404 sayısı', key: 'not_found_count' }] : [{ header: 'Pasife alınma', key: 'deactivated_at', width: 18 }, { header: 'Neden', key: 'why' }, { header: 'Son hata', key: 'last_error', width: 40 }]), { header: 'Son başarılı', key: 'last_success_at', width: 18 }, { header: 'Adres', key: 'url', width: 50 }] };
    }
    if (table === 'worklist') {
      const w = await worklist(this.db, org);
      const rows: Record<string, any>[] = [
        ...w.pendingLinks.map((l: any) => ({ type: 'Onay bekleyen eşleşme', a: l.product_name, b: l.competitor_title, src: l.source_name, detail: mism(l.mismatches) || LINK_STATUS[l.status] || l.status, at: dtTr(l.created_at) })),
        ...w.failedScrapes.map((f: any) => ({ type: 'Başarısız tarama', a: '', b: f.title, src: f.source_name, detail: `${f.last_error ?? ''} (üst üste ${f.consecutive_failures} hata)`, at: dtTr(f.last_attempt_at) })),
        ...w.qtyDoubts.map((x: any) => ({ type: 'Gramaj belirsizliği', a: '', b: x.title, src: x.source_name, detail: '', at: '' })),
        ...w.pendingOverrides.map((o: any) => ({ type: 'Onay bekleyen gramaj düzeltmesi', a: '', b: o.title, src: '', detail: `${Number(o.pack_qty)} ${o.pack_unit} — ${o.reason ?? ''}`, at: dtTr(o.created_at) })),
        ...w.alerts.map((a: any) => ({ type: 'Uyarı', a: '', b: '', src: '', detail: a.message, at: dtTr(a.created_at) })),
        ...w.bigChanges.map((c: any) => ({ type: 'Önemli fiyat değişimi (≥%10, 7 gün)', a: c.name, b: '', src: c.sourceName, detail: `${c.startUnitPrice} → ${c.endUnitPrice} TL/kg (${c.changePct}%)`, at: '' })),
      ];
      return { title: 'Günlük çalışma listesi', file: 'gunluk-calisma-listesi', meta: [], rows, cols: [{ header: 'Tür', key: 'type', width: 32 }, { header: 'Ragyu ürünü', key: 'a', width: 30 }, { header: 'Rakip ürünü / ayrıntı', key: 'b', width: 40 }, { header: 'Rakip', key: 'src', width: 20 }, { header: 'Ayrıntı', key: 'detail', width: 50 }, { header: 'Zaman', key: 'at', width: 18 }] };
    }
    if (table === 'price-changes') {
      const hours = [24, 168, 720].includes(Number(q.hours)) ? Number(q.hours) : 168;
      const r = await priceChanges(this.db, org, { windowHours: hours, maxPerSource: 100000, scanLimit: 0 });
      return { title: 'Fiyat değişimleri', file: 'fiyat-degisimleri', meta: [`Dönem: son ${hours} saat`], rows: r.sources.flatMap((s) => s.changes.map((c) => ({ source: s.name, title: c.title, old: c.oldUnitPrice, nw: c.newUnitPrice, per: c.per, pct: c.changePct, at: dtTr(c.observedAt), url: c.url }))),
        cols: [{ header: 'Rakip', key: 'source', width: 20 }, { header: 'Ürün', key: 'title', width: 44 }, { header: 'Eski', key: 'old', fmt: 'try' }, { header: 'Yeni', key: 'nw', fmt: 'try' }, { header: 'Birim', key: 'per' }, { header: 'Değişim %', key: 'pct', fmt: 'pct' }, { header: 'Tarama zamanı', key: 'at', width: 18 }, { header: 'Adres', key: 'url', width: 50 }] };
    }
    if (table === 'audit') {
      if (!can(u.role, 'audit:read')) throw httpErr(403, 'Bu işlem için yetkiniz yok.', 'forbidden');
      const p: any[] = [org]; let w = 'org_id=$1';
      if (q.action) { p.push(q.action + '%'); w += ` AND action LIKE $${p.length}`; }
      if (q.actor) { p.push(`%${q.actor.toLowerCase()}%`); w += ` AND lower(actor_name) LIKE $${p.length}`; }
      const r = await this.db.query(`SELECT at, actor_name, action, entity_type, details FROM audit_log WHERE ${w} ORDER BY at DESC, id DESC LIMIT 20000`, p);
      return { title: 'Denetim kayıtları', file: 'denetim-kayitlari', meta: [], rows: r.rows.map((x) => ({ ...x, at: dtTr(x.at), details: x.details ? JSON.stringify(x.details) : '' })), cols: [{ header: 'Zaman', key: 'at', width: 20 }, { header: 'Kişi', key: 'actor_name', width: 20 }, { header: 'İşlem', key: 'action', width: 28 }, { header: 'Varlık', key: 'entity_type' }, { header: 'Ayrıntı', key: 'details', width: 80 }] };
    }
    throw httpErr(404, 'Dışa aktarılacak tablo bulunamadı.', 'not_found');
  }
}
