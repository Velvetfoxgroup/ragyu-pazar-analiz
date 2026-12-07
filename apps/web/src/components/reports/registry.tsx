/**
 * PDF/yazdırmaya hazır raporlar. Yeni rapor eklemek için: bir "View" (grafik+yorum) ve isteğe bağlı "Table" yazıp buraya kaydedin;
 * sunucu tarafında yalnızca rapor adını izinli listeye (apps/api/src/report-pdf.ts > PDF_REPORTS) eklemek yeterlidir.
 */
import type { ReactNode } from 'react';
import { dt } from '@/lib/format';
import { ComparisonTable, CheapestTable, SellerTable, SummaryTable, WeeklyTable } from './report-tables';
import { ComparisonView } from './comparison-view';
import { OverviewView } from './overview-view';
import { CheapestView } from './cheapest-view';
import { SellerView } from './seller-view';
import { SummaryView } from './summary-view';
import { WeeklyView } from './weekly-view';
import { HeatmapView } from './heatmap-view';
import { CategoryView } from './category-view';
import { MarketingView } from './marketing-view';

export interface PrintableReport { title: string; View: (p: { rows: any[]; data: any }) => ReactNode; Table?: (p: { rows: any[]; data: any }) => ReactNode; /** Başlığın altına yazılan ek satır (ör. seçilen satıcı, dönem). */ subtitle?: (data: any) => string }

export const PRINTABLE: Record<string, PrintableReport> = {
  overview: { title: 'Genel özet raporu', View: OverviewView, subtitle: (d) => `Satıcı kıyası: ${(d.sellers ?? []).map((x: any) => x.name).join(', ') || '—'}${d.sellerDefaulted ? ' (otomatik seçildi)' : ''} · Dönem: ${dt(d.weekly.meta.from)} → ${dt(d.weekly.meta.to)}` },
  summary: { title: 'Fiyat özeti raporu', View: SummaryView, Table: SummaryTable },
  weekly: { title: 'Dönemsel fiyat değişimi raporu', View: WeeklyView, Table: WeeklyTable, subtitle: (d) => `Dönem: ${dt(d.meta.from)} → ${dt(d.meta.to)}` },
  comparison: { title: 'Ürün karşılaştırma raporu', View: ComparisonView, Table: ComparisonTable },
  heatmap: { title: 'Fiyat ısı haritası raporu', View: HeatmapView },
  categories: { title: 'Kategori raporu', View: CategoryView },
  marketing: { title: 'Haftalık pazarlama özeti', View: MarketingView, subtitle: (d) => `Dönem: ${dt(d.meta.from)} → ${dt(d.meta.to)}` },
};
