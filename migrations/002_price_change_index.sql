-- "Fiyat değişikliği tespit edilen siteler" sorguları zaman penceresiyle çalışır.
CREATE INDEX IF NOT EXISTS obs_org_time_idx ON price_observations(org_id, observed_at DESC);
CREATE INDEX IF NOT EXISTS runs_org_time_idx ON scrape_runs(org_id, started_at DESC);
