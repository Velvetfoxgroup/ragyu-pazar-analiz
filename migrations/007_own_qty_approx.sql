-- Aralıklı gramajlı Ragyu ürünleri (ör. "450-650 gr": adet fiyatı, standart ağırlık yok): kg fiyatı orta değerden TAHMİN edilir.
ALTER TABLE own_urls ADD COLUMN IF NOT EXISTS qty_approx boolean NOT NULL DEFAULT false;
ALTER TABLE own_urls ADD COLUMN IF NOT EXISTS price_min numeric(14,4);   -- aralığın üst gramajına göre (en düşük) paket fiyatı
ALTER TABLE own_urls ADD COLUMN IF NOT EXISTS price_max numeric(14,4);   -- aralığın alt gramajına göre (en yüksek) paket fiyatı
ALTER TABLE own_urls ADD COLUMN IF NOT EXISTS page_qty_label text;       -- sayfadaki gramaj yazısı (ör. "450-650g")
ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS price_approx boolean NOT NULL DEFAULT false;
