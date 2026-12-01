-- Ragyu'nun KENDİ ürün sayfaları (ragyu.com.tr): güncel satış fiyatı katalog dosyasından değil bu adreslerden okunur.
-- Bir varyantın birden fazla adresi olabilir (aynı ürünün farklı sayfaları); geçerli fiyat, başarılı okunan adreslerin en düşüğüdür.
CREATE TABLE own_urls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id),
  variant_id uuid NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
  url text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  note text,
  extraction jsonb NOT NULL DEFAULT '{}',        -- adrese özel veri çıkarma ayarı (selector/regex)
  next_check_at timestamptz NOT NULL DEFAULT now(),
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  last_status text,                               -- ok | error | review (fiyat sıçraması: onay bekliyor)
  last_error text,
  consecutive_failures integer NOT NULL DEFAULT 0,
  page_title text,
  page_price numeric(14,4),                       -- sayfada görünen fiyat
  page_qty numeric(14,4),                         -- sayfadan okunan gramaj (varsa)
  page_unit text,
  last_price numeric(14,4),                       -- varyantın paketine çevrilmiş güncel fiyat (TRY)
  pending_price numeric(14,4),                    -- sıçrama nedeniyle onay bekleyen fiyat
  in_stock boolean,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX own_urls_variant_url_uq ON own_urls(variant_id, lower(url));
CREATE INDEX own_urls_due_idx ON own_urls(active, next_check_at);

ALTER TABLE own_price_history ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual';   -- manual | url
ALTER TABLE own_price_history ADD COLUMN IF NOT EXISTS own_url_id uuid REFERENCES own_urls(id) ON DELETE SET NULL;
ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS price_source text NOT NULL DEFAULT 'manual'; -- manual | url
ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS price_checked_at timestamptz;
