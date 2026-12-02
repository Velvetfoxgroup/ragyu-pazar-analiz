import { Body, Controller, Delete, Get, Inject, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import type { Pool } from 'pg';
import { can, tx } from '@ragyu/core';
import { DB, Perm, CurrentUser, AuthUser, parse, httpErr, auditFrom } from './infra';

const TYPES = ['product', 'source'] as const;
type EType = (typeof TYPES)[number];

/** Ürün ve rakip kaynağı için not ve etiketler. Okuma herkese açık; yazma katalog yazma yetkisi ister. */
@Controller('api')
export class AnnotationsController {
  constructor(@Inject(DB) private db: Pool) {}

  private async entity(u: AuthUser, type: string, id: string): Promise<EType> {
    if (!TYPES.includes(type as EType)) throw httpErr(404, 'Bilinmeyen kayıt türü.', 'not_found');
    const t = type === 'product' ? 'products' : 'sources';
    const r = await this.db.query(`SELECT 1 FROM ${t} WHERE id=$1 AND org_id=$2`, [id, u.orgId]).catch(() => null);
    if (!r?.rowCount) throw httpErr(404, 'Kayıt bulunamadı.', 'not_found');
    return type as EType;
  }

  @Get('tags')
  async tags(@CurrentUser() u: AuthUser) {
    return (await this.db.query(
      `SELECT tg.id, tg.name, count(*) FILTER (WHERE et.entity_type='product')::int AS product_count, count(*) FILTER (WHERE et.entity_type='source')::int AS source_count
         FROM tags tg LEFT JOIN entity_tags et ON et.tag_id=tg.id WHERE tg.org_id=$1 GROUP BY tg.id ORDER BY lower(tg.name)`, [u.orgId])).rows;
  }

  @Get('annotations/:type/:id')
  async get(@CurrentUser() u: AuthUser, @Param('type') type: string, @Param('id') id: string) {
    await this.entity(u, type, id);
    const notes = (await this.db.query(`SELECT id, body, created_by, created_by_name, created_at FROM entity_notes WHERE org_id=$1 AND entity_type=$2 AND entity_id=$3 ORDER BY created_at DESC`, [u.orgId, type, id])).rows;
    const tags = (await this.db.query(`SELECT tg.name FROM entity_tags et JOIN tags tg ON tg.id=et.tag_id WHERE et.org_id=$1 AND et.entity_type=$2 AND et.entity_id=$3 ORDER BY lower(tg.name)`, [u.orgId, type, id])).rows.map((r) => r.name);
    return { notes: notes.map((n) => ({ ...n, canDelete: n.created_by === u.id || can(u.role, 'user:manage') })), tags };
  }

  @Perm('catalog:write') @Post('annotations/:type/:id/notes')
  async addNote(@CurrentUser() u: AuthUser, @Param('type') type: string, @Param('id') id: string, @Body() body: unknown) {
    await this.entity(u, type, id);
    const b = parse(z.object({ body: z.string().trim().min(1, 'Not boş olamaz.').max(2000, 'Not en fazla 2000 karakter olabilir.') }), body);
    const r = (await this.db.query(`INSERT INTO entity_notes(org_id,entity_type,entity_id,body,created_by,created_by_name) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [u.orgId, type, id, b.body, u.id, u.displayName])).rows[0];
    await auditFrom(this.db, u, 'note.added', type, id, { noteId: r.id });
    return { id: r.id };
  }

  @Perm('catalog:write') @Delete('notes/:id')
  async deleteNote(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const n = (await this.db.query(`SELECT * FROM entity_notes WHERE id=$1 AND org_id=$2`, [id, u.orgId])).rows[0];
    if (!n) throw httpErr(404, 'Not bulunamadı.', 'not_found');
    if (n.created_by !== u.id && !can(u.role, 'user:manage')) throw httpErr(403, 'Yalnızca notu yazan kişi veya yönetici notu silebilir.', 'forbidden');
    await this.db.query('DELETE FROM entity_notes WHERE id=$1', [id]);
    await auditFrom(this.db, u, 'note.deleted', n.entity_type, n.entity_id, { noteId: id });
    return { ok: true };
  }

  /** Etiket kümesini bütünüyle değiştirir (olmayan etiketler oluşturulur). */
  @Perm('catalog:write') @Put('annotations/:type/:id/tags')
  async setTags(@CurrentUser() u: AuthUser, @Param('type') type: string, @Param('id') id: string, @Body() body: unknown) {
    await this.entity(u, type, id);
    const b = parse(z.object({ tags: z.array(z.string().trim().min(1).max(30, 'Etiket en fazla 30 karakter olabilir.')).max(20, 'En fazla 20 etiket eklenebilir.') }), body);
    const uniq = new Map<string, string>(); for (const n of b.tags) if (!uniq.has(n.toLocaleLowerCase('tr-TR'))) uniq.set(n.toLocaleLowerCase('tr-TR'), n);
    const names = [...uniq.values()];
    await tx(this.db, async (c) => {
      await c.query(`DELETE FROM entity_tags WHERE org_id=$1 AND entity_type=$2 AND entity_id=$3`, [u.orgId, type, id]);
      for (const n of names) {
        const t = (await c.query(`INSERT INTO tags(org_id,name) VALUES ($1,$2) ON CONFLICT (org_id, lower(name)) DO UPDATE SET name=tags.name RETURNING id`, [u.orgId, n])).rows[0];
        await c.query(`INSERT INTO entity_tags(org_id,entity_type,entity_id,tag_id) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`, [u.orgId, type, id, t.id]);
      }
      await c.query(`DELETE FROM tags tg WHERE tg.org_id=$1 AND NOT EXISTS (SELECT 1 FROM entity_tags et WHERE et.tag_id=tg.id)`, [u.orgId]);
    });
    await auditFrom(this.db, u, 'tags.set', type, id, { tags: names });
    return { tags: names };
  }
}
