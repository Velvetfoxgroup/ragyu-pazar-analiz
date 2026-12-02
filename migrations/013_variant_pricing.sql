-- Fiyat önerisi ve marj (EK): paket başına maliyet ve kullanıcı limitleri. Mevcut tablolara dokunmaz.
-- Öneriler hesaplanır ve gösterilir; Ragyu fiyatı otomatik DEĞİŞTİRİLMEZ.
CREATE TABLE IF NOT EXISTS variant_pricing (
  variant_id uuid PRIMARY KEY REFERENCES product_variants(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES organizations(id),
  cost numeric(14,4) CHECK (cost IS NULL OR cost >= 0),                 -- paket başına maliyet (TL)
  min_margin_pct numeric(7,3) CHECK (min_margin_pct IS NULL OR (min_margin_pct >= 0 AND min_margin_pct < 100)),  -- istenen en düşük marj: (fiyat − maliyet) / fiyat
  min_price numeric(14,4) CHECK (min_price IS NULL OR min_price >= 0),  -- kullanıcının alt fiyat limiti (paket)
  max_price numeric(14,4) CHECK (max_price IS NULL OR max_price >= 0),  -- kullanıcının üst fiyat limiti (paket)
  target_offset_pct numeric(7,3) NOT NULL DEFAULT 0 CHECK (target_offset_pct >= -50 AND target_offset_pct <= 50), -- hedef: rakip ortalaması × (1 + fark %)
  updated_by uuid REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS variant_pricing_org_idx ON variant_pricing(org_id);
