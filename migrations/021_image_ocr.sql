-- Afiş görsellerinin OCR sonucu (önbellek): aynı görsel tekrar tekrar okunmaz. Görsel dosyası saklanmaz, yalnız okunan yazı.
CREATE TABLE IF NOT EXISTS image_ocr (
  org_id uuid NOT NULL REFERENCES organizations(id),
  source_id uuid NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  image_url text NOT NULL,
  link_url text,
  page_url text,
  status text NOT NULL CHECK (status IN ('ok','low','empty','error')),   -- ok: okundu; low: güven düşük; empty: yazı bulunamadı; error: indirilemedi/okunamadı
  text text,
  confidence integer,
  read_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source_id, image_url)
);
ALTER TABLE campaigns DROP CONSTRAINT IF EXISTS campaigns_text_basis_check;
ALTER TABLE campaigns ADD CONSTRAINT campaigns_text_basis_check CHECK (text_basis IN ('metin','alt','adres','gorsel'));
