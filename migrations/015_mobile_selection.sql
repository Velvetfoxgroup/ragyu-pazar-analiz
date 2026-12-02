-- Mobil özet ekranı (EK): her kullanıcının seçtiği ürün varyantları. Mevcut tablolara dokunmaz.
CREATE TABLE IF NOT EXISTS user_mobile_selection (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  variant_id uuid NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
  position int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, variant_id)
);
