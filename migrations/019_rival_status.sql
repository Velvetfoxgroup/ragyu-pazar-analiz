-- Rakip stok / yeni ürün alarmı / kargo koşulları (EK). Mevcut tablolara dokunmaz.
CREATE TABLE IF NOT EXISTS marketing_notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id),
  kind text NOT NULL CHECK (kind IN ('new_product')),
  source_id uuid REFERENCES sources(id) ON DELETE CASCADE,
  ref_id uuid NOT NULL,                      -- new_product: competitor_products.id
  title text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  read_by uuid REFERENCES users(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS marketing_notices_uq ON marketing_notices(kind, ref_id);
CREATE INDEX IF NOT EXISTS marketing_notices_org_idx ON marketing_notices(org_id, read_at, created_at DESC);

-- Rakibin güncel kargo / sepet koşulu (ana sayfadaki duyurudan okunur) ve değişiklik geçmişi.
CREATE TABLE IF NOT EXISTS source_shipping (
  source_id uuid PRIMARY KEY REFERENCES sources(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES organizations(id),
  free_over numeric(12,2),                   -- bu tutar ve üzeri ücretsiz kargo/teslimat
  min_basket numeric(12,2),                  -- minimum sepet/sipariş tutarı
  snippet text,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  changed_at timestamptz NOT NULL DEFAULT now(),
  checked_at timestamptz NOT NULL DEFAULT now(),
  found_at timestamptz                       -- ifade en son ne zaman sayfada görüldü
);
CREATE TABLE IF NOT EXISTS shipping_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id),
  source_id uuid NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  field text NOT NULL CHECK (field IN ('free_over','min_basket')),
  old_value numeric(12,2),
  new_value numeric(12,2),
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shipping_changes_idx ON shipping_changes(org_id, changed_at DESC);
