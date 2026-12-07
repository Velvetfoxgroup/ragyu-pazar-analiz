import { getPool, migrate, runCheck, claimDue, claimDueOwn, runOwnCheck, refreshStaleAlerts, scanDueCampaigns, generateNewProductNotices, Worker, makeQueue, redisConnection, SCRAPE_QUEUE, ScrapeJob } from '@ragyu/core';

/**
 * Bağımsız veri toplama işçisi: API'den ayrı süreçtir, yeniden başlatılabilir.
 * - Zamanlayıcı: her dakika zamanı gelen izlenen URL'leri kuyruğa alır.
 * - İşçi: kuyruktan gelen işleri sırayla (kaynak başına hız sınırıyla) çalıştırır.
 */
async function main() {
  const db = getPool();
  if (process.env.AUTO_MIGRATE !== 'false') await migrate(db);
  const queue = makeQueue();
  const concurrency = Number(process.env.WORKER_CONCURRENCY ?? 2);
  const worker = new Worker<ScrapeJob>(SCRAPE_QUEUE, async (job) => runCheck(db, job.data.trackedUrlId, { trigger: job.data.trigger, userId: job.data.userId }), { connection: redisConnection(), concurrency });
  worker.on('failed', (j, e) => console.error('[worker] iş başarısız', j?.id, e.message));
  worker.on('completed', (j, r: any) => console.log(`[worker] ${j.data.trackedUrlId} → ${r?.status}`));

  const tick = async () => {
    try {
      const due = await claimDue(db, Number(process.env.SCHEDULER_BATCH ?? 50));
      for (const d of due) await queue.add('check', { trackedUrlId: d.id, trigger: 'scheduled' });
      if (due.length) console.log(`[scheduler] ${due.length} iş kuyruğa alındı`);
    } catch (e: any) { console.error('[scheduler]', e.message); }
  };
  // Ragyu'nun kendi ürün sayfaları: güncel satış fiyatı buradan okunur. Tek siteye yük bindirmemek için sırayla ve araya bekleme koyarak.
  let ownBusy = false;
  const ownTick = async () => {
    if (ownBusy) return; ownBusy = true;
    try {
      // Zamanı gelenler bitene kadar partiler hâlinde sürer (toplu "şimdi oku" yüzlerce adresi tek turda sıraya koyabilir).
      for (let round = 0; round < 100; round++) {
        const due = await claimDueOwn(db, Number(process.env.OWN_SCHEDULER_BATCH ?? 20));
        if (!due.length) break;
        for (const d of due) {
          try { const r = await runOwnCheck(db, d.id); console.log(`[own] ${d.id} → ${r.status}${r.priceChanged ? ' (fiyat güncellendi)' : ''}`); }
          catch (e: any) {
            console.error('[own]', d.id, e.message);
            await db.query(`UPDATE own_urls SET last_status='error', last_error=$2, last_checked_at=now() WHERE id=$1`, [d.id, `Okuma sırasında beklenmeyen hata: ${e.message}`]).catch(() => undefined);
          }
          await new Promise((r) => setTimeout(r, Number(process.env.OWN_REQUEST_GAP_MS ?? 2000)));
        }
      }
    } catch (e: any) { console.error('[own-scheduler]', e.message); } finally { ownBusy = false; }
  };
  const housekeeping = async () => {
    try {
      await refreshStaleAlerts(db);
      await generateNewProductNotices(db);
      await db.query(`DELETE FROM sessions WHERE expires_at < now() OR last_seen_at < now() - interval '1 day'`);
      await db.query(`DELETE FROM login_attempts WHERE at < now() - interval '1 day'`);
    } catch (e: any) { console.error('[housekeeping]', e.message); }
  };
  // Rakip kampanyaları: günde bir (22 saatten eski taramalar), sırayla ve nazikçe. Kapatmak için CAMPAIGN_SCAN=false.
  let campBusy = false;
  const campTick = async () => {
    if (campBusy || process.env.CAMPAIGN_SCAN === 'false') return; campBusy = true;
    try { const r = await scanDueCampaigns(db, 3, Number(process.env.CAMPAIGN_GAP_MS ?? 5000)); for (const x of r) console.log(`[kampanya] ${x.sourceId} → ${x.status} (${x.found} bulundu, ${x.newCount} yeni)`); }
    catch (e: any) { console.error('[kampanya]', e.message); } finally { campBusy = false; }
  };
  await tick(); await housekeeping(); void ownTick(); setTimeout(() => void campTick(), 60_000);
  const t4 = setInterval(campTick, 15 * 60_000);
  const t3 = setInterval(ownTick, 60_000);
  const t1 = setInterval(tick, 60_000); const t2 = setInterval(housekeeping, 10 * 60_000);
  console.log('Veri toplama işçisi çalışıyor.');
  const stop = async () => { clearInterval(t1); clearInterval(t2); clearInterval(t3); clearInterval(t4); await worker.close(); await queue.close(); process.exit(0); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}
main().catch((e) => { console.error(e); process.exit(1); });
