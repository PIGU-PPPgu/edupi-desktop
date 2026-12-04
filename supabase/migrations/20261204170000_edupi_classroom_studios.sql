-- M72.5: Native Mobile Classroom Studios (5 standardized contracts: points, duty, seating, comments, parent_meeting)
-- Keeps edupi-mobile-dashboard-v1 contract hash intact and isolates workspace data via RLS.

CREATE TABLE IF NOT EXISTS edupi.classroom_studios (
  workspace_id uuid NOT NULL REFERENCES edupi.workspaces(id) ON DELETE CASCADE,
  studio_id text NOT NULL,
  class_name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('points', 'duty', 'seating', 'comments', 'parent_meeting')),
  schema_version integer NOT NULL DEFAULT 1 CHECK (schema_version >= 1 AND schema_version <= 10),
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  source text NOT NULL DEFAULT 'local_sync',
  snapshot_as_of text,
  state_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, studio_id),
  CONSTRAINT classroom_studios_ws_class_kind_uniq UNIQUE (workspace_id, class_name, kind)
);

CREATE INDEX IF NOT EXISTS classroom_studios_ws_class_idx
  ON edupi.classroom_studios (workspace_id, class_name, kind);

ALTER TABLE edupi.classroom_studios ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS classroom_studios_member_all ON edupi.classroom_studios;
CREATE POLICY classroom_studios_member_all
  ON edupi.classroom_studios
  FOR ALL
  TO authenticated
  USING (edupi.is_workspace_member(workspace_id))
  WITH CHECK (edupi.is_workspace_member(workspace_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON edupi.classroom_studios TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
