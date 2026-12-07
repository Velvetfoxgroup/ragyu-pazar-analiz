/**
 * Kampanya okuma teşhisi: bir rakip sayfasını okur, bulunan kampanyaları ve kargo koşulunu YAZAR (veritabanına dokunmaz).
 *   docker compose exec api node_modules/.bin/tsx packages/core/src/cli/campaign-debug.ts https://www.etineniyisi.com/ [kaydet.html]
 * İkinci argüman verilirse sayfanın HTML'i o dosyaya da kaydedilir (geliştiriciye göndermek için).
 */
import { writeFileSync } from 'node:fs';
import { safeFetch } from '../ssrf';
import { extractCampaigns, extractCampaignDetail, findCampaignPage } from '../campaigns';
import { parseShipping, pageText } from '../rival-status';

async function main() {
  const url = process.argv[2]; if (!url) { console.error('Kullanım: campaign-debug.ts <adres> [kaydet.html]'); process.exit(1); }
  const res = await safeFetch(url, { timeoutMs: 20000, maxBytes: 3 * 1024 * 1024 });
  console.log(`HTTP ${res.status}, ${res.body.length} bayt, son adres: ${res.finalUrl}`);
  if (process.argv[3]) { writeFileSync(process.argv[3], res.body); console.log(`HTML kaydedildi: ${process.argv[3]}`); }
  const found = extractCampaigns(res.body, res.finalUrl);
  console.log(`\nBulunan kampanya: ${found.length}`);
  for (const c of found) console.log(`- ${c.title}\n    teklif: ${c.offerText ?? '—'} · bitiş: ${c.endsAt ?? '—'} · başlık kaynağı: ${c.textBasis}\n    bağlantı: ${c.linkUrl ?? '(yok)'}`);
  console.log('\nKargo koşulu:', JSON.stringify(parseShipping(pageText(res.body))));
  const cp = findCampaignPage(res.body, res.finalUrl); console.log('Kampanyalar sayfası bağlantısı:', cp ?? '(bulunamadı)');
  for (const c of found.filter((x) => x.linkUrl).slice(0, 2)) {
    try { const r = await safeFetch(c.linkUrl!, { timeoutMs: 20000 }); const d = extractCampaignDetail(r.body, r.finalUrl); console.log(`\nAyrıntı (${c.linkUrl}): başlık=${d.title} · açıklama=${d.description?.slice(0, 80) ?? '—'} · teklif=${d.offerText ?? '—'} · ürün kartı=${d.products.length}`); } catch (e: any) { console.log('Ayrıntı okunamadı:', e.message); }
  }
}
main().catch((e) => { console.error(e.message); process.exit(1); });
