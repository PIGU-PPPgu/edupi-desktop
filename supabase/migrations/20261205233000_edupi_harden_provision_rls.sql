-- M78: Defense-in-depth RLS hardening for edupi.workspace_provision_requests
-- Achieves 80/80 (100%) RLS enabled across the edupi schema.
-- Table is server/service_role-only (no anon/authenticated access).

ALTER TABLE IF EXISTS edupi.workspace_provision_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE edupi.workspace_provision_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE edupi.workspace_provision_requests TO service_role;

NOTIFY pgrst, 'reload schema';
