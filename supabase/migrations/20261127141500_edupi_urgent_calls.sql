-- M36 (Build 29): EduPi Urgent Incoming Calls ("WeChat/FaceTime-style" AI Urgent Call Queue)
-- Supports immediate & scheduled urgent calls with APNs Time-Sensitive delivery, snooze/answer/decline tracking,
-- deduplication guard, and Realtime foreground push into mobile Incoming Call UI.

CREATE TABLE IF NOT EXISTS edupi.urgent_calls (
  call_id TEXT PRIMARY KEY,
  workspace_id UUID NOT NULL REFERENCES edupi.workspaces(id) ON DELETE CASCADE,
  created_by UUID,
  urgency TEXT NOT NULL DEFAULT 'urgent'
    CHECK (urgency IN ('critical', 'urgent', 'high')),
  category TEXT NOT NULL DEFAULT 'manual'
    CHECK (category IN ('safety', 'class_soon', 'deadline', 'zhixue_alert', 'artifact_ready', 'manual')),
  caller_name TEXT NOT NULL DEFAULT '小派 · 紧急来电',
  title TEXT NOT NULL,
  briefing TEXT NOT NULL,
  session_id TEXT,
  task_id TEXT,
  dedupe_key TEXT,
  status TEXT NOT NULL DEFAULT 'ringing'
    CHECK (status IN ('scheduled', 'ringing', 'answered', 'declined', 'snoozed', 'missed', 'cancelled')),
  scheduled_for TIMESTAMPTZ NOT NULL DEFAULT now(),
  ring_started_at TIMESTAMPTZ,
  answered_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  snoozed_until TIMESTAMPTZ,
  pushed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_edupi_urgent_calls_ws_status
  ON edupi.urgent_calls (workspace_id, status, scheduled_for DESC);

CREATE INDEX IF NOT EXISTS idx_edupi_urgent_calls_due
  ON edupi.urgent_calls (scheduled_for)
  WHERE status IN ('scheduled', 'snoozed') AND pushed_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_edupi_urgent_calls_dedupe_active
  ON edupi.urgent_calls (workspace_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL AND status IN ('scheduled', 'ringing', 'snoozed');

ALTER TABLE edupi.urgent_calls ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS urgent_calls_workspace_access ON edupi.urgent_calls;
CREATE POLICY urgent_calls_workspace_access
  ON edupi.urgent_calls
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM edupi.workspace_members m
      WHERE m.workspace_id = urgent_calls.workspace_id
        AND m.account_id = auth.uid()
        AND m.revoked_at IS NULL
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM edupi.workspace_members m
      WHERE m.workspace_id = urgent_calls.workspace_id
        AND m.account_id = auth.uid()
        AND m.revoked_at IS NULL
    )
  );

GRANT ALL ON TABLE edupi.urgent_calls TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE edupi.urgent_calls TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'edupi'
      AND tablename = 'urgent_calls'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE edupi.urgent_calls;
  END IF;
END $$;
