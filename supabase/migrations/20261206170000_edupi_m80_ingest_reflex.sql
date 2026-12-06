-- M80: Allow 'ingest_reflex' trigger_kind on edupi.l4_action_chains (purely additive)
-- Powers instant event-driven homeroom suggestions persisted to existing action chains UI.

DO $$
DECLARE
  v_con text;
BEGIN
  FOR v_con IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'edupi.l4_action_chains'::regclass
       AND contype = 'c'
       AND pg_get_constraintdef(oid) ILIKE '%trigger_kind%'
  LOOP
    EXECUTE format('ALTER TABLE edupi.l4_action_chains DROP CONSTRAINT %I', v_con);
  END LOOP;

  ALTER TABLE edupi.l4_action_chains
    ADD CONSTRAINT l4_action_chains_trigger_kind_check
    CHECK (trigger_kind IN (
      'zhixue_homework_scan',
      'dingtalk_deadline',
      'desktop_file',
      'weak_signal_streak',
      'pre_class_prep',
      'ingest_reflex'
    ));
END
$$;

NOTIFY pgrst, 'reload schema';
