import type { Pool } from 'pg';

/** Art arda 404/410 alan adreslerin otomatik pasife alınması ayarı (kuruluş bazlı). */
export interface AutoPassiveSetting { enabled: boolean; days: number }
export const AUTO_PASSIVE_KEY = 'auto_passive_404';
export const AUTO_PASSIVE_DEFAULT: AutoPassiveSetting = { enabled: true, days: 3 };

export async function getAutoPassive(db: Pool, orgId: string): Promise<AutoPassiveSetting> {
  const r = await db.query(`SELECT value FROM settings WHERE org_id=$1 AND key=$2`, [orgId, AUTO_PASSIVE_KEY]);
  const v = r.rows[0]?.value ?? {};
  return { enabled: typeof v.enabled === 'boolean' ? v.enabled : AUTO_PASSIVE_DEFAULT.enabled, days: Number.isInteger(v.days) && v.days >= 1 ? v.days : AUTO_PASSIVE_DEFAULT.days };
}
export async function setAutoPassive(db: Pool, orgId: string, s: AutoPassiveSetting) {
  await db.query(
    `INSERT INTO settings(org_id,key,value) VALUES ($1,$2,$3) ON CONFLICT (org_id,key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`,
    [orgId, AUTO_PASSIVE_KEY, JSON.stringify(s)]);
}

/**
 * Adresleri pasife alır: taranmaz, hata listelerinde ve günlük listede görünmez, açık uyarıları kapanır.
 * Geçmiş gözlemler silinmez. Etkilenen satır sayısını döndürür.
 */
export async function deactivateUrls(db: Pool, orgId: string, ids: string[], reason: 'manual' | 'auto_404'): Promise<string[]> {
  if (!ids.length) return [];
  const r = await db.query(
    `UPDATE tracked_urls SET active=false, deactivated_at=now(), deactivated_reason=$3
      WHERE org_id=$1 AND id = ANY($2::uuid[]) AND active RETURNING id`, [orgId, ids, reason]);
  const done: string[] = r.rows.map((x: any) => x.id);
  if (done.length) {
    await db.query(
      `UPDATE alerts SET status='resolved', resolved_at=now()
        WHERE org_id=$1 AND status='open' AND (ref_id = ANY($2::uuid[]) OR ref_id IN (SELECT id FROM price_observations WHERE tracked_url_id = ANY($2::uuid[])))`, [orgId, done]);
  }
  return done;
}

/** Pasif adresleri yeniden etkinleştirir; ilk kontroller siteyi zorlamamak için kademeli başlar. */
export async function activateUrls(db: Pool, orgId: string, ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const r = await db.query(
    `WITH t AS (SELECT t.id, row_number() OVER (ORDER BY t.created_at) rn, s.min_interval_ms
                  FROM tracked_urls t JOIN sources s ON s.id=t.source_id
                 WHERE t.org_id=$1 AND t.id = ANY($2::uuid[]) AND NOT t.active AND t.replaced_by IS NULL)
     UPDATE tracked_urls x SET active=true, deactivated_at=NULL, deactivated_reason=NULL, not_found_count=0, not_found_since=NULL,
            consecutive_failures=0, next_check_at=now() + (t.rn * t.min_interval_ms || ' milliseconds')::interval
       FROM t WHERE x.id=t.id RETURNING x.id`, [orgId, ids]);
  return r.rows.map((x: any) => x.id);
}
