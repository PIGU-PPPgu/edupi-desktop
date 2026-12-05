-- Preserve per-provider API keys, base URLs, and model IDs so switching LLM providers never loses saved keys.
ALTER TABLE edupi.workspace_ai_settings
  ADD COLUMN IF NOT EXISTS saved_profiles jsonb NOT NULL DEFAULT '{}'::jsonb;

UPDATE edupi.workspace_ai_settings
SET saved_profiles = jsonb_set(
  COALESCE(saved_profiles, '{}'::jsonb),
  ARRAY[provider],
  jsonb_build_object(
    'base_url', base_url,
    'model_id', model_id,
    'api_key', api_key,
    'updated_at', updated_at
  ),
  true
)
WHERE COALESCE(api_key, '') <> ''
  AND NOT (COALESCE(saved_profiles, '{}'::jsonb) ? provider);
