-- Rakip kampanyaları (EK): rakip sitelerin ana sayfa / kampanya sayfalarından günlük okunan kampanyalar ve tarama kaydı.
-- Mevcut tablolara dokunmaz. Kampanya sayfası okuması ürün fiyat taramasından bağımsızdır.
CREATE TABLE IF NOT EXISTS campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id),
  source_id uuid NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  key text NOT NULL,                       -- aynı kampanyayı günler arasında tanımak için (bağlantı yolu, yoksa başlık)
  title text NOT NULL,
  kind text NOT NULL DEFAULT 'kampanya' CHECK (kind IN ('kampanya','afis')),   -- afis: indirim ifadesi bulunamayan tanıtım afişi
  offer_text text,                         -- ör. "%15 indirim", "3 al 2 öde", "ücretsiz teslimat"
  discount_pct numeric(5,2),
  ends_at date,                            -- başlıkta/adreste tarih varsa
  link_url text,
  image_url text,
  page_url text NOT NULL,                  -- kampanyanın bulunduğu sayfa
  text_basis text NOT NULL DEFAULT 'metin' CHECK (text_basis IN ('metin','alt','adres')),  -- başlık nereden alındı
  image_only boolean NOT NULL DEFAULT false,
  initial boolean NOT NULL DEFAULT false,  -- sitenin ilk taramasında zaten vardı (yeni sayılmaz)
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  missed_count integer NOT NULL DEFAULT 0, -- art arda kaç taramada görülmedi
  gone_at timestamptz                      -- 2 taramadır görünmüyorsa: bitti
);
CREATE UNIQUE INDEX IF NOT EXISTS campaigns_uq ON campaigns(org_id, source_id, key);
CREATE INDEX IF NOT EXISTS campaigns_org_idx ON campaigns(org_id, gone_at, first_seen_at DESC);

CREATE TABLE IF NOT EXISTS campaign_scans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id),
  source_id uuid NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  trigger text NOT NULL DEFAULT 'scheduled',
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running','ok','empty','error')),
  pages integer NOT NULL DEFAULT 0,
  found integer NOT NULL DEFAULT 0,
  new_count integer NOT NULL DEFAULT 0,
  error text
);
CREATE INDEX IF NOT EXISTS campaign_scans_src_idx ON campaign_scans(source_id, started_at DESC);
