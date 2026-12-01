-- M58: Extend edupi.workspace_skills to natively support School / Group Classroom Evaluation Standards
-- (e.g. 心动课堂3.0, 生本课堂评价量表, etc.).
-- One unified Skill entity powers BOTH:
--   1. Chat lesson-plan generation & teaching-design evaluation (`enabled = true`)
--   2. Classroom Live recording background analysis (`enabled = true AND apply_to_classroom = true`)

ALTER TABLE edupi.workspace_skills
  ADD COLUMN IF NOT EXISTS skill_kind text NOT NULL DEFAULT 'general',
  ADD COLUMN IF NOT EXISTS apply_to_classroom boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS rubric_json jsonb NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'workspace_skills_skill_kind_check'
  ) THEN
    ALTER TABLE edupi.workspace_skills
      ADD CONSTRAINT workspace_skills_skill_kind_check
      CHECK (skill_kind IN ('general', 'classroom_standard'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_workspace_skills_classroom_std
  ON edupi.workspace_skills (workspace_id, skill_kind, enabled, apply_to_classroom);

NOTIFY pgrst, 'reload schema';
