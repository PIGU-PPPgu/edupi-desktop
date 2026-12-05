-- M56: Permanent Cloud Storage & History for Classroom Live Recordings
CREATE TABLE IF NOT EXISTS edupi.classroom_recordings (
  recording_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES edupi.workspaces(id) ON DELETE CASCADE,
  local_session_id text NOT NULL,
  lesson_title text NOT NULL DEFAULT '课堂实录',
  subject text NOT NULL DEFAULT '',
  class_name text NOT NULL DEFAULT '',
  recorded_at timestamptz NOT NULL DEFAULT now(),
  duration_sec integer NOT NULL DEFAULT 0,
  slice_count integer NOT NULL DEFAULT 0,
  audio_storage_paths jsonb NOT NULL DEFAULT '[]'::jsonb,
  transcript text NOT NULL DEFAULT '',
  asr_source text NOT NULL DEFAULT 'none',
  acoustics jsonb NOT NULL DEFAULT '{}'::jsonb,
  board_snaps jsonb NOT NULL DEFAULT '[]'::jsonb,
  review_status text NOT NULL DEFAULT 'uploaded',
  review_error text,
  review_artifact_id text,
  review_markdown text NOT NULL DEFAULT '',
  obsidian_markdown text NOT NULL DEFAULT '',
  narrative_summary text NOT NULL DEFAULT '',
  signal_cards jsonb NOT NULL DEFAULT '[]'::jsonb,
  proposed_adaptations jsonb NOT NULL DEFAULT '[]'::jsonb,
  external_send boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  UNIQUE (workspace_id, local_session_id)
);

CREATE INDEX IF NOT EXISTS classroom_recordings_workspace_recorded_idx
  ON edupi.classroom_recordings (workspace_id, recorded_at DESC)
  WHERE deleted_at IS NULL;

ALTER TABLE edupi.classroom_recordings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS classroom_recordings_member_read ON edupi.classroom_recordings;
CREATE POLICY classroom_recordings_member_read
  ON edupi.classroom_recordings
  FOR SELECT
  TO authenticated
  USING (edupi.is_workspace_member(workspace_id));

GRANT SELECT ON edupi.classroom_recordings TO authenticated;
GRANT ALL ON edupi.classroom_recordings TO service_role;

DROP TRIGGER IF EXISTS trg_classroom_recordings_updated_at ON edupi.classroom_recordings;
CREATE TRIGGER trg_classroom_recordings_updated_at
  BEFORE UPDATE ON edupi.classroom_recordings
  FOR EACH ROW
  EXECUTE FUNCTION edupi.set_updated_at();

-- Ensure edupi-materials bucket also allows CoreAudio fallback audio/x-caf in addition to audio/mp4 & audio/aac
UPDATE storage.buckets
SET allowed_mime_types = array_append(allowed_mime_types, 'audio/x-caf')
WHERE id = 'edupi-materials'
  AND allowed_mime_types IS NOT NULL
  AND NOT ('audio/x-caf' = ANY(allowed_mime_types));

NOTIFY pgrst, 'reload schema';
