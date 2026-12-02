import type { Pool } from 'pg';

export type AnnotationType = 'product' | 'source';

/** Varlık listeleri için etiket ve not sayısı: { tags: Map<id, string[]>, notes: Map<id, number> }. */
export async function annotationMaps(db: Pool, orgId: string, type: AnnotationType, ids: string[]) {
  const tags = new Map<string, string[]>(); const notes = new Map<string, number>();
  if (!ids.length) return { tags, notes };
  const t = await db.query(`SELECT et.entity_id, tg.name FROM entity_tags et JOIN tags tg ON tg.id=et.tag_id WHERE et.org_id=$1 AND et.entity_type=$2 AND et.entity_id = ANY($3) ORDER BY lower(tg.name)`, [orgId, type, ids]);
  for (const r of t.rows) (tags.get(r.entity_id) ?? tags.set(r.entity_id, []).get(r.entity_id)!).push(r.name);
  const n = await db.query(`SELECT entity_id, count(*)::int AS n FROM entity_notes WHERE org_id=$1 AND entity_type=$2 AND entity_id = ANY($3) GROUP BY entity_id`, [orgId, type, ids]);
  for (const r of n.rows) notes.set(r.entity_id, r.n);
  return { tags, notes };
}
