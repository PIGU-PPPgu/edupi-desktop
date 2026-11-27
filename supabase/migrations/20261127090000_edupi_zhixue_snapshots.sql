-- Zhixue Dual-Path (Cloud Pure-HTTP + Desktop Push) Canonical Snapshot Store
-- Strictly isolated per workspace_id with RLS; never exposes raw cookies/tokens to clients.

CREATE TABLE IF NOT EXISTS edupi.zhixue_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES edupi.workspaces(id) ON DELETE CASCADE,
  snapshot_key text NOT NULL,
  source text NOT NULL DEFAULT 'cloud' CHECK (source IN ('cloud', 'desktop', 'manual')),
  class_name text NOT NULL,
  class_id text,
  school_id text,
  subject_code text NOT NULL DEFAULT '02',
  subject_name text,
  phase_code text NOT NULL DEFAULT '04',
  grade_code text,
  month text NOT NULL,
  completeness text NOT NULL DEFAULT 'base_performance',
  reports_count integer NOT NULL DEFAULT 0,
  students_count integer NOT NULL DEFAULT 0,
  avg_score_rate numeric(6, 2),
  reports_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  students_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  weak_points_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  synced_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, snapshot_key)
);

CREATE INDEX IF NOT EXISTS idx_zhixue_snapshots_ws_month
  ON edupi.zhixue_snapshots (workspace_id, month DESC, synced_at DESC);

ALTER TABLE edupi.zhixue_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS zhixue_snapshots_workspace_access ON edupi.zhixue_snapshots;
CREATE POLICY zhixue_snapshots_workspace_access
  ON edupi.zhixue_snapshots
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM edupi.workspace_members m
      WHERE m.workspace_id = zhixue_snapshots.workspace_id
        AND m.account_id = auth.uid()
        AND m.revoked_at IS NULL
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM edupi.workspace_members m
      WHERE m.workspace_id = zhixue_snapshots.workspace_id
        AND m.account_id = auth.uid()
        AND m.revoked_at IS NULL
    )
  );

GRANT ALL ON edupi.zhixue_snapshots TO service_role;
GRANT SELECT ON edupi.zhixue_snapshots TO authenticated;
