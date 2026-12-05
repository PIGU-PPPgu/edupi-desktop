-- M73: L4 Event-Driven Homework Action Chains + Feedback Calibration + Agent Bucket Spaces & Knowledge Index
-- Cleanly additive; does not alter edupi-mobile-dashboard-v1 contract hash or sibling Core l5-engine tables.

CREATE TABLE IF NOT EXISTS edupi.l4_action_chains (
  chain_id text PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES edupi.workspaces(id) ON DELETE CASCADE,
  trigger_kind text NOT NULL CHECK (trigger_kind IN (
    'zhixue_homework_scan',
    'dingtalk_deadline',
    'desktop_file',
    'weak_signal_streak',
    'pre_class_prep'
  )),
  source_ref text NOT NULL,
  class_name text NOT NULL DEFAULT '',
  subject_name text NOT NULL DEFAULT '',
  title text NOT NULL,
  summary text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'detected' CHECK (status IN (
    'detected',
    'notified',
    'in_progress',
    'follow_up_due',
    'resolved',
    'dismissed'
  )),
  priority integer NOT NULL DEFAULT 80 CHECK (priority >= 0 AND priority <= 100),
  facts_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  proposals_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  next_followup_at timestamptz,
  notified_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT l4_action_chains_ws_source_uniq UNIQUE (workspace_id, trigger_kind, source_ref)
);

CREATE INDEX IF NOT EXISTS l4_action_chains_ws_status_idx
  ON edupi.l4_action_chains (workspace_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS edupi.l4_feedback_weights (
  workspace_id uuid NOT NULL REFERENCES edupi.workspaces(id) ON DELETE CASCADE,
  proposal_kind text NOT NULL,
  accepted_count integer NOT NULL DEFAULT 0,
  skipped_count integer NOT NULL DEFAULT 0,
  undone_count integer NOT NULL DEFAULT 0,
  weight double precision NOT NULL DEFAULT 1.0 CHECK (weight >= 0.2 AND weight <= 2.5),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, proposal_kind)
);

CREATE TABLE IF NOT EXISTS edupi.bucket_spaces (
  workspace_id uuid PRIMARY KEY REFERENCES edupi.workspaces(id) ON DELETE CASCADE,
  space_id text NOT NULL UNIQUE,
  bucket_name text NOT NULL DEFAULT '6564-edupi-d8geoqfscac30a9f4-1304959796',
  region text NOT NULL DEFAULT 'ap-shanghai',
  quota_bytes bigint NOT NULL DEFAULT 10737418240 CHECK (quota_bytes > 0), -- 10 GiB default per workspace space
  used_bytes bigint NOT NULL DEFAULT 0,
  unique_bytes bigint NOT NULL DEFAULT 0,
  dedupe_saved_bytes bigint NOT NULL DEFAULT 0,
  active_file_count integer NOT NULL DEFAULT 0,
  trashed_file_count integer NOT NULL DEFAULT 0,
  duplicate_file_count integer NOT NULL DEFAULT 0,
  native_space_dir_ready boolean NOT NULL DEFAULT false,
  native_quota_api_supported boolean NOT NULL DEFAULT false,
  last_indexed_at timestamptz,
  last_backup_at timestamptz,
  last_backup_key text,
  last_backup_bytes bigint,
  last_studio_snapshot_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS edupi.bucket_file_index (
  object_id text PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES edupi.workspaces(id) ON DELETE CASCADE,
  space_id text NOT NULL,
  folder text NOT NULL DEFAULT 'materials' CHECK (folder IN (
    'materials',
    'deliverables',
    'recordings',
    'studios',
    'zhixue',
    'trash',
    'backups'
  )),
  title text NOT NULL DEFAULT '',
  file_name text NOT NULL,
  storage_key text NOT NULL,
  ext text NOT NULL DEFAULT '',
  mime_type text NOT NULL DEFAULT 'application/octet-stream',
  size_bytes bigint NOT NULL DEFAULT 0,
  sha256 text NOT NULL DEFAULT '',
  is_duplicate boolean NOT NULL DEFAULT false,
  duplicate_of_key text,
  formula_count integer NOT NULL DEFAULT 0,
  page_count integer,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'trashed')),
  previous_folder text,
  trashed_at timestamptz,
  version_num integer NOT NULL DEFAULT 1,
  tags_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  preview_snippet text NOT NULL DEFAULT '',
  extracted_text text NOT NULL DEFAULT '',
  chunk_count integer NOT NULL DEFAULT 0,
  chunks_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  indexed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bucket_file_index_ws_key_uniq UNIQUE (workspace_id, storage_key)
);

CREATE INDEX IF NOT EXISTS bucket_file_index_ws_status_folder_idx
  ON edupi.bucket_file_index (workspace_id, status, folder, updated_at DESC);

CREATE INDEX IF NOT EXISTS bucket_file_index_ws_sha_idx
  ON edupi.bucket_file_index (workspace_id, sha256)
  WHERE sha256 <> '';

ALTER TABLE edupi.l4_action_chains ENABLE ROW LEVEL SECURITY;
ALTER TABLE edupi.l4_feedback_weights ENABLE ROW LEVEL SECURITY;
ALTER TABLE edupi.bucket_spaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE edupi.bucket_file_index ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS l4_action_chains_member_all ON edupi.l4_action_chains;
CREATE POLICY l4_action_chains_member_all
  ON edupi.l4_action_chains FOR ALL TO authenticated
  USING (edupi.is_workspace_member(workspace_id))
  WITH CHECK (edupi.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS l4_feedback_weights_member_all ON edupi.l4_feedback_weights;
CREATE POLICY l4_feedback_weights_member_all
  ON edupi.l4_feedback_weights FOR ALL TO authenticated
  USING (edupi.is_workspace_member(workspace_id))
  WITH CHECK (edupi.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS bucket_spaces_member_all ON edupi.bucket_spaces;
CREATE POLICY bucket_spaces_member_all
  ON edupi.bucket_spaces FOR ALL TO authenticated
  USING (edupi.is_workspace_member(workspace_id))
  WITH CHECK (edupi.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS bucket_file_index_member_all ON edupi.bucket_file_index;
CREATE POLICY bucket_file_index_member_all
  ON edupi.bucket_file_index FOR ALL TO authenticated
  USING (edupi.is_workspace_member(workspace_id))
  WITH CHECK (edupi.is_workspace_member(workspace_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON
  edupi.l4_action_chains,
  edupi.l4_feedback_weights,
  edupi.bucket_spaces,
  edupi.bucket_file_index
  TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
