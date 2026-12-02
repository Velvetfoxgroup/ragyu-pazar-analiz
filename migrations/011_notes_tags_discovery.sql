-- Not ve etiketler (ürün ve rakip kaynağı için) ve yeni ürün keşfi ("yok say" işareti). Yalnızca ek tablolar/sütunlar; mevcut veriye dokunmaz.
CREATE TABLE IF NOT EXISTS tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id),
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS tags_org_name_uq ON tags(org_id, lower(name));

CREATE TABLE IF NOT EXISTS entity_tags (
  org_id uuid NOT NULL REFERENCES organizations(id),
  entity_type text NOT NULL CHECK (entity_type IN ('product','source')),
  entity_id uuid NOT NULL,
  tag_id uuid NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (entity_type, entity_id, tag_id)
);
CREATE INDEX IF NOT EXISTS entity_tags_tag_idx ON entity_tags(tag_id);

CREATE TABLE IF NOT EXISTS entity_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id),
  entity_type text NOT NULL CHECK (entity_type IN ('product','source')),
  entity_id uuid NOT NULL,
  body text NOT NULL,
  created_by uuid REFERENCES users(id),
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS entity_notes_entity_idx ON entity_notes(entity_type, entity_id, created_at DESC);

-- Yeni ürün keşfi: kullanıcı "eşleştirmeyeceğim" derse rakip ürünü listeden kalkar (silinmez, geri alınabilir).
ALTER TABLE competitor_products ADD COLUMN IF NOT EXISTS discovery_dismissed_at timestamptz;
ALTER TABLE competitor_products ADD COLUMN IF NOT EXISTS discovery_dismissed_by uuid REFERENCES users(id);
