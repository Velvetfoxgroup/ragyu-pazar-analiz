-- Ragyu sayfalarını topluca "şimdi oku": çalıştırma kaydı + her okumanın bitiş zamanı (ilerleme/sonuç özeti için).
ALTER TABLE own_urls ADD COLUMN IF NOT EXISTS last_checked_at timestamptz;   -- son okuma denemesinin (başarılı/hatalı) bittiği an
ALTER TABLE own_urls ADD COLUMN IF NOT EXISTS bulk_run_id uuid;               -- bu adresi kapsayan son toplu okuma

CREATE TABLE own_bulk_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id),
  status text NOT NULL DEFAULT 'running',        -- running | done
  total integer NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  created_by uuid REFERENCES users(id)
);
-- Kurum başına aynı anda yalnızca bir toplu okuma çalışabilir (çift tıklama çift iş çıkarmaz).
CREATE UNIQUE INDEX own_bulk_runs_one_running ON own_bulk_runs(org_id) WHERE status='running';
