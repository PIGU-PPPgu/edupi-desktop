-- M70: Extend edupi.workspace_skills to natively support categorized Document Template Skills
-- (学案/导学案、日常/分层作业、试卷/小测、教案/教学设计、校本/教研、家校/通知).
-- One unified Skill entity powers BOTH:
--   1. Prompt-level structural outline & teacher habits (`content`, `enabled = true`)
--   2. Machine-enforced Word (.docx) layout contract (`template_spec_json`, auto-applied by category default)

ALTER TABLE edupi.workspace_skills
  ADD COLUMN IF NOT EXISTS template_category text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS is_default_template boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS template_spec_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS source_storage_path text NOT NULL DEFAULT '';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'edupi.workspace_skills'::regclass
      AND conname = 'workspace_skills_skill_kind_check'
  ) THEN
    ALTER TABLE edupi.workspace_skills
      DROP CONSTRAINT workspace_skills_skill_kind_check;
  END IF;

  ALTER TABLE edupi.workspace_skills
    ADD CONSTRAINT workspace_skills_skill_kind_check
    CHECK (skill_kind IN ('general', 'classroom_standard', 'document_template'));

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'edupi.workspace_skills'::regclass
      AND conname = 'workspace_skills_template_spec_object_check'
  ) THEN
    ALTER TABLE edupi.workspace_skills
      ADD CONSTRAINT workspace_skills_template_spec_object_check
      CHECK (jsonb_typeof(template_spec_json) = 'object');
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'edupi.workspace_skills'::regclass
      AND conname = 'workspace_skills_template_category_check'
  ) THEN
    ALTER TABLE edupi.workspace_skills
      ADD CONSTRAINT workspace_skills_template_category_check
      CHECK (
        skill_kind <> 'document_template'
        OR template_category IN ('study_guide', 'homework', 'exam', 'lesson_plan', 'research', 'notice')
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'edupi.workspace_skills'::regclass
      AND conname = 'workspace_skills_default_template_kind_check'
  ) THEN
    ALTER TABLE edupi.workspace_skills
      ADD CONSTRAINT workspace_skills_default_template_kind_check
      CHECK (skill_kind = 'document_template' OR is_default_template = false);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_workspace_skills_doc_template
  ON edupi.workspace_skills (workspace_id, skill_kind, template_category, enabled, is_default_template);

NOTIFY pgrst, 'reload schema';
