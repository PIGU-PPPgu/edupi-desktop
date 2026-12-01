-- M57: Rich Classroom Recording Analysis (Polished Transcript, Mind Map, Knowledge Points, Seewo-Style Analytics & Async Background Job Progress)
ALTER TABLE edupi.classroom_recordings
  ADD COLUMN IF NOT EXISTS polished_transcript text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS mind_map jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS knowledge_points jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS teaching_analysis jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS processing_stage text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS processing_progress integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS asr_model text NOT NULL DEFAULT '';

NOTIFY pgrst, 'reload schema';
