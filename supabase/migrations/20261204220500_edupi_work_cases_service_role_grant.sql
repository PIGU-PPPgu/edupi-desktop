-- M73.1 hotfix: grant service_role table privileges on edupi.work_cases and edupi.work_case_transitions
-- Fixes repeated HTTP 403 errors from edge runtime L4 proactive scans (`adminDb.from("work_cases")`).
-- Additive migration only; does not alter any existing deployed migration bytes or canonical task writer tables.

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE edupi.work_cases TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE edupi.work_case_transitions TO service_role;

NOTIFY pgrst, 'reload schema';
