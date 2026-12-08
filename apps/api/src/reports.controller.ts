import { Controller, Get, Inject, Param, Query, Req, Res } from '@nestjs/common';
import type { Pool } from 'pg';
import { ReportFilters, comparison, cheapest, sellerCompare, summary, overview, periodChange, dashboard, worklist, priceChanges, unmatched, toXlsx, toCsv, heatmap, categoryReport, competitorPerformance, marketingSummary, topDiscounts, can, XlsxCol, POSITION_LABEL } from '@ragyu/core';
import { DB, COOKIE, CurrentUser, AuthUser, httpErr, auditFrom } from './infra';
import { ReportPdfService, PDF_REPORTS } from './report-pdf';

export function parseFilters(q: Record<string, string | undefined>): ReportFilters {
  const f: ReportFilters = {};
  if (q.category) f.category = q.category;
  if (q.q) f.q = q.q;
  if (q.sourceId) f.sourceId = q.sourceId;
  if (q.stock === 'in' || q.stock === 'out' || q.stock === 'all') f.stock = q.stock;
  if (q.includeShipping === '1' || q.includeShipping === 'true') f.includeShipping = true;
  if (q.priceBasis === 'list') f.priceBasis = 'list';
  if (q.asOf) { const d = new Date(q.asOf); if (!isNaN(d.getTime())) f.asOf = d; }
  return f;
}
export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const metaLines = (m: any) => [`Hazırlanma: ${new Date().toLocaleString('tr-TR')}`, `Geçerlilik anı: ${new Date(m.asOf).toLocaleString('tr-TR')}`, `Fiyat esası: ${m.priceBasis}`, `Kargo ücreti dahil: ${m.shippingIncluded ? 'EVET (kargo bilgisi olan tekliflere eklendi)' : 'HAYIR'}`, `Stok filtresi: ${m.stock}`, m.formula];
const num = (v: any) => (v === null || v === undefined ? '' : v);

@Controller('api')
export class ReportsController {
  constructor(@Inject(DB) private db: Pool, @Inject(ReportPdfService) private pdf: ReportPdfService) {}

  @Get('dashboard') dashboard(@CurrentUser() u: AuthUser, @Query() q: any) { return dashboard(this.db, u.orgId, parseFilters(q)); }
  @Get('price-changes') priceChanges(@CurrentUser() u: AuthUser, @Query() q: any) { return priceChanges(this.db, u.orgId, { windowHours: Number(q.hours) || undefined }); }
  @Get('competitor-performance') performance(@CurrentUser() u: AuthUser, @Query() q: any) { return competitorPerformance(this.db, u.orgId, { days: Number(q.days) || 30 }); }
  @Get('worklist') worklist(@CurrentUser() u: AuthUser) { return worklist(this.db, u.orgId); }
  @Get('unmatched') unmatched(@CurrentUser() u: AuthUser) { return unmatched(this.db, u.orgId); }

  @Get('reports/sales-performance')
  sales() { return { available: false, message: 'Satış verisi entegrasyonu (ör. Ticimax siparişleri) henüz bağlı değil. Bu rapor, gerçek satış verisi olmadan rakip fiyatından satış miktarı tahmin etmez.' }; }

  @Get('reports/:name')
  async report(@CurrentUser() u: AuthUser, @Param('name') name: string, @Query() q: Record<string, string>, @Res() res: any, @Req() req: any) {
    // PDF: aynı yetki (read) — raporu görebilen her rol indirebilir. İndirmeler denetim kaydına yazılır (raporlar fiyat stratejisi içerir).
    const needMarketing = () => { if (!can(u.role, 'marketing:read')) throw httpErr(403, 'Pazarlama raporu şimdilik yalnızca sistem yöneticisine açıktır.', 'forbidden'); };
    if (name === 'marketing') needMarketing();
    if (q.format === 'pdf') {
      if (!PDF_REPORTS[name]) throw httpErr(400, 'Bu rapor için PDF henüz hazır değil.', 'pdf_unsupported');
      const buf = await this.pdf.render(name, q, { name: COOKIE, value: req.cookies?.[COOKIE] });
      const { format: _f, ...filters } = q;
      await auditFrom(this.db, u, 'report.pdf_exported', 'report', undefined, { report: name, filters });
      res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${this.pdf.filenameFor(name)}"`, 'Cache-Control': 'no-store' }); return res.send(buf);
    }
    const f = parseFilters(q); const csv = q.format === 'csv'; const xlsx = q.format === 'xlsx' || csv; // csv: aynı sütunlar, “;” ayırıcılı
    if (name === 'marketing') {
      if (xlsx) throw httpErr(400, 'Pazarlama özeti için Excel/CSV çıktısı yok; PDF indirebilirsiniz.', 'xlsx_unsupported');
      const to = q.to ? new Date(q.to) : undefined; const from = q.from ? new Date(q.from) : undefined;
      if ((to && isNaN(to.getTime())) || (from && isNaN(from.getTime()))) throw httpErr(400, 'Tarih geçersiz.', 'validation');
      return res.json(await marketingSummary(this.db, u.orgId, { from, to }));
    }
    if (name === 'overview') { if (xlsx) throw httpErr(400, 'Genel özet raporu için Excel/CSV çıktısı yok; PDF indirebilirsiniz. Tabloları ilgili rapor sekmelerinden indirebilirsiniz.', 'xlsx_unsupported'); const to = q.to ? new Date(q.to) : undefined; const from = q.from ? new Date(q.from) : undefined;
      if ((to && isNaN(to.getTime())) || (from && isNaN(from.getTime()))) throw httpErr(400, 'Tarih geçersiz.', 'validation');
      const ov = await overview(this.db, u.orgId, f, { sellerSourceIds: [...(q.sellerSourceIds ?? '').split(','), q.sellerSourceId ?? ''].map((x) => x.trim()).filter(Boolean), from, to });
      // Pazarlama bölümü yalnızca yetkili rollerin yanıtına girer (şimdilik sistem yöneticisi).
      const withTop = { ...ov, topDiscounts: await topDiscounts(this.db, u.orgId, 30) };   // herkese açık bölüm
      return res.json(can(u.role, 'marketing:read') ? { ...withTop, marketing: await marketingSummary(this.db, u.orgId, { from, to }) } : withTop); }
    const send = async (title: string, meta: any, cols: XlsxCol[], rows: any[], json: any) => {
      if (!xlsx) return res.json(json);
      if (csv) { res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}.csv"` }); return res.send(toCsv(cols, rows)); }
      const buf = await toXlsx(title, metaLines(meta), cols, rows);
      res.set({ 'Content-Type': XLSX, 'Content-Disposition': `attachment; filename="${name}.xlsx"` }); return res.send(buf);
    };
    if (name === 'heatmap') {
      const r = await heatmap(this.db, u.orgId, f);
      // Excel’de hücre rengi: Ragyu pahalıysa kırmızımsı, ucuzsa yeşilimsi (±%15’te tam renk).
      const tint = (key: string) => (row: Record<string, any>) => { const v = Number(row[key]); if (row[key] === '' || row[key] == null || !Number.isFinite(v) || v === 0) return undefined; const a = Math.min(1, Math.abs(v) / 15); const mix = (c: number) => Math.round(255 - (255 - c) * (0.15 + 0.6 * a)).toString(16).padStart(2, '0').toUpperCase(); return v > 0 ? `FF${mix(0xb3)}${mix(0x26)}${mix(0x1e)}` : `FF${mix(0x1a)}${mix(0x7f)}${mix(0x4b)}`; };
      const cols: XlsxCol[] = [{ header: 'Ürün kodu', key: 'code' }, { header: 'Ürün', key: 'name', width: 34 }, { header: 'Kategori', key: 'category' }, { header: 'Paket', key: 'pack' }, { header: 'Ragyu TL/kg', key: 'own', fmt: 'try' },
        ...r.sources.flatMap((s) => [{ header: `${s.name} TL/kg`, key: `p:${s.sourceId}`, fmt: 'try' as const, width: 18 }, { header: `${s.name} fark %`, key: `d:${s.sourceId}`, fmt: 'pct' as const, width: 14, fill: tint(`d:${s.sourceId}`) }])];
      const rows = r.rows.map((x) => ({ code: x.code, name: x.name, category: x.category ?? '', pack: `${Number(x.packQty)} ${x.packUnit}`, own: x.ownUnitPrice,
        ...Object.fromEntries(r.sources.flatMap((s) => [[`p:${s.sourceId}`, x.cells[s.sourceId]?.unitPrice ?? ''], [`d:${s.sourceId}`, x.cells[s.sourceId]?.diffPct ?? '']])) }));
      return send('Fiyat ısı haritası', r.meta, cols, rows, r);
    }
    if (name === 'categories') {
      const r = await categoryReport(this.db, u.orgId, f);
      const cols: XlsxCol[] = [{ header: 'Kategori', key: 'name', width: 28 }, { header: 'Ürün sayısı', key: 'products' }, { header: 'Kıyaslanan ürün', key: 'compared' }, { header: 'Rakipten ucuz', key: 'cheaper' }, { header: 'Aynı seviyede', key: 'equal' }, { header: 'Rakipten pahalı', key: 'pricier' }, { header: 'Kıyas yok', key: 'none' },
        { header: 'Rakip ortalamasına göre ort. fark %', key: 'avg', fmt: 'pct', width: 22 }, { header: 'En düşük rakibe göre ort. fark %', key: 'min', fmt: 'pct', width: 22 }, ...r.sources.map((s) => ({ header: `${s.name} ort. fark %`, key: `s:${s.sourceId}`, fmt: 'pct' as const, width: 18 }))];
      const rows = [...r.categories, { ...r.overall, name: 'TÜMÜ' }].map((c) => ({ name: c.name, products: c.products, compared: c.compared, cheaper: c.cheaper, equal: c.equal, pricier: c.pricier, none: c.none, avg: c.avgDiffPct, min: c.avgDiffMinPct,
        ...Object.fromEntries(r.sources.map((s) => [`s:${s.sourceId}`, c.sources.find((x) => x.sourceId === s.sourceId)?.avgDiffPct ?? ''])) }));
      return send('Kategori raporu', r.meta, cols, rows, r);
    }
    if (name === 'comparison') {
      const r = await comparison(this.db, u.orgId, f);
      const srcNames = [...new Set(r.rows.flatMap((x) => x.offers.filter((o) => o.eligible).map((o) => o.sourceName)))].sort();
      const cols: XlsxCol[] = [{ header: 'Ürün kodu', key: 'code' }, { header: 'Ürün', key: 'name', width: 34 }, { header: 'Kategori', key: 'category' }, { header: 'Paket', key: 'pack' }, { header: 'Ragyu paket fiyatı', key: 'own', fmt: 'try' }, { header: 'Ragyu TL/kg', key: 'ownUnit', fmt: 'try' },
        { header: 'Konum', key: 'pos' }, { header: 'Güvenilir rakip sayısı', key: 'n' }, { header: 'En düşük TL/kg', key: 'min', fmt: 'try' }, { header: 'En ucuz satıcı', key: 'minSrc', width: 26 }, { header: 'Ortalama TL/kg', key: 'avg', fmt: 'try' }, { header: 'Fark %', key: 'diff', fmt: 'pct' },
        ...srcNames.map((s) => ({ header: `${s} TL/kg`, key: `s:${s}`, fmt: 'try' as const, width: 18 })), { header: 'Dışlanan teklif', key: 'excl', width: 40 }];
      const rows = r.rows.map((x) => ({ code: x.code, name: x.name, category: x.category, XX: x.ownUnitPrice, pos: x.position.label, n: x.stats.count, min: x.stats.min, minSrc: x.stats.minSource, avg: x.stats.avg, diff: x.position.diffPct,
        ...Object.fromEntries(srcNames.map((s) => [`s:${s}`, x.offers.find((o) => o.eligible && o.sourceName === s)?.unitPrice ?? ''])),
        excl: x.offers.filter((o) => !o.eligible).map((o) => `${o.sourceName}: ${o.excludedLabel}`).join('; ') }));
      return send('Fiyat karşılaştırma', r.meta, cols, rows, r);
    }
    if (name === 'cheapest') {
      const n = Math.min(10, Number(q.n ?? 5)); const r = await cheapest(this.db, u.orgId, f, n);
      const cols: XlsxCol[] = [{ header: 'Ürün kodu', key: 'code' }, { header: 'Ürün', key: 'name', width: 34 }, { header: 'Ragyu TL/kg', key: 'own', fmt: 'try' }, ...Array.from({ length: n }, (_, i) => [{ header: `${i + 1}. satıcı`, key: `s${i}`, width: 24 }, { header: `${i + 1}. TL/kg`, key: `p${i}`, fmt: 'try' as const }]).flat()];
      const rows = r.rows.map((x) => ({ code: x.code, name: x.name, own: x.ownUnitPrice, ...Object.fromEntries(Array.from({ length: n }, (_, i) => [[`s${i}`, x.top[i]?.sourceName ?? ''], [`p${i}`, x.top[i]?.unitPrice ?? '']]).flat()) }));
      return send(`${n} en ucuz`, r.meta, cols, rows, r);
    }
    if (name === 'seller') {
      if (!q.sellerSourceId) throw httpErr(400, 'Satıcı (sellerSourceId) seçilmedi.', 'validation');
      const r = await sellerCompare(this.db, u.orgId, q.sellerSourceId, f);
      const cols: XlsxCol[] = [{ header: 'Ürün kodu', key: 'code' }, { header: 'Ürün', key: 'name', width: 34 }, { header: 'Ragyu TL/kg', key: 'own', fmt: 'try' }, { header: 'Satıcı ürünü', key: 'title', width: 34 }, { header: 'Satıcı TL/kg', key: 'theirs', fmt: 'try' }, { header: 'Fark TL', key: 'diff', fmt: 'try' }, { header: 'Fark %', key: 'pct', fmt: 'pct' }, { header: 'Sonuç', key: 'verdict' }, { header: 'Dışlama nedeni', key: 'why', width: 28 }];
      const rows = r.rows.map((x) => ({ code: x.code, name: x.name, own: x.ownUnitPrice, title: x.offer.title, theirs: x.offer.unitPrice, diff: x.diffAbs, pct: x.diffPct, verdict: x.verdict, why: x.offer.excludedLabel ?? '' }));
      return send('Seçilen satıcı kıyası', r.meta, cols, rows, r);
    }
    if (name === 'summary') {
      const r = await summary(this.db, u.orgId, f);
      const cols: XlsxCol[] = [{ header: 'Ürün kodu', key: 'code' }, { header: 'Ürün', key: 'name', width: 34 }, { header: 'Ragyu TL/kg', key: 'own', fmt: 'try' }, { header: 'Min', key: 'min', fmt: 'try' }, { header: 'Ortalama', key: 'avg', fmt: 'try' }, { header: 'Medyan', key: 'med', fmt: 'try' }, { header: 'Maks', key: 'max', fmt: 'try' }, { header: 'Teklif sayısı', key: 'n' }, { header: 'Konum', key: 'pos' }, { header: 'Fark % (min)', key: 'diff', fmt: 'pct' }];
      const rows = r.rows.map((x) => ({ code: x.code, name: x.name, own: x.ownUnitPrice, min: x.stats.min, avg: x.stats.avg, med: x.stats.median, max: x.stats.max, n: x.stats.count, pos: x.position.label, diff: x.position.diffPct }));
      return send('Fiyat özeti', r.meta, cols, rows, r);
    }
    if (name === 'weekly') {
      const to = q.to ? new Date(q.to) : new Date(); const from = q.from ? new Date(q.from) : new Date(to.getTime() - 7 * 86400_000);
      const r = await periodChange(this.db, u.orgId, f, from, to);
      const cols: XlsxCol[] = [{ header: 'Ürün kodu', key: 'code' }, { header: 'Ürün', key: 'name', width: 34 }, { header: 'Satıcı', key: 'src', width: 24 }, { header: 'Başlangıç TL/kg', key: 's', fmt: 'try' }, { header: 'Bitiş TL/kg', key: 'e', fmt: 'try' }, { header: 'Değişim TL', key: 'c', fmt: 'try' }, { header: 'Değişim %', key: 'p', fmt: 'pct' }, { header: 'Başlangıç gözlemi', key: 'so' }, { header: 'Bitiş gözlemi', key: 'eo' }, { header: 'Not', key: 'n', width: 30 }];
      const rows = r.rows.flatMap((x) => x.changes.map((c) => ({ code: x.code, name: x.name, src: c.sourceName, s: c.startUnitPrice, e: c.endUnitPrice, c: c.change, p: c.changePct, so: c.startObservedAt ?? '', eo: c.endObservedAt ?? '', n: c.note ?? '' })));
      return send('Dönemsel fiyat değişimi', { ...r.meta, formula: `Dönem: ${from.toLocaleString('tr-TR')} → ${to.toLocaleString('tr-TR')}. Her uçta o anda geçerli (güvenilir) son gözlem kullanılır; bugünkü fiyat geçmişe uygulanmaz.` }, cols, rows, r);
    }
    throw httpErr(404, 'Rapor bulunamadı.', 'not_found');
  }
}
