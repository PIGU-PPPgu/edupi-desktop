-- EduPi Chat Controls: Thinking Level & Cloud/Desktop Execution Target
-- Additive, idempotent migration.

ALTER TABLE edupi.workspace_ai_settings
  ADD COLUMN IF NOT EXISTS thinking_level TEXT NOT NULL DEFAULT 'off'
    CHECK (thinking_level IN ('off', 'low', 'medium', 'high'));

ALTER TABLE edupi.workspace_ai_settings
  ADD COLUMN IF NOT EXISTS execution_target TEXT NOT NULL DEFAULT 'auto'
    CHECK (execution_target IN ('auto', 'cloud', 'desktop'));
