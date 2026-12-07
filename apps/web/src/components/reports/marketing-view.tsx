/** Haftalık pazarlama özeti: kampanyalar, en çok değişen fiyatlar ve fırsatlar tek sayfada. Ekranda, PDF'te ve Genel özet'te aynıdır. */
import { C, Kpi, KpiRow, ChartCard, DivergingBars, Insights } from '@/components/report-kit';
import { dt, n } from '@/lib/format';
import { fmtPct } from '@/lib/report-insights';

const short = (s: string, k = 34) => (s.length > k ? s.slice(0, k - 1) + '…' : s);
const day = (d: string | null) => (d ? new Date(d + 'T12:00:00').toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' }) : '');

export function MarketingView({ data }: { rows?: any[]; data: any }) {
  const k = data.kpis; const m = data.movers; const o = data.opportunities;
  return <div className="rk-view">
    <KpiRow>
      <Kpi label="Rakip kampanyası" value={k.activeCampaigns} tone={k.newCampaigns ? 'info' : undefined} hint={`${k.newCampaigns} yeni · ${k.endedCampaigns} bitti`} />
      <Kpi label="İndirim hamlesi" value={k.discountMoves} hint={data.topMovers.length ? `en çok: ${data.topMovers[0].name}` : 'dönemde yok'} />
      <Kpi label="Karşı kampanya gereken ürün" value={k.behind} tone={k.behind ? 'warn' : 'good'} hint="rakip indirimde, fiyatımız yüksek" />
      <Kpi label="Stoğu biten rakip ürünü" value={k.stockOuts} tone={k.stockOuts ? 'info' : undefined} hint={k.stockOutsAll ? `${k.stockOutsAll} üründe hiç rakipte stok yok` : 'öne çıkarma fırsatı'} />
    </KpiRow>
    <div style={{ marginBottom: 14 }}><Insights items={data.insights} /></div>
    <div className="rk-charts">
      <ChartCard title="Rakip kampanyaları" sub={data.campaigns.fresh.length ? 'Dönemde yeni çıkanlar' : `Şu an görünen (${data.campaigns.activeTotal})`}>
        {(data.campaigns.fresh.length ? data.campaigns.fresh : data.campaigns.active).length === 0 ? <div className="rk-none">Kampanya yok.</div> :
          <table><tbody>{(data.campaigns.fresh.length ? data.campaigns.fresh : data.campaigns.active).slice(0, 7).map((c: any, i: number) => <tr key={i}><td><b>{c.sourceName}</b></td><td>{short(c.title, 46)}{c.offerText && <div className="sub">{c.offerText}{c.endsAt ? ` · ${day(c.endsAt)}’a kadar` : ''}</div>}</td></tr>)}</tbody></table>}
      </ChartCard>
      <ChartCard title="En çok değişen rakip fiyatları" sub={`Son ${data.windowDays} gün · ${m.up} zam, ${m.down} indirim`}>
        {m.rises.length + m.falls.length === 0 ? <div className="rk-none">Dönemde fiyat değişikliği yok.</div> :
          <DivergingBars rows={[...m.falls.slice(0, 4), ...m.rises.slice(0, 4)].map((c: any) => ({ label: short(`${c.title} · ${c.sourceName}`), value: Math.round(c.changePct * 10) / 10 }))} format={fmtPct} />}
      </ChartCard>
      <ChartCard title="Karşı kampanya fırsatları" sub={o.behindTotal ? `${o.behindTotal} üründe rakip daha ucuza indi` : 'Rakip indirimde olup fiyatımızın yüksek kaldığı ürün yok'}>
        {o.behind.length === 0 ? <div className="rk-none">Fırsat yok.</div> : <table><thead><tr><th>Ürün</th><th>Rakip</th><th className="r">Rakip TL/kg</th><th className="r">Bizim</th><th className="r">Öneri</th></tr></thead>
          <tbody>{o.behind.map((r: any) => <tr key={r.variantId + r.sourceName}><td>{short(r.productName, 26)}</td><td>{r.sourceName}</td><td className="r">{n(r.rivalUnit)}</td><td className="r">{n(r.ownUnit)}</td><td className="r">{r.counterPrice ? `${n(r.counterPrice)} TL` : '—'}</td></tr>)}</tbody></table>}
      </ChartCard>
      <ChartCard title="Öne çıkma fırsatı: stoğu biten rakipler" sub={k.stockOuts ? `${k.stockOuts} üründe` : undefined}>
        {data.stockOuts.length === 0 ? <div className="rk-none">Stoğu biten eşleşmiş rakip ürünü yok.</div> : <table><tbody>{data.stockOuts.map((s: any) => <tr key={s.variantId}><td>{short(s.productName, 30)}</td><td className="sub">{s.out.map((x: any) => x.sourceName).join(', ')}</td><td className="r">{s.level === 'all' ? <b style={{ color: C.good }}>hiç rakipte yok</b> : `${s.inStockCount} rakipte var`}</td></tr>)}</tbody></table>}
      </ChartCard>
      {(data.newProducts.length > 0 || data.shippingChanges.length > 0) && <div className="rk-wide"><ChartCard title="Diğer gelişmeler">
        {data.newProducts.length > 0 && <div style={{ marginBottom: 6 }}><b>Yeni rakip ürünü ({k.newProducts}):</b> {data.newProducts.map((p: any) => `${p.sourceName}: ${short(p.title, 40)}`).join(' · ')}</div>}
        {data.shippingChanges.length > 0 && <div><b>Kargo koşulu değişikliği:</b> {data.shippingChanges.map((c: any) => `${c.sourceName} ${c.field === 'free_over' ? 'ücretsiz kargo sınırı' : 'minimum sepet'} ${c.oldValue !== null ? `${n(c.oldValue)} → ` : ''}${n(c.newValue)} TL (${dt(c.changedAt)})`).join(' · ')}</div>}
      </ChartCard></div>}
    </div>
    <div className="sub">Kampanyalar rakip ana sayfalarından okunur; görselin içine yazılmış yazı okunamaz. Fırsat önerisi yalnızca bir tavsiyedir, fiyat otomatik değişmez.</div>
  </div>;
}
