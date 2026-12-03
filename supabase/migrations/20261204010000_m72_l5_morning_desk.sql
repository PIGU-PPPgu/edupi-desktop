-- M72: True L5 Morning Ready Desk & Multi-Source Signal Radar
-- Integrates DingTalk (dws / notices), Fixed Weekly Timetable, Zhixuewang Snapshots, and Watched Desktop Folders
-- into an unattended pre-work real-file production pipeline (true XeLaTeX PDF / native Word OMML / Excel)
-- with strict anti-noise filtering.

CREATE TABLE IF NOT EXISTS edupi.l5_signal_inbox (
  signal_id text PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES edupi.workspaces(id) ON DELETE CASCADE,
  source_kind text NOT NULL CHECK (source_kind IN ('dingtalk', 'timetable', 'zhixue', 'desktop_folder', 'manual_clip')),
  source_ref text NOT NULL,
  title text NOT NULL,
  summary text NOT NULL DEFAULT '',
  due_date text,
  due_time text,
  priority integer NOT NULL DEFAULT 60 CHECK (priority >= 0 AND priority <= 100),
  action_kind text NOT NULL DEFAULT 'submit_file' CHECK (action_kind IN ('submit_file', 'class_prep', 'exam_review', 'followup')),
  deliverable_format text NOT NULL DEFAULT 'latex_pdf' CHECK (deliverable_format IN ('latex_pdf', 'word_docx', 'xlsx', 'pptx')),
  raw_context_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'producing', 'ready', 'dismissed', 'done')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT l5_signal_inbox_ws_source_ref_uniq UNIQUE (workspace_id, source_kind, source_ref)
);

CREATE INDEX IF NOT EXISTS l5_signal_inbox_ws_status_idx
  ON edupi.l5_signal_inbox (workspace_id, status, due_date, priority DESC);

CREATE TABLE IF NOT EXISTS edupi.l5_morning_briefs (
  brief_id text PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES edupi.workspaces(id) ON DELETE CASCADE,
  brief_date text NOT NULL,
  headline text NOT NULL DEFAULT '',
  timeline_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  deliverables_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  alerts_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  sources_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  pushed_at timestamptz,
  generated_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT l5_morning_briefs_ws_date_uniq UNIQUE (workspace_id, brief_date)
);

CREATE INDEX IF NOT EXISTS l5_morning_briefs_ws_date_idx
  ON edupi.l5_morning_briefs (workspace_id, brief_date DESC);

CREATE TABLE IF NOT EXISTS edupi.l5_desk_settings (
  workspace_id uuid PRIMARY KEY REFERENCES edupi.workspaces(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT true,
  morning_push_time text NOT NULL DEFAULT '07:20',
  preproduce_time text NOT NULL DEFAULT '06:15',
  daily_max_files integer NOT NULL DEFAULT 3 CHECK (daily_max_files >= 1 AND daily_max_files <= 6),
  strict_no_noise boolean NOT NULL DEFAULT true,
  sources_enabled_json jsonb NOT NULL DEFAULT '{"dingtalk":true,"timetable":true,"zhixue":true,"desktop_folder":true}'::jsonb,
  last_dingtalk_sync_at timestamptz,
  last_desktop_sync_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE edupi.l5_signal_inbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE edupi.l5_morning_briefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE edupi.l5_desk_settings ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'edupi' AND tablename = 'l5_signal_inbox' AND policyname = 'l5_signal_inbox_member_all'
  ) THEN
    CREATE POLICY l5_signal_inbox_member_all ON edupi.l5_signal_inbox
      FOR ALL TO authenticated
      USING (edupi.is_workspace_member(workspace_id))
      WITH CHECK (edupi.is_workspace_member(workspace_id));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'edupi' AND tablename = 'l5_morning_briefs' AND policyname = 'l5_morning_briefs_member_all'
  ) THEN
    CREATE POLICY l5_morning_briefs_member_all ON edupi.l5_morning_briefs
      FOR ALL TO authenticated
      USING (edupi.is_workspace_member(workspace_id))
      WITH CHECK (edupi.is_workspace_member(workspace_id));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'edupi' AND tablename = 'l5_desk_settings' AND policyname = 'l5_desk_settings_member_all'
  ) THEN
    CREATE POLICY l5_desk_settings_member_all ON edupi.l5_desk_settings
      FOR ALL TO authenticated
      USING (edupi.is_workspace_member(workspace_id))
      WITH CHECK (edupi.is_workspace_member(workspace_id));
  END IF;
END
$$;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE edupi.l5_signal_inbox TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE edupi.l5_morning_briefs TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE edupi.l5_desk_settings TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
