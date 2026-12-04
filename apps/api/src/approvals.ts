import type { Pool } from 'pg';
import { can } from '@ragyu/core';
import { AuthUser, auditFrom, httpErr } from './infra';

/** Editörün günlük toplu tarama/okuma hakkı; aşılırsa istek sistem yöneticisi onayına gider. */
export const DAILY_BULK_LIMIT = 3;
export type ApprovalKind = 'source_create' | 'source_update' | 'bulk_activate' | 'own_check_all';
export const KIND_LABEL: Record<ApprovalKind, string> = {
  source_create: 'Yeni rakip kaynağı', source_update: 'Kaynak ayarı değişikliği', bulk_activate: 'Toplu tarama (kaynak URL\'lerini etkinleştirme)', own_check_all: 'Ragyu sayfalarını toplu okuma',
};
const AUDIT_ACTION: Record<'bulk_activate' | 'own_check_all', string> = { bulk_activate: 'source.urls_activated', own_check_all: 'own_url.check_all' };

/** Bugün (İstanbul günü) bu kullanıcının başlattığı toplu işlem sayısı. */
export async function bulkRunsToday(db: Pool, u: AuthUser, kind: 'bulk_activate' | 'own_check_all'): Promise<number> {
  const r = await db.query(`SELECT count(*)::int AS n FROM audit_log WHERE org_id=$1 AND actor_id=$2 AND action=$3
    AND at >= (date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul')`, [u.orgId, u.id, AUDIT_ACTION[kind]]);
  return r.rows[0].n;
}
/** Sistem yöneticisi (source:manage) sınırsızdır; diğerleri günde DAILY_BULK_LIMIT kez başlatabilir. */
export async function overBulkLimit(db: Pool, u: AuthUser, kind: 'bulk_activate' | 'own_check_all'): Promise<boolean> {
  if (can(u.role, 'source:manage')) return false;
  return (await bulkRunsToday(db, u, kind)) >= DAILY_BULK_LIMIT;
}

export async function createRequest(db: Pool, u: AuthUser, kind: ApprovalKind, summary: string, payload: unknown) {
  const r = await db.query(`INSERT INTO approval_requests(org_id,kind,summary,payload,requested_by,requested_name) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [u.orgId, kind, summary, JSON.stringify(payload ?? {}), u.id, `${u.displayName} (${u.username})`]);
  await auditFrom(db, u, 'approval.requested', 'approval_request', r.rows[0].id, { kind, summary });
  return {
    pendingApproval: true, requestId: r.rows[0].id as string,
    message: 'İşlem sistem yöneticisinin onayına gönderildi. Onaylanınca uygulanır; durumunu "Onay istekleri" sayfasından görebilirsiniz.',
  };
}
export { httpErr };
