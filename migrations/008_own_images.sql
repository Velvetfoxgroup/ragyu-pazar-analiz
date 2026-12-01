-- Ragyu ürün görselini ürünün kendi sayfasından otomatik doldurma.
ALTER TABLE own_urls ADD COLUMN IF NOT EXISTS image_result text;        -- son okumada: added | updated | kept | none | invalid
ALTER TABLE own_urls ADD COLUMN IF NOT EXISTS image_note text;          -- invalid ise nedeni
ALTER TABLE own_bulk_runs ADD COLUMN IF NOT EXISTS refresh_images boolean NOT NULL DEFAULT false;  -- true: dolu görselleri de sayfadakiyle değiştir
