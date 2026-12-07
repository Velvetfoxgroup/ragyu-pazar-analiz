import type { Pool } from 'pg';
import { priceChanges } from './price-changes';
import { campaignOpportunities, discountMoves } from './discount-calendar';
import { stockOutOpportunities, newProductNotices, shippingOverview } from './rival-status';

/**
 * Haftalık pazarlama özeti: rakip kampanyaları, en çok değişen rakip fiyatları ve fırsatlar tek sayfalık bir veri paketi olarak.
 * Raporlar sekmesindeki "Haftalık pazarlama özeti", PDF ve Genel özet'teki "Pazarlama özeti" bölümü aynı veriyi kullanır.
 * Yalnızca MARKETING yetkisi olan roller görür (şimdilik sistem yöneticisi).
 */
export async function marketingSummary(db: Pool, orgId: string, o: { from?: Date; to?: Date } = {}) {
  const to = o.to ?? new Date(); const from = o.from ?? new Date(to.getTime() - 7 * 86400_000);
  const days = Math.max(1, Math.round((to.getTime() - from.getTime()) / 86400_000));
  const hours = days <= 1 ? 24 : days <= 7 ? 168 : 720;

  const camps = (await db.query(
    `SELECT c.title, c.kind, c.offer_text, c.discount_pct, c.ends_at, c.link_url, c.first_seen_at, c.initial, c.gone_at, s.name AS source_name
       FROM campaigns c JOIN sources s ON s.id=c.source_id WHERE c.org_id=$1 AND c.kind='kampanya' AND (c.gone_at IS NULL OR c.gone_at >= $2) ORDER BY c.first_seen_at DESC`, [orgId, from.toISOString()])).rows;
  const mapC = (c: any) => ({ sourceName: c.source_name, title: c.title, offerText: c.offer_text, discountPct: c.discount_pct === null ? null : Number(c.discount_pct), endsAt: c.ends_at ? new Date(c.ends_at).toISOString().slice(0, 10) : null, linkUrl: c.link_url, firstSeenAt: c.first_seen_at });
  const active = camps.filter((c) => !c.gone_at).map(mapC);
  const fresh = camps.filter((c) => !c.initial && new Date(c.first_seen_at) >= from && new Date(c.first_seen_at) <= to).map(mapC);
  const ended = camps.filter((c) => c.gone_at && new Date(c.gone_at) >= from).length;

  const pc = await priceChanges(db, orgId, { windowHours: hours, maxPerSource: 300 });
  const all = pc.sources.flatMap((s) => s.changes.map((c) => ({ sourceName: s.name, title: c.title, changePct: Number(c.changePct), oldUnitPrice: c.oldUnitPrice, newUnitPrice: c.newUnitPrice, per: c.per })));
  const rises = all.filter((c) => c.changePct > 0).sort((a, b) => b.changePct - a.changePct).slice(0, 5);
  const falls = all.filter((c) => c.changePct < 0).sort((a, b) => a.changePct - b.changePct).slice(0, 5);

  const opp = await campaignOpportunities(db, orgId, days <= 3 ? 3 : days <= 7 ? 7 : days <= 14 ? 14 : 30);
  const behind = opp.rows.filter((r) => r.status === 'behind');
  const stock = await stockOutOpportunities(db, orgId);
  const np = await newProductNotices(db, orgId, true);
  const newProducts = np.rows.filter((r) => new Date(r.createdAt) >= from && new Date(r.createdAt) <= to);
  const ship = (await shippingOverview(db, orgId)).changes.filter((c) => new Date(c.changedAt) >= from && new Date(c.changedAt) <= to);
  const moves = await discountMoves(db, orgId, from); const inPeriod = moves.filter((m) => new Date(m.at) <= to);
  const bySrc = new Map<string, number>(); for (const m of inPeriod) bySrc.set(m.sourceName, (bySrc.get(m.sourceName) ?? 0) + 1);
  const topMovers = [...bySrc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, n]) => ({ name, moves: n }));

  const insights: string[] = [];
  if (fresh.length) insights.push(`Dönemde ${fresh.length} yeni rakip kampanyası çıktı${fresh[0] ? `; örneğin ${fresh[0].sourceName}: ${fresh[0].offerText ?? fresh[0].title}` : ''}.`);
  else insights.push(active.length ? `Dönemde yeni kampanya çıkmadı; ${active.length} kampanya sürüyor.` : 'Rakip sitelerde şu an kampanya görünmüyor.');
  if (topMovers.length) insights.push(`En çok indirim hamlesi: ${topMovers.map((m) => `${m.name} (${m.moves})`).join(', ')}.`);
  if (behind.length) insights.push(`${behind.length} üründe rakip indirime girdi ve fiyatımız daha yüksek kaldı; en büyük fark ${behind[0].productName} (%${behind[0].gapPct}).`);
  if (stock.summary.products) insights.push(`${stock.summary.products} üründe en az bir rakibin stoğu bitti${stock.summary.allOut ? `; ${stock.summary.allOut} üründe hiçbir rakipte stok yok` : ''}: öne çıkarma fırsatı.`);
  if (ship.length) insights.push(`${ship.length} rakip kargo koşulunu değiştirdi.`);
  if (newProducts.length) insights.push(`${newProducts.length} yeni rakip ürünü sisteme girdi, eşleştirme bekliyor olabilir.`);

  return {
    meta: { asOf: to.toISOString(), from: from.toISOString(), to: to.toISOString(), priceBasis: 'İndirimli (satış) fiyatı', shippingIncluded: false, stock: 'in',
      formula: 'Kampanyalar rakip ana sayfalarından günde bir okunur (görselin içindeki yazı okunamaz). Fiyat değişimi aynı bağlantının önceki güvenilir fiyatına göre TL/kg farkıdır. Fırsat önerisi rakibin TL/kg fiyatına eşitleme esasına göre, maliyet/marj alt sınırı varsa onu aşmadan hesaplanır.' },
    rows: [] as any[], windowDays: days,
    kpis: { activeCampaigns: active.length, newCampaigns: fresh.length, endedCampaigns: ended, behind: behind.length, stockOuts: stock.summary.products, stockOutsAll: stock.summary.allOut, newProducts: newProducts.length, shippingChanges: ship.length, discountMoves: inPeriod.length },
    campaigns: { fresh: fresh.slice(0, 8), active: active.slice(0, 10), activeTotal: active.length },
    movers: { changed: pc.totals.changed, up: pc.totals.up, down: pc.totals.down, rises, falls },
    opportunities: { behind: behind.slice(0, 6), behindTotal: behind.length, ahead: opp.summary.ahead },
    stockOuts: stock.rows.slice(0, 6), stockOutsTotal: stock.summary.products,
    newProducts: newProducts.slice(0, 6), shippingChanges: ship.slice(0, 6), topMovers, insights,
  };
}
export type MarketingSummary = Awaited<ReturnType<typeof marketingSummary>>;
