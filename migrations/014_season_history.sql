-- Mevsim / bayram analizi (EK): geçmiş yıl fiyatlarının CSV ile yüklenmesi. Mevcut tablolara dokunmaz.
-- Rakip ve ürün, yükleme sırasında değil sorgu anında ad / koda göre eşleşir (sonradan eklenen rakipler de eşleşir).
CREATE TABLE IF NOT EXISTS season_history_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id),
  filename text,
  row_count integer NOT NULL DEFAULT 0,
  date_from date, date_to date,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS season_history (
  id bigserial PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  batch_id uuid NOT NULL REFERENCES season_history_batches(id) ON DELETE CASCADE,
  price_date date NOT NULL,
  source_name text NOT NULL,
  product_code text NOT NULL,
  unit_price numeric(18,6) NOT NULL CHECK (unit_price > 0)    -- TL/kg (veya TL/l)
);
CREATE INDEX IF NOT EXISTS season_history_org_date_idx ON season_history(org_id, price_date);
CREATE INDEX IF NOT EXISTS season_history_batch_idx ON season_history(batch_id);
