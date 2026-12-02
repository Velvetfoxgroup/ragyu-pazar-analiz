-- Rakip ürün adreslerini (tracked_urls) pasife alma: neden ve 404 sayacı.
-- deactivated_reason: manual (kullanıcı pasife aldı) | auto_404 (art arda 404 nedeniyle otomatik) | replaced (adres değişti, yenisi var)
ALTER TABLE tracked_urls ADD COLUMN IF NOT EXISTS deactivated_reason text;
ALTER TABLE tracked_urls ADD COLUMN IF NOT EXISTS not_found_count integer NOT NULL DEFAULT 0;
ALTER TABLE tracked_urls ADD COLUMN IF NOT EXISTS not_found_since timestamptz;
UPDATE tracked_urls SET deactivated_reason = CASE WHEN replaced_by IS NOT NULL THEN 'replaced' ELSE 'manual' END
 WHERE NOT active AND deactivated_at IS NOT NULL AND deactivated_reason IS NULL;

-- Kuruluş ayarları (anahtar/değer)
CREATE TABLE IF NOT EXISTS settings (
  org_id uuid NOT NULL REFERENCES organizations(id),
  key text NOT NULL,
  value jsonb NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, key)
);
