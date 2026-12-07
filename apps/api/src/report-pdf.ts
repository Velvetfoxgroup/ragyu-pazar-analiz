import { Injectable } from '@nestjs/common';
import puppeteer from 'puppeteer-core';
import { httpErr } from './infra';

/** PDF çıktısı olan raporlar (web tarafında apps/web/src/components/reports/registry.tsx ile aynı adlar). */
export const PDF_REPORTS: Record<string, { file: string }> = { comparison: { file: 'urun-karsilastirma' }, overview: { file: 'genel-ozet' }, cheapest: { file: 'en-ucuz-saticilar' }, seller: { file: 'satici-kiyas' }, summary: { file: 'fiyat-ozeti' }, weekly: { file: 'donemsel-fiyat-degisimi' }, heatmap: { file: 'fiyat-isi-haritasi' }, categories: { file: 'kategori-raporu' }, marketing: { file: 'haftalik-pazarlama-ozeti' } };
/** Baskı sayfasına iletilen süzgeç parametreleri (başka hiçbir parametre iletilmez). */
const FILTER_KEYS = ['category', 'q', 'stock', 'includeShipping', 'priceBasis', 'sellerSourceId', 'sellerSourceIds', 'sections', 'from', 'to'];

const FOOTER = `<div style="font:8px 'Liberation Sans','DejaVu Sans',sans-serif;color:#56607a;width:100%;padding:0 12mm;display:flex;justify-content:space-between"><span>Ragyu Kasap+ · Rakip fiyat ve pazar analizi</span><span>Sayfa <span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`;

/**
 * Raporu, web uygulamasının baskı sayfasını (/rapor-pdf) başsız Chromium ile açarak PDF'e çevirir; ekran ile PDF aynı bileşenlerden çıkar.
 * Kullanıcının oturum çerezi yalnızca iç ağdaki web adresine verilir; Chromium başka adreslere istek atamaz.
 */
@Injectable()
export class ReportPdfService {
  private active = 0; private waiters: (() => void)[] = [];
  private readonly max = Number(process.env.PDF_CONCURRENCY ?? 2);
  private get webUrl() { return (process.env.WEB_URL ?? 'http://localhost:3000').replace(/\/$/, ''); }

  private async slot<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) await new Promise<void>((r) => this.waiters.push(r));
    this.active++;
    try { return await fn(); } finally { this.active--; this.waiters.shift()?.(); }
  }

  filenameFor(report: string) { return `${PDF_REPORTS[report].file}-${new Date().toISOString().slice(0, 10)}.pdf`; }

  render(report: string, query: Record<string, string | undefined>, sessionCookie: { name: string; value: string }): Promise<Buffer> {
    if (!PDF_REPORTS[report]) throw httpErr(400, 'Bu rapor için PDF henüz hazır değil.', 'pdf_unsupported');
    const sp = new URLSearchParams({ report });
    for (const k of FILTER_KEYS) if (query[k]) sp.set(k, String(query[k]));
    return this.slot(async () => {
      const origin = new URL(this.webUrl).origin;
      const browser = await puppeteer.launch({
        executablePath: process.env.CHROMIUM_PATH ?? process.env.PUPPETEER_EXECUTABLE_PATH ?? '/usr/bin/chromium', headless: true,
        // Konteyner içinde çalıştığı için kullanıcı alanı sandbox'ı kapalıdır; sayfa yalnızca kendi iç adresimizi açabilir (aşağıdaki istek süzgeci).
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--font-render-hinting=none', '--lang=tr-TR'],
        env: { ...process.env, HOME: '/tmp' },
      }).catch(() => { throw httpErr(503, 'PDF üretici (Chromium) başlatılamadı. Yöneticiye başvurun.', 'pdf_unavailable'); });
      try {
        const page = await browser.newPage();
        await page.setViewport({ width: 1100, height: 800, deviceScaleFactor: 1 });
        await page.setRequestInterception(true);
        page.on('request', (r) => { const u = r.url(); (u.startsWith(origin + '/') || u.startsWith('data:') || u.startsWith('blob:')) ? r.continue() : r.abort(); });
        await page.setExtraHTTPHeaders({ 'Accept-Language': 'tr-TR,tr;q=0.9' });
        await page.setCookie({ name: sessionCookie.name, value: sessionCookie.value, url: origin, httpOnly: true, sameSite: 'Strict' });
        await page.goto(`${origin}/rapor-pdf?${sp}`, { waitUntil: 'networkidle0', timeout: 60_000 });
        await page.waitForSelector('body[data-report-ready="1"], body[data-report-error]', { timeout: 60_000 });
        const error = await page.$eval('body', (b) => b.getAttribute('data-report-error'));
        if (error) throw httpErr(502, `Rapor PDF’i hazırlanamadı: ${error}`, 'pdf_failed');
        await page.emulateMediaType('print');
        const pdf = await page.pdf({ format: 'A4', landscape: true, printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: FOOTER, margin: { top: '12mm', bottom: '16mm', left: '10mm', right: '10mm' } });
        return Buffer.from(pdf);
      } catch (e: any) {
        if (e?.getStatus) throw e;
        throw httpErr(502, 'Rapor PDF’i hazırlanamadı (zaman aşımı veya tarayıcı hatası).', 'pdf_failed');
      } finally { await browser.close().catch(() => {}); }
    });
  }
}
