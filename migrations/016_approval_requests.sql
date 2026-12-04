-- Editörün yaptığı ve sistem yöneticisi onayı gereken işlemler (yeni kaynak, kaynak ayarı, günlük sınırı aşan toplu tarama).
CREATE TABLE approval_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id),
  kind text NOT NULL CHECK (kind IN ('source_create','source_update','bulk_activate','own_check_all')),
  summary text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','failed')),
  requested_by uuid REFERENCES users(id),
  requested_name text,
  decided_by uuid REFERENCES users(id),
  decided_name text,
  decided_at timestamptz,
  decision_note text,
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX approval_requests_org_status_idx ON approval_requests(org_id, status, created_at DESC);
