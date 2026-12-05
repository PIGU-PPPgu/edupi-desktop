-- M79: Multi-tenant isolation & quota hardening (purely additive migration)
-- 1. Revoke direct authenticated write grants on server-managed tables (prevents cross-tenant storage_key injection & space_id squatting)
-- 2. Enforce CHECK constraint on edupi.bucket_file_index.storage_key prefix = workspace_id || '/'
-- 3. Authoritative idempotent schema/RLS lock for edupi.workspace_connectors (and belt-and-suspenders REVOKE on secret tables)
-- 4. Atomic consume_voice_trial_call RPC (eliminates concurrent TOCTOU voice trial over-consumption)
-- 5. Secondary workspace trigger: extra workspaces minted via create_workspace get voice_trial_limit = 0 (blocks free trial farming)

-- ---------------------------------------------------------------------------
-- 1. Revoke direct client INSERT/UPDATE/DELETE on server-managed tables
--    (SELECT remains governed by workspace_members RLS where already granted)
-- ---------------------------------------------------------------------------
REVOKE INSERT, UPDATE, DELETE ON TABLE edupi.bucket_file_index FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON TABLE edupi.bucket_spaces FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON TABLE edupi.l5_morning_briefs FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON TABLE edupi.l5_signal_inbox FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON TABLE edupi.l4_action_chains FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE edupi.bucket_file_index TO service_role;
GRANT ALL ON TABLE edupi.bucket_spaces TO service_role;
GRANT ALL ON TABLE edupi.l5_morning_briefs TO service_role;
GRANT ALL ON TABLE edupi.l5_signal_inbox TO service_role;
GRANT ALL ON TABLE edupi.l4_action_chains TO service_role;

-- ---------------------------------------------------------------------------
-- 2. Enforce workspace-scoped storage_key CHECK constraint on bucket_file_index
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'edupi.bucket_file_index'::regclass
      AND conname = 'bucket_file_index_storage_key_scoped'
  ) THEN
    ALTER TABLE edupi.bucket_file_index
      ADD CONSTRAINT bucket_file_index_storage_key_scoped
      CHECK (
        storage_key IS NULL
        OR (
          storage_key LIKE (workspace_id::text || '/%')
          AND position('..' IN storage_key) = 0
          AND position(E'\\' IN storage_key) = 0
          AND position('%2e' IN lower(storage_key)) = 0
          AND position('%2f' IN lower(storage_key)) = 0
          AND position('%5c' IN lower(storage_key)) = 0
        )
      ) NOT VALID;
    ALTER TABLE edupi.bucket_file_index
      VALIDATE CONSTRAINT bucket_file_index_storage_key_scoped;
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 3. Authoritative idempotent definition & RLS lock for workspace_connectors
--    + belt-and-suspenders lock on all server-only secret/admin tables
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS edupi.workspace_connectors (
  workspace_id uuid NOT NULL REFERENCES edupi.workspaces(id) ON DELETE CASCADE,
  connector_id text NOT NULL,
  display_name text NOT NULL,
  category text NOT NULL DEFAULT 'collab'::text,
  enabled boolean NOT NULL DEFAULT true,
  credentials_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  meta_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_status text,
  last_error text,
  last_tested_at timestamptz,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, connector_id)
);

ALTER TABLE IF EXISTS edupi.workspace_connectors ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE edupi.workspace_connectors FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE edupi.workspace_connectors TO service_role;

REVOKE ALL ON TABLE edupi.workspace_ai_settings FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE edupi.workspace_mcp_servers FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE edupi.workspace_skills FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE edupi.beta_invite_codes FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE edupi.beta_invite_redemptions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE edupi.workspace_provision_requests FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Atomic voice trial quota consumption RPC (service_role ONLY)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION edupi.consume_voice_trial_call(
  p_workspace_id uuid,
  p_today date,
  p_default_trial_limit integer DEFAULT 3,
  p_default_daily_limit integer DEFAULT 3,
  p_billing_tier text DEFAULT 'beta_byok',
  p_require_byok boolean DEFAULT true
)
RETURNS TABLE (
  allowed boolean,
  voice_calls_used integer,
  voice_calls_today integer,
  voice_trial_limit integer,
  voice_daily_limit integer,
  trial_remaining integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, edupi
AS $$
DECLARE
  v_row edupi.workspace_beta_quotas%ROWTYPE;
  v_safe_tier text := CASE
    WHEN p_billing_tier IN ('owner', 'beta_byok', 'beta_sponsored') THEN p_billing_tier
    ELSE 'beta_byok'
  END;
  v_eff_today integer;
BEGIN
  INSERT INTO edupi.workspace_beta_quotas (
    workspace_id,
    billing_tier,
    require_byok,
    voice_trial_limit,
    voice_calls_used,
    voice_daily_limit,
    voice_calls_today,
    voice_today_date,
    updated_at
  ) VALUES (
    p_workspace_id,
    v_safe_tier,
    COALESCE(p_require_byok, true),
    GREATEST(0, COALESCE(p_default_trial_limit, 3)),
    0,
    GREATEST(0, COALESCE(p_default_daily_limit, 3)),
    0,
    p_today,
    now()
  )
  ON CONFLICT (workspace_id) DO NOTHING;

  SELECT *
    INTO v_row
    FROM edupi.workspace_beta_quotas q
   WHERE q.workspace_id = p_workspace_id
   FOR UPDATE;

  v_eff_today := CASE
    WHEN v_row.voice_today_date = p_today THEN v_row.voice_calls_today
    ELSE 0
  END;

  IF v_row.voice_calls_used >= v_row.voice_trial_limit
     OR v_eff_today >= v_row.voice_daily_limit THEN
    RETURN QUERY SELECT
      false,
      v_row.voice_calls_used,
      v_eff_today,
      v_row.voice_trial_limit,
      v_row.voice_daily_limit,
      0;
    RETURN;
  END IF;

  UPDATE edupi.workspace_beta_quotas q
     SET voice_calls_used = v_row.voice_calls_used + 1,
         voice_calls_today = v_eff_today + 1,
         voice_today_date = p_today,
         updated_at = now()
   WHERE q.workspace_id = p_workspace_id
   RETURNING * INTO v_row;

  RETURN QUERY SELECT
    true,
    v_row.voice_calls_used,
    v_row.voice_calls_today,
    v_row.voice_trial_limit,
    v_row.voice_daily_limit,
    GREATEST(
      0,
      LEAST(
        v_row.voice_trial_limit - v_row.voice_calls_used,
        v_row.voice_daily_limit - v_row.voice_calls_today
      )
    );
END;
$$;

REVOKE ALL ON FUNCTION edupi.consume_voice_trial_call(uuid, date, integer, integer, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION edupi.consume_voice_trial_call(uuid, date, integer, integer, text, boolean) TO service_role;

-- ---------------------------------------------------------------------------
-- 5. Secondary workspace trial guard (blocks farming fresh voice trials via create_workspace)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION edupi.trg_limit_secondary_workspace_trial()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, edupi
AS $$
BEGIN
  IF NEW.owner_account_id IS NOT NULL AND EXISTS (
    SELECT 1
      FROM edupi.workspaces w
     WHERE w.owner_account_id = NEW.owner_account_id
       AND w.id <> NEW.id
  ) THEN
    INSERT INTO edupi.workspace_beta_quotas (
      workspace_id,
      billing_tier,
      require_byok,
      voice_trial_limit,
      voice_daily_limit,
      note
    ) VALUES (
      NEW.id,
      'beta_byok',
      true,
      0,
      0,
      'secondary_workspace_zero_trial'
    )
    ON CONFLICT (workspace_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION edupi.trg_limit_secondary_workspace_trial() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_trigger
    WHERE tgrelid = 'edupi.workspaces'::regclass
      AND tgname = 'edupi_workspaces_limit_secondary_trial'
      AND NOT tgisinternal
  ) THEN
    CREATE TRIGGER edupi_workspaces_limit_secondary_trial
      AFTER INSERT ON edupi.workspaces
      FOR EACH ROW
      EXECUTE FUNCTION edupi.trg_limit_secondary_workspace_trial();
  END IF;
END
$$;

NOTIFY pgrst, 'reload schema';
