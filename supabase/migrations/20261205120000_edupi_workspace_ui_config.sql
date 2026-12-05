-- M77: Per-workspace sandbox UI customization + mentor_pair studio kind
-- Additive migration only. New external teacher workspaces default to mentor_pair = false.

CREATE TABLE IF NOT EXISTS edupi.workspace_ui_config (
  workspace_id uuid PRIMARY KEY REFERENCES edupi.workspaces(id) ON DELETE CASCADE,
  config_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE edupi.workspace_ui_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS workspace_ui_config_member_all ON edupi.workspace_ui_config;
CREATE POLICY workspace_ui_config_member_all
  ON edupi.workspace_ui_config
  FOR ALL
  TO authenticated
  USING (edupi.is_workspace_member(workspace_id))
  WITH CHECK (edupi.is_workspace_member(workspace_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON edupi.workspace_ui_config TO authenticated, service_role;

-- Seed owner sandbox with personal mentor_pair module enabled (idempotent; skips cleanly if absent)
INSERT INTO edupi.workspace_ui_config (workspace_id, config_json, revision)
SELECT
  w.id,
  jsonb_build_object(
    'homeroom_quick_tiles', jsonb_build_array('checkin', 'points', 'praise', 'duty', 'homework', 'mentor_pair'),
    'homeroom_quick_limit', 6,
    'enabled_modules', jsonb_build_object(
      'mentor_pair', true,
      'parent_meeting', true,
      'homework_action', true
    )
  ),
  1
FROM edupi.workspaces AS w
WHERE w.id = '03993cf6-eb11-4039-a161-09060a5a2d85'::uuid
ON CONFLICT (workspace_id) DO NOTHING;

-- Extend edupi.classroom_studios.kind CHECK constraint to allow 'mentor_pair'
DO $$
DECLARE
  con_name text;
BEGIN
  FOR con_name IN
    SELECT c.conname
    FROM pg_constraint AS c
    JOIN pg_class AS t ON t.oid = c.conrelid
    JOIN pg_namespace AS n ON n.oid = t.relnamespace
    WHERE n.nspname = 'edupi'
      AND t.relname = 'classroom_studios'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%kind%'
  LOOP
    EXECUTE format('ALTER TABLE edupi.classroom_studios DROP CONSTRAINT IF EXISTS %I', con_name);
  END LOOP;
END $$;

ALTER TABLE edupi.classroom_studios
  ADD CONSTRAINT classroom_studios_kind_check
  CHECK (kind IN ('points', 'duty', 'seating', 'comments', 'parent_meeting', 'mentor_pair'));

NOTIFY pgrst, 'reload schema';
