'use client';
import { Fragment, useState } from 'react';
import { api } from '@/lib/api';
import { useLoad, Err, Loading, Tabs } from '@/components/ui';
import { dt, ago, pct, n } from '@/lib/format';
import { ExportButtons } from '@/components/export-buttons';

const WINDOWS: [string, string][] = [['24', 'Son 24 saat'], ['168', 'Son 7 gün'], ['720', 'Son 30 gün']];

/** "Fiyat değişikliği tespit edilen siteler": kaynak bazında özet, tıklayınca değişen ürünler, kısa tarama geçmişi. */
export function PriceChangeSites() {
  const [hours, setHours] = useState('168'); const [open, setOpen] = useState<string | null>(null);
  const { data: d, error, loading } = useLoad(() => api(`/price-changes?hours=${hours}`), [hours]);
  const changed = (d?.sources ?? []).filter((s: any) => s.changed > 0);
  return (
    <div className="card" id="fiyat-degisikligi">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}><h3>Fiyat değişikliği tespit edilen siteler</h3><ExportButtons size="sm" path="/export/price-changes" query={{ hours }} /></div>
      <Tabs tabs={WINDOWS} value={hours} onChange={(v) => { setHours(v); setOpen(null); }} />
      <Err msg={error} />{!d && <Loading on={loading} />}
      {d && <>
        <p className="sub" style={{ margin: '8px 0' }}>
          {d.totals.sourcesScanned} site tarandı, <b>{d.totals.sourcesWithChange}</b> sitede fiyat değişti ({d.totals.changed} ürün: <span style={{ color: 'var(--bad)' }}>{d.totals.up} artış</span>, <span style={{ color: 'var(--good)' }}>{d.totals.down} düşüş</span>). Değişiklik, aynı bağlantının güvenilir son fiyatına göre TL/kg farkıdır; başarısız taramalar ve gramajı belirsiz fiyatlar sayılmaz.
        </p>
        {changed.length === 0 ? <div className="muted">Seçilen dönemde fiyat değişikliği tespit edilen site yok.</div> :
          <div className="tw"><table><thead><tr><th>Site</th><th>Son tarama</th><th className="r">Fiyatı değişen</th><th className="r">Artan</th><th className="r">Azalan</th><th className="r">İnceleme bekleyen</th></tr></thead><tbody>
            {changed.map((s: any) => <Fragment key={s.sourceId}>
              <tr onClick={() => setOpen(open === s.sourceId ? null : s.sourceId)} style={{ cursor: 'pointer' }} aria-expanded={open === s.sourceId}>
                <td><b>{open === s.sourceId ? '▾' : '▸'} {s.name}</b></td><td>{ago(s.lastScanAt)}<div className="sub">{dt(s.lastScanAt)}</div></td>
                <td className="r"><b>{s.changed}</b></td><td className="r" style={{ color: 'var(--bad)' }}>{s.up}</td><td className="r" style={{ color: 'var(--good)' }}>{s.down}</td><td className="r">{s.pendingReview || '—'}</td></tr>
              {open === s.sourceId && <tr><td colSpan={6} style={{ background: 'var(--bg, #f6f7fb)' }}>
                <table><thead><tr><th>Ürün</th><th className="r">Eski</th><th className="r">Yeni</th><th className="r">Değişim</th><th>Tarama zamanı</th></tr></thead><tbody>
                  {s.changes.map((c: any) => <tr key={c.observationId}><td>{c.title}<div className="sub trunc">{c.url}</div></td><td className="r">{n(c.oldUnitPrice)} TL/{c.per}</td><td className="r">{n(c.newUnitPrice)} TL/{c.per}</td>
                    <td className="r" style={{ color: c.direction === 'up' ? 'var(--bad)' : 'var(--good)' }}>{pct(c.changePct)}</td><td className="nowrap">{dt(c.observedAt)}</td></tr>)}
                </tbody></table>{s.changed > s.changes.length && <p className="sub">İlk {s.changes.length} değişiklik gösteriliyor.</p>}</td></tr>}
            </Fragment>)}
          </tbody></table></div>}
        <h3 style={{ marginTop: 16, fontSize: 14 }}>Son taramalar</h3>
        {d.scans.length === 0 ? <div className="muted">Seçilen dönemde tarama yok.</div> :
          <div className="tw"><table><thead><tr><th>Site</th><th>Başlangıç</th><th className="r">Kontrol edilen</th><th className="r">Başarısız</th><th className="r">Fiyatı değişen</th><th className="r">Artan / Azalan</th></tr></thead><tbody>
            {d.scans.map((x: any, i: number) => <tr key={i}><td>{x.sourceName}</td><td className="nowrap">{dt(x.startedAt)}</td><td className="r">{x.checked}</td><td className="r" style={{ color: x.failed ? 'var(--bad)' : undefined }}>{x.failed || '—'}</td><td className="r"><b>{x.changed || '—'}</b></td><td className="r">{x.changed ? `${x.up} / ${x.down}` : '—'}</td></tr>)}
          </tbody></table></div>}
      </>}
    </div>
  );
}
