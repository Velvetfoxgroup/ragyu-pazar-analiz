-- Fiyat alarmları (EK): kurallar ve üretilen bildirimler. Mevcut tablolara dokunmaz.
-- Şimdilik yalnızca uygulama içi bildirim; e-posta ileride aynı tabloları kullanarak eklenebilir (delivery sütunu bunun için ayrıldı).
CREATE TABLE IF NOT EXISTS price_alert_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id),
  name text NOT NULL,
  rule_type text NOT NULL CHECK (rule_type IN ('below_own','change_pct')),  -- below_own: rakip bizim fiyatımızın altına indi; change_pct: rakip fiyatı %X değişti
  threshold_pct numeric(7,3) NOT NULL DEFAULT 0 CHECK (threshold_pct >= 0 AND threshold_pct <= 100),
  direction text NOT NULL DEFAULT 'any' CHECK (direction IN ('any','up','down')),   -- yalnız change_pct için anlamlı
  product_id uuid REFERENCES products(id) ON DELETE CASCADE,                        -- boş: tüm ürünler
  source_id uuid REFERENCES sources(id) ON DELETE CASCADE,                          -- boş: tüm rakipler
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS price_alert_rules_org_idx ON price_alert_rules(org_id, active);

CREATE TABLE IF NOT EXISTS price_alert_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id),
  rule_id uuid NOT NULL REFERENCES price_alert_rules(id) ON DELETE CASCADE,
  price_event_id uuid NOT NULL REFERENCES price_events(id) ON DELETE CASCADE,
  competitor_product_id uuid NOT NULL REFERENCES competitor_products(id) ON DELETE CASCADE,
  variant_id uuid REFERENCES product_variants(id) ON DELETE SET NULL,
  alert_type text NOT NULL,
  message text NOT NULL,
  comp_old_unit numeric(18,6), comp_new_unit numeric(18,6), own_unit numeric(18,6), diff_pct numeric(9,4),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','read')),
  delivery jsonb NOT NULL DEFAULT '{}',   -- ileride: {"email": "<gönderim zamanı>"}
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz, read_by uuid REFERENCES users(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS price_alert_events_uq ON price_alert_events(rule_id, price_event_id, COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid));
CREATE INDEX IF NOT EXISTS price_alert_events_org_idx ON price_alert_events(org_id, status, created_at DESC);
