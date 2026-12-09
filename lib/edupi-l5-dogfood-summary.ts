import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { L5SelfObservationSummary } from "./edupi-l5-engine-client";

const DEFAULT_WINDOW_DAYS = 7;
const TARGET_DECISION_DAYS = 7;
const TARGET_DECISIONS = 20;
const MIN_EFFECTIVE_DEFLECTION_RATE = 0.8;
const MAX_FALSE_ALARM_RATE = 0.1;

function roundRatio(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(denominator) || denominator <= 0) return null;
  return Number((numerator / denominator).toFixed(4));
}

export function computeL5SelfObservationStatus(params: {
  activeDecisionDays: number;
  totalDecisions: number;
  effectiveDeflectionRate: number | null;
  falseAlarmRate: number | null;
}): L5SelfObservationSummary["status"] {
  if (
    params.activeDecisionDays < TARGET_DECISION_DAYS ||
    params.totalDecisions < TARGET_DECISIONS ||
    params.effectiveDeflectionRate === null ||
    params.falseAlarmRate === null
  ) {
    return "insufficient_data";
  }
  if (
    params.effectiveDeflectionRate >= MIN_EFFECTIVE_DEFLECTION_RATE &&
    params.falseAlarmRate <= MAX_FALSE_ALARM_RATE
  ) {
    return "meets_dogfood_l4_bar";
  }
  return "below_threshold";
}

/**
 * Strictly read-only, zero-PII aggregation of the local L5 decision observation table
 * (`edupi_l5_decision_observations`). Never writes to SQLite and never reads raw text,
 * student names, or feedback prose.
 */
export function readL5SelfObservationSummary(params: {
  stateDir: string;
  windowDays?: number;
  nowMs?: number;
}): L5SelfObservationSummary | null {
  const stateDir = typeof params.stateDir === "string" ? params.stateDir.trim() : "";
  if (!stateDir || !path.isAbsolute(stateDir)) return null;

  const dbPath = path.join(stateDir, "edupi-l5-engine.db");
  try {
    const stat = fs.lstatSync(dbPath);
    if (stat.isSymbolicLink() || !stat.isFile()) return null;
  } catch {
    return null;
  }

  const windowDays =
    typeof params.windowDays === "number" && Number.isFinite(params.windowDays) && params.windowDays >= 1
      ? Math.min(90, Math.round(params.windowDays))
      : DEFAULT_WINDOW_DAYS;
  const nowMs =
    typeof params.nowMs === "number" && Number.isFinite(params.nowMs) ? params.nowMs : Date.now();
  const cutoffIso = new Date(nowMs - windowDays * 86_400_000).toISOString();

  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const tableRow = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'edupi_l5_decision_observations' LIMIT 1"
      )
      .get() as { name?: string } | undefined;
    if (!tableRow?.name) {
      return null;
    }

    const counts = db
      .prepare(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN decision = 'approve' THEN 1 ELSE 0 END) AS approve_count,
           SUM(CASE WHEN decision = 'modify' THEN 1 ELSE 0 END) AS modify_count,
           SUM(CASE WHEN decision = 'dismiss' THEN 1 ELSE 0 END) AS dismiss_count,
           COUNT(DISTINCT substr(created_at, 1, 10)) AS active_days
         FROM edupi_l5_decision_observations
         WHERE created_at >= ?`
      )
      .get(cutoffIso) as
      | {
          total?: number;
          approve_count?: number | null;
          modify_count?: number | null;
          dismiss_count?: number | null;
          active_days?: number | null;
        }
      | undefined;

    const totalDecisions = Number(counts?.total ?? 0);
    const approveCount = Number(counts?.approve_count ?? 0);
    const modifyCount = Number(counts?.modify_count ?? 0);
    const dismissCount = Number(counts?.dismiss_count ?? 0);
    const activeDecisionDays = Number(counts?.active_days ?? 0);
    const effectiveDeflectionRate = roundRatio(approveCount + modifyCount, totalDecisions);
    const falseAlarmRate = roundRatio(dismissCount, totalDecisions);
    const status = computeL5SelfObservationStatus({
      activeDecisionDays,
      totalDecisions,
      effectiveDeflectionRate,
      falseAlarmRate,
    });

    return {
      windowDays,
      targetDecisionDays: TARGET_DECISION_DAYS,
      targetDecisions: TARGET_DECISIONS,
      activeDecisionDays,
      totalDecisions,
      approveCount,
      modifyCount,
      dismissCount,
      effectiveDeflectionRate,
      falseAlarmRate,
      status,
      external_send: false,
      fact_write: false,
    };
  } catch {
    return null;
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close errors on read-only handles
    }
  }
}
