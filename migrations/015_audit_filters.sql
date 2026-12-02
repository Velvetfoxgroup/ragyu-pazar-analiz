-- Yonetici islem kaydi: kisi / islem turu / tarih suzgecleri hizli calissin. Mevcut kayitlara dokunulmaz.
CREATE INDEX IF NOT EXISTS audit_org_actor_idx ON audit_log(org_id, actor_name, at DESC);
CREATE INDEX IF NOT EXISTS audit_org_action_idx ON audit_log(org_id, action text_pattern_ops, at DESC);
