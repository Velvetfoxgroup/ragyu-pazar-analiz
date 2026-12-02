'use client';
import { downloadUrl } from '@/lib/api';
import { t } from '@/lib/i18n';

/** Ekrandaki tablonun Excel ve CSV çıktısı. path: /reports/<ad> ya da /export/<tablo>; query ekrandaki süzgeçlerle aynıdır. */
export function ExportButtons({ path, query = {}, size }: { path: string; query?: Record<string, any>; size?: 'sm' }) {
  const cls = size === 'sm' ? 'btn sm' : 'btn';
  return <span className="row" style={{ gap: 6 }}>
    <a className={cls} href={downloadUrl(path, { ...query, format: 'xlsx' })}>{t('common.excel')}</a>
    <a className={cls} href={downloadUrl(path, { ...query, format: 'csv' })} title="Türkçe Excel ile açılır (ayırıcı ; · UTF-8)">{t('common.csv')}</a>
  </span>;
}
