-- M58 Hardening: Atomic JSONB slice merge RPC (eliminates concurrent read-modify-write slice loss
-- and metadata clobbering) + workspace_skills CHECK constraints.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'edupi.workspace_skills'::regclass
      AND conname = 'workspace_skills_rubric_object_check'
  ) THEN
    ALTER TABLE edupi.workspace_skills
      ADD CONSTRAINT workspace_skills_rubric_object_check
      CHECK (jsonb_typeof(rubric_json) = 'object');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'edupi.workspace_skills'::regclass
      AND conname = 'workspace_skills_apply_classroom_kind_check'
  ) THEN
    ALTER TABLE edupi.workspace_skills
      ADD CONSTRAINT workspace_skills_apply_classroom_kind_check
      CHECK (skill_kind = 'classroom_standard' OR apply_to_classroom = false);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION edupi.append_classroom_audio_slice(
  p_workspace_id uuid,
  p_local_session_id text,
  p_slice_index integer,
  p_total_slices integer,
  p_storage_path text,
  p_bytes integer,
  p_mime text,
  p_lesson_title text DEFAULT '课堂实录',
  p_subject text DEFAULT '',
  p_class_name text DEFAULT '',
  p_duration_sec integer DEFAULT 0
)
RETURNS TABLE (
  recording_id uuid,
  slice_count integer,
  audio_storage_paths jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = edupi, public
AS $$
DECLARE
  v_new_elem jsonb;
BEGIN
  v_new_elem := jsonb_build_object(
    'index', p_slice_index,
    'path', p_storage_path,
    'bytes', GREATEST(0, COALESCE(p_bytes, 0)),
    'mime', COALESCE(NULLIF(p_mime, ''), 'audio/mp4')
  );

  INSERT INTO edupi.classroom_recordings (
    workspace_id,
    local_session_id,
    lesson_title,
    subject,
    class_name,
    duration_sec,
    slice_count,
    audio_storage_paths,
    review_status,
    external_send
  )
  VALUES (
    p_workspace_id,
    p_local_session_id,
    COALESCE(NULLIF(p_lesson_title, ''), '课堂实录'),
    COALESCE(p_subject, ''),
    COALESCE(p_class_name, ''),
    GREATEST(0, COALESCE(p_duration_sec, 0)),
    GREATEST(1, COALESCE(p_total_slices, p_slice_index)),
    jsonb_build_array(v_new_elem),
    'uploaded',
    false
  )
  ON CONFLICT (workspace_id, local_session_id) DO UPDATE SET
    audio_storage_paths = (
      SELECT COALESCE(jsonb_agg(elem ORDER BY (elem->>'index')::int), '[]'::jsonb)
      FROM (
        SELECT elem
        FROM jsonb_array_elements(COALESCE(edupi.classroom_recordings.audio_storage_paths, '[]'::jsonb)) AS elem
        WHERE COALESCE((elem->>'index')::int, -1) <> p_slice_index
          AND COALESCE(elem->>'path', '') <> p_storage_path
        UNION ALL
        SELECT v_new_elem
      ) AS merged
    ),
    slice_count = GREATEST(
      edupi.classroom_recordings.slice_count,
      COALESCE(p_total_slices, p_slice_index),
      p_slice_index
    ),
    updated_at = now()
  WHERE edupi.classroom_recordings.deleted_at IS NULL;

  RETURN QUERY
  SELECT
    r.recording_id,
    r.slice_count,
    r.audio_storage_paths
  FROM edupi.classroom_recordings r
  WHERE r.workspace_id = p_workspace_id
    AND r.local_session_id = p_local_session_id
    AND r.deleted_at IS NULL
  LIMIT 1;
END;
$$;

REVOKE ALL ON FUNCTION edupi.append_classroom_audio_slice(uuid, text, integer, integer, text, integer, text, text, text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION edupi.append_classroom_audio_slice(uuid, text, integer, integer, text, integer, text, text, text, text, integer) TO service_role;

NOTIFY pgrst, 'reload schema';
