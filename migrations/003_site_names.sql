-- Ürünün rakip sitelerde görünen adları (eşleştirmede asıl adla birlikte dikkate alınır).
ALTER TABLE products ADD COLUMN IF NOT EXISTS site_names text[] NOT NULL DEFAULT '{}';

-- Rakip ürün başlığı elle/içe aktarma ile girilirken URL'den türetilmişse (ör. "ozel seri antrikot 500gr")
-- ilk başarılı taramada sayfadaki gerçek başlıkla değiştirilir.
ALTER TABLE competitor_products ADD COLUMN IF NOT EXISTS title_auto boolean NOT NULL DEFAULT false;
-- Mevcut kayıtlar: URL'den türetilen başlıklar tamamen küçük harflidir; gerçek site başlıkları büyük harf içerir.
UPDATE competitor_products SET title_auto = true
 WHERE discovered_by IN ('manual','import') AND title = lower(title) AND url IS NOT NULL;
