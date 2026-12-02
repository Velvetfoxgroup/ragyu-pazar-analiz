'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { Err, Loading, Modal, useLoad, useMe, can } from '@/components/ui';
import { dt } from '@/lib/format';

/** Etiket rozeti: aynı etiket her yerde aynı rengi alır (addan türetilir); renk yalnızca ayırt etmek içindir, ad her zaman yazılıdır. */
const hue = (s: string) => [...s.toLocaleLowerCase('tr-TR')].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
export const TagChip = ({ name, onClick, on, onRemove }: { name: string; onClick?: () => void; on?: boolean; onRemove?: () => void }) =>
  <span className="badge" onClick={onClick} style={{ background: `hsl(${hue(name)} 60% ${on ? 38 : 90}%)`, color: on ? '#fff' : `hsl(${hue(name)} 55% 25%)`, cursor: onClick ? 'pointer' : undefined, gap: 4 }}>{name}{onRemove && <button aria-label={`${name} etiketini kaldır`} onClick={onRemove} style={{ border: 0, background: 'none', cursor: 'pointer', color: 'inherit', padding: 0 }}>×</button>}</span>;

/** Ürün veya rakip kaynağı için etiketler ve notlar. Yazma yetkisi yoksa salt okunurdur. */
export function NotesTagsBody({ type, id, onChanged }: { type: 'product' | 'source'; id: string; onChanged?: () => void }) {
  const me = useMe(); const write = can(me, 'catalog:write');
  const { data, error, loading, reload } = useLoad(() => api<any>(`/annotations/${type}/${id}`), [type, id]);
  const all = useLoad(() => api<any[]>('/tags'), []);
  const [tag, setTag] = useState(''); const [note, setNote] = useState(''); const [err, setErr] = useState<string | null>(null);
  const run = async (fn: () => Promise<any>) => { setErr(null); try { await fn(); reload(); all.reload(); onChanged?.(); } catch (e: any) { setErr(e.message); } };
  const saveTags = (tags: string[]) => run(() => api(`/annotations/${type}/${id}/tags`, { method: 'PUT', body: { tags } }));
  if (!data) return <><Err msg={error} /><Loading on={loading} /></>;
  const addTag = () => { const t = tag.trim(); if (!t) return; setTag(''); if (!data.tags.some((x: string) => x.toLocaleLowerCase('tr-TR') === t.toLocaleLowerCase('tr-TR'))) saveTags([...data.tags, t]); };
  return <div>
    <Err msg={err} />
    <label>Etiketler</label>
    <div className="chips" style={{ marginBottom: 8 }}>{data.tags.length === 0 && <span className="sub">Etiket yok.</span>}{data.tags.map((t: string) => <TagChip key={t} name={t} onRemove={write ? () => saveTags(data.tags.filter((x: string) => x !== t)) : undefined} />)}</div>
    {write && <div className="row" style={{ marginBottom: 14 }}>
      <input list="etiket-onerileri" value={tag} onChange={(e) => setTag(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }} placeholder="Yeni etiket (örn. kampanyalı, önemli)" maxLength={30} />
      <datalist id="etiket-onerileri">{(all.data ?? []).map((t) => <option key={t.id} value={t.name} />)}</datalist>
      <button className="btn" onClick={addTag}>Etiket ekle</button></div>}
    <label>Notlar</label>
    {write && <div className="row" style={{ marginBottom: 10, alignItems: 'flex-start' }}><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={2000} placeholder="Not yazın…" style={{ flex: 1, minWidth: 220 }} />
      <button className="btn pri" disabled={!note.trim()} onClick={() => run(async () => { await api(`/annotations/${type}/${id}/notes`, { method: 'POST', body: { body: note } }); setNote(''); })}>Not ekle</button></div>}
    {data.notes.length === 0 && <div className="sub">Not yok.</div>}
    {data.notes.map((n: any) => <div key={n.id} style={{ borderTop: '1px solid var(--line)', padding: '8px 0' }}>
      <div style={{ whiteSpace: 'pre-wrap' }}>{n.body}</div>
      <div className="sub">{n.created_by_name ?? '—'} · {dt(n.created_at)}{n.canDelete && write && <> · <button className="btn sm" onClick={() => { if (confirm('Bu not silinsin mi?')) run(() => api(`/notes/${n.id}`, { method: 'DELETE' })); }}>Sil</button></>}</div></div>)}
  </div>;
}

export function NotesTagsModal({ type, id, title, onClose, onChanged }: { type: 'product' | 'source'; id: string; title: string; onClose: () => void; onChanged?: () => void }) {
  return <Modal title={`Not ve etiketler: ${title}`} onClose={onClose}><NotesTagsBody type={type} id={id} onChanged={onChanged} /><div className="row" style={{ marginTop: 12 }}><button className="btn" onClick={onClose}>Kapat</button></div></Modal>;
}
