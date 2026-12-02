-- Fiyat / stok / indirim olayları (geriye uyumlu EK): mevcut tablolar ve davranış değişmez.
-- price_observations'a yalnızca nullable bir indirim oranı sütunu eklenir; olaylar ayrı tabloda tutulur.
ALTER TABLE price_observations ADD COLUMN IF NOT EXISTS discount_pct numeric(7,4);   -- (liste − satış) / liste × 100; indirim yoksa NULL
UPDATE price_observations SET discount_pct = round((list_price - sale_price) / list_price * 100, 4)
 WHERE discount_pct IS NULL AND list_price IS NOT NULL AND sale_price IS NOT NULL AND list_price > sale_price AND list_price > 0;

CREATE TABLE IF NOT EXISTS price_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id),
  competitor_product_id uuid NOT NULL REFERENCES competitor_products(id) ON DELETE CASCADE,
  tracked_url_id uuid NOT NULL REFERENCES tracked_urls(id) ON DELETE CASCADE,
  observation_id uuid NOT NULL REFERENCES price_observations(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('price_change','stock_out','stock_in','discount_start','discount_end','discount_change')),
  occurred_at timestamptz NOT NULL,          -- olayın fark edildiği gözlemin zamanı
  prev_observed_at timestamptz,              -- karşılaştırılan önceki gözlem
  is_initial boolean NOT NULL DEFAULT false, -- ilk gözlemde görülen durum (geçiş değil)
  old_price numeric(14,4), new_price numeric(14,4),          -- paket satış fiyatı
  old_unit_price numeric(18,6), new_unit_price numeric(18,6),-- TL/kg veya TL/l
  change_pct numeric(9,4),                   -- fiyat değişim yüzdesi (paket fiyatı)
  list_price numeric(14,4), discount_pct numeric(7,4), old_discount_pct numeric(7,4), campaign text,
  UNIQUE (observation_id, event_type)
);
CREATE INDEX IF NOT EXISTS price_events_cp_time_idx ON price_events(competitor_product_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS price_events_org_type_time_idx ON price_events(org_id, event_type, occurred_at DESC);
CREATE INDEX IF NOT EXISTS price_events_url_time_idx ON price_events(tracked_url_id, occurred_at);

-- Mevcut gözlemlerden geçmiş olayların doldurulması (aynı URL'nin ardışık GÜVENİLİR gözlemleri; mantık events.ts ile aynı).
INSERT INTO price_events(org_id,competitor_product_id,tracked_url_id,observation_id,event_type,occurred_at,prev_observed_at,is_initial,
                         old_price,new_price,old_unit_price,new_unit_price,change_pct,list_price,discount_pct,old_discount_pct,campaign)
WITH o AS (
  SELECT id, org_id, competitor_product_id, tracked_url_id, observed_at, sale_price, unit_price, list_price, in_stock, campaign, discount_pct,
         LAG(id) OVER w AS p_id, LAG(observed_at) OVER w AS p_at, LAG(sale_price) OVER w AS p_sale, LAG(unit_price) OVER w AS p_unit,
         LAG(in_stock) OVER w AS p_stock, LAG(discount_pct) OVER w AS p_disc
    FROM price_observations WHERE quality='ok'
  WINDOW w AS (PARTITION BY tracked_url_id ORDER BY observed_at, id)
), ev AS (
  SELECT o.*, 'price_change'::text AS et FROM o WHERE p_id IS NOT NULL AND sale_price IS DISTINCT FROM p_sale
  UNION ALL SELECT o.*, 'stock_out' FROM o WHERE in_stock = false AND (p_id IS NULL OR p_stock = true)
  UNION ALL SELECT o.*, 'stock_in' FROM o WHERE in_stock = true AND p_stock = false
  UNION ALL SELECT o.*, 'discount_start' FROM o WHERE discount_pct IS NOT NULL AND p_disc IS NULL
  UNION ALL SELECT o.*, 'discount_end' FROM o WHERE discount_pct IS NULL AND p_disc IS NOT NULL
  UNION ALL SELECT o.*, 'discount_change' FROM o WHERE discount_pct IS NOT NULL AND p_disc IS NOT NULL AND round(discount_pct,1) <> round(p_disc,1)
)
SELECT org_id, competitor_product_id, tracked_url_id, id, et, observed_at, p_at, (p_id IS NULL),
       CASE WHEN et='price_change' THEN p_sale END, CASE WHEN et='price_change' THEN sale_price END,
       CASE WHEN et='price_change' THEN p_unit END, CASE WHEN et='price_change' THEN unit_price END,
       CASE WHEN et='price_change' AND p_sale > 0 THEN round((sale_price - p_sale) / p_sale * 100, 4) END,
       list_price, discount_pct, p_disc, campaign
  FROM ev
ON CONFLICT (observation_id, event_type) DO NOTHING;
