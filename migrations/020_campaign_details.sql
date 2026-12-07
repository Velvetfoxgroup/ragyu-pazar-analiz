-- Kampanya ayrıntıları: kampanya sayfasından okunan açıklama, içindeki ürün sayısı ve bizim eşleşmiş ürünlerimizle örtüşenler.
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS description text;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS product_count integer;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS matched jsonb NOT NULL DEFAULT '[]';
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS detail_fetched_at timestamptz;
-- Temizlik: "tanıtım afişi" kayıtları ve teklif ifadesi/bağlantısı olmayan belirsiz kayıtlar türetilmiş veridir (rakip sayfasından yeniden okunur); silmek güvenlidir.
DELETE FROM campaigns WHERE kind='afis' OR (offer_text IS NULL AND NOT (COALESCE(link_url,'') ~* 'kampanya' OR title ~* 'kampanya'));
