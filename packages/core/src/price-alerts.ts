import type { Pool } from 'pg';
import Decimal from 'decimal.js';
import { toBase } from './units';

/**
 * Fiyat alarmları. Her fiyat değişimi olayından (price_events) sonra, kullanıcının tanımladığı kurallar değerlendirilir:
 *  - below_own: rakibin TL/kg fiyatı bizim fiyatımızın (eşik % kadar payla birlikte) altına İNDİ (geçiş anında bir kez).
 *  - change_pct: rakip fiyatı en az %eşik değişti (yön: any | up | down).
 * Bildirimler price_alert_events tablosuna yazılır (uygulama içi liste). E-posta ileride `alertSinks` listesine eklenecek bir alıcıyla yapılabilir.
 */
export interface AlertDraft { ruleId: string; alertType: 'below_own' | 'change_pct'; variantId: string | null; message: string; oldUnit: string | null; newUnit: string | null; ownUnit: string | null; diffPct: string | null }
export interface RuleLite { id: string; type: 'below_own' | 'change_pct'; thresholdPct: string; direction: 'any' | 'up' | 'down' }
export interface AlertCtx { sourceName: string; productName: string; variantLabel: string | null; per: 'kg' | 'l'; ownUnit: string | null; variantId: string | null }
export interface AlertPriceChange { oldUnit: string | null; newUnit: string | null; changePct: string | null }

const tl = (v: Decimal.Value) => new Decimal(v).toDecimalPlaces(2).toNumber().toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const p1 = (v: Decimal.Value) => new Decimal(v).abs().toDecimalPlaces(1).toNumber().toLocaleString('tr-TR');

/** Saf kural değerlendirmesi (veritabanı gerektirmez). */
export function evaluateRule(rule: RuleLite, ch: AlertPriceChange, ctx: AlertCtx): AlertDraft | null {
  const who = `${ctx.sourceName}, “${ctx.productName}${ctx.variantLabel ? ' ' + ctx.variantLabel : ''}”`;
  const base = { ruleId: rule.id, variantId: ctx.variantId, oldUnit: ch.oldUnit, newUnit: ch.newUnit, ownUnit: ctx.ownUnit };
  if (rule.type === 'below_own') {
    if (!ch.newUnit || !ctx.ownUnit) return null;
    const own = new Decimal(ctx.ownUnit), nw = new Decimal(ch.newUnit); if (!own.gt(0)) return null;
    const limit = own.mul(new Decimal(1).minus(new Decimal(rule.thresholdPct).div(100)));
    const wasAbove = !ch.oldUnit || new Decimal(ch.oldUnit).gte(limit);
    if (!(nw.lt(limit) && wasAbove)) return null;
    const diff = nw.minus(own).div(own).mul(100);
    return { ...base, alertType: 'below_own', diffPct: diff.toDecimalPlaces(2).toString(),
      message: `${who} fiyatı ${tl(nw)} TL/${ctx.per} oldu; bizim fiyatımız ${tl(own)} TL/${ctx.per}. Rakip bizden %${p1(diff)} daha ucuz.` };
  }
  if (!ch.changePct || !ch.oldUnit && !ch.newUnit) return null;
  const c = new Decimal(ch.changePct);
  if (c.abs().lt(rule.thresholdPct)) return null;
  if (rule.direction === 'up' && c.lte(0)) return null; if (rule.direction === 'down' && c.gte(0)) return null;
  return { ...base, alertType: 'change_pct', diffPct: c.toDecimalPlaces(2).toString(),
    message: `${who} fiyatı %${p1(c)} ${c.gt(0) ? 'arttı' : 'düştü'}${ch.oldUnit && ch.newUnit ? ` (${tl(ch.oldUnit)} → ${tl(ch.newUnit)} TL/${ctx.per})` : ''}.` };
}

/** Bildirim alıcıları: şimdilik yalnızca uygulama içi (veritabanı kaydı zaten yapıldı). Ürün sahibi e-posta eklemek isterse buraya bir alıcı eklenir. */
export type AlertSink = (alertId: string, a: AlertDraft) => Promise<void>;
export const alertSinks: AlertSink[] = [];

/** Yeni kaydedilen gözlemin fiyat değişimi olayı için kuralları değerlendirir. Hata taramayı bozmaz (çağıran try/catch ile sarar). */
export async function evaluatePriceAlerts(db: Pool, observationId: string): Promise<number> {
  const ev = (await db.query(
    `SELECT e.id, e.org_id, e.competitor_product_id, e.old_unit_price, e.new_unit_price, e.change_pct, o.base_unit, s.id AS source_id, s.name AS source_name
       FROM price_events e JOIN price_observations o ON o.id=e.observation_id JOIN competitor_products cp ON cp.id=e.competitor_product_id JOIN sources s ON s.id=cp.source_id
      WHERE e.observation_id=$1 AND e.event_type='price_change' AND NOT e.is_initial`, [observationId])).rows[0];
  if (!ev) return 0;
  const rules = (await db.query(`SELECT * FROM price_alert_rules WHERE org_id=$1 AND active`, [ev.org_id])).rows;
  if (!rules.length) return 0;
  // Bağlı (onaylı) Ragyu varyantları; bağ yoksa yalnız kaynak/tüm-ürün kapsamlı değişim kuralları çalışır.
  const vars = (await db.query(
    `SELECT v.id AS variant_id, v.pack_qty, v.pack_unit, v.price, v.sku, p.id AS product_id, p.name AS product_name
       FROM product_links l JOIN product_variants v ON v.id=l.variant_id JOIN products p ON p.id=v.product_id
      WHERE l.competitor_product_id=$1 AND l.status='approved' AND v.active`, [ev.competitor_product_id])).rows;
  const per: 'kg' | 'l' = ev.base_unit === 'ml' ? 'l' : 'kg'; let n = 0;
  const targets: (any | null)[] = vars.length ? vars : [null];
  for (const r of rules) {
    if (r.source_id && r.source_id !== ev.source_id) continue;
    for (const v of targets) {
      if (r.product_id && (!v || v.product_id !== r.product_id)) continue;
      if (r.rule_type === 'below_own' && !v) continue;
      let ownUnit: string | null = null;
      if (v && v.price) { const b = toBase(v.pack_qty, v.pack_unit); if (b && new Decimal(v.price).gt(0) && b.qty.gt(0)) ownUnit = new Decimal(v.price).div(b.qty.div(1000)).toString(); }
      const d = evaluateRule({ id: r.id, type: r.rule_type, thresholdPct: r.threshold_pct, direction: r.direction },
        { oldUnit: ev.old_unit_price, newUnit: ev.new_unit_price, changePct: ev.change_pct },
        { sourceName: ev.source_name, productName: v?.product_name ?? (await cpTitle(db, ev.competitor_product_id)), variantLabel: v ? `${Number(v.pack_qty)} ${v.pack_unit}` : null, per, ownUnit, variantId: v?.variant_id ?? null });
      if (!d) continue;
      const ins = await db.query(
        `INSERT INTO price_alert_events(org_id,rule_id,price_event_id,competitor_product_id,variant_id,alert_type,message,comp_old_unit,comp_new_unit,own_unit,diff_pct)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING RETURNING id`,
        [ev.org_id, d.ruleId, ev.id, ev.competitor_product_id, d.variantId, d.alertType, d.message, d.oldUnit, d.newUnit, d.ownUnit, d.diffPct]);
      if (ins.rowCount) { n++; for (const s of alertSinks) { try { await s(ins.rows[0].id, d); } catch (e: any) { console.error('alarm alıcısı hatası:', e?.message ?? e); } } }
    }
  }
  return n;
}
async function cpTitle(db: Pool, id: string) { return (await db.query('SELECT title FROM competitor_products WHERE id=$1', [id])).rows[0]?.title ?? 'Ürün'; }
