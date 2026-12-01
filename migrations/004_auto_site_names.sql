-- Onaylı eşleşmelerde taramada okunan gerçek sayfa başlığı, ürünün site adlarına otomatik eklenir.
-- auto_site_names: site_names içindeki otomatik eklenenler (arayüzde ayırt etmek için).
-- removed_site_names: kullanıcının sildiği otomatik adlar; bir daha otomatik eklenmez.
ALTER TABLE products ADD COLUMN IF NOT EXISTS auto_site_names text[] NOT NULL DEFAULT '{}';
ALTER TABLE products ADD COLUMN IF NOT EXISTS removed_site_names text[] NOT NULL DEFAULT '{}';
