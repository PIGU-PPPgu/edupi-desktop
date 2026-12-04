-- M75: Mobile client crash telemetry (AppErrorBoundary & global JS errors)
-- Additive-only migration; does not alter any previously deployed migration file.

CREATE TABLE IF NOT EXISTS edupi.mobile_client_errors (
  report_id text PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES edupi.workspaces(id) ON DELETE CASCADE,
  user_id uuid,
  source text NOT NULL DEFAULT 'error_boundary' CHECK (source IN (
    'error_boundary',
    'global_js',
    'unhandled_promise',
    'manual'
  )),
  fingerprint text NOT NULL,
  error_name text NOT NULL DEFAULT 'Error',
  error_message text NOT NULL,
  component_stack text NOT NULL DEFAULT '',
  stack_trace text NOT NULL DEFAULT '',
  route_path text NOT NULL DEFAULT '',
  app_version text NOT NULL DEFAULT '',
  build_number text NOT NULL DEFAULT '',
  platform text NOT NULL DEFAULT 'unknown',
  os_version text NOT NULL DEFAULT '',
  is_fatal boolean NOT NULL DEFAULT false,
  occurrence_count integer NOT NULL DEFAULT 1 CHECK (occurrence_count >= 1),
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS mobile_client_errors_ws_last_seen_idx
  ON edupi.mobile_client_errors (workspace_id, last_seen_at DESC);

CREATE INDEX IF NOT EXISTS mobile_client_errors_ws_fp_idx
  ON edupi.mobile_client_errors (workspace_id, fingerprint, last_seen_at DESC);

ALTER TABLE edupi.mobile_client_errors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS mobile_client_errors_member_all ON edupi.mobile_client_errors;
CREATE POLICY mobile_client_errors_member_all
  ON edupi.mobile_client_errors FOR ALL TO authenticated
  USING (edupi.is_workspace_member(workspace_id))
  WITH CHECK (edupi.is_workspace_member(workspace_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON
  edupi.mobile_client_errors
  TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
