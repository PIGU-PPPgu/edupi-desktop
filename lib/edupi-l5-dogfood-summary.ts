import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  L5SelfObservationCategoryBreakdown,
  L5SelfObservationSummary,
} from "./edupi-l5-engine-client";

const DEFAULT_WINDOW_DAYS = 7;
const TARGET_DECISION_DAYS = 7;
const TARGET_DECISIONS = 20;
const MIN_EFFECTIVE_DEFLECTION_RATE = 0.8;
const MAX_FALSE_ALARM_RATE = 0.1;

/**
 * Conservative teacher time-saved weights (minutes) per canonical L5 deliverable category.
 * Strictly zero-PII: only allowlisted canonical categories are emitted; unknown labels fold into "other".
 */
const L5_MINUTES_SAVED_BY_CATEGORY: Record<string, { approve: number; modify: number }> = {
  parent_meeting_pack: { approve: 25, modify: 15 },
  exam_prep_review: { approve: 20, modify: 12 },
  lesson_prep: { approve: 18, modify: 10 },
  weekly_class_brief: { approve: 15, modify: 8 },
  admin_followup_table: { approve: 12, modify: 6 },
  parent_dm_reply: { approve: 8, modify: 4 },
};
const DEFAULT_MINUTES_SAVED = { approve: 10, modify: 5 };
const L5_TIME_ESTIMATE_BASIS =
  "按事务类型保守折算：直接采纳 8–25 分钟/件、微调采纳 4–15 分钟/件、忽略 0 分钟";

export function normalizeObservationCategory(rawCategory: unknown): string {
  const key = typeof rawCategory === "string" ? rawCategory.trim() : "";
  return Object.hasOwn(L5_MINUTES_SAVED_BY_CATEGORY, key) ? key : "other";
}

export function estimateL5MinutesSavedForCounts(
  rawCategory: unknown,
  approveCount: number,
  modifyCount: number
): number {
  const canonical = normalizeObservationCategory(rawCategory);
  const weights = Object.hasOwn(L5_MINUTES_SAVED_BY_CATEGORY, canonical)
    ? L5_MINUTES_SAVED_BY_CATEGORY[canonical]
    : DEFAULT_MINUTES_SAVED;
  const safeApprove = Number.isFinite(approveCount) && approveCount > 0 ? Math.floor(approveCount) : 0;
  const safeModify = Number.isFinite(modifyCount) && modifyCount > 0 ? Math.floor(modifyCount) : 0;
  return safeApprove * weights.approve + safeModify * weights.modify;
}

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

    const categoryRows = db
      .prepare(
        `SELECT
           category,
           COUNT(*) AS total,
           SUM(CASE WHEN decision = 'approve' THEN 1 ELSE 0 END) AS approve_count,
           SUM(CASE WHEN decision = 'modify' THEN 1 ELSE 0 END) AS modify_count,
           SUM(CASE WHEN decision = 'dismiss' THEN 1 ELSE 0 END) AS dismiss_count
         FROM edupi_l5_decision_observations
         WHERE created_at >= ?
         GROUP BY category`
      )
      .all(cutoffIso) as Array<{
      category?: string;
      total?: number;
      approve_count?: number | null;
      modify_count?: number | null;
      dismiss_count?: number | null;
    }>;

    const mergedByCategory = new Map<string, L5SelfObservationCategoryBreakdown>();
    for (const row of categoryRows) {
      const canonical = normalizeObservationCategory(row.category);
      const approve = Number(row.approve_count ?? 0);
      const modify = Number(row.modify_count ?? 0);
      const dismiss = Number(row.dismiss_count ?? 0);
      const total = Number(row.total ?? 0);
      const saved = estimateL5MinutesSavedForCounts(canonical, approve, modify);
      const prev = mergedByCategory.get(canonical);
      if (prev) {
        prev.total += total;
        prev.approveCount += approve;
        prev.modifyCount += modify;
        prev.dismissCount += dismiss;
        prev.estimatedMinutesSaved += saved;
      } else {
        mergedByCategory.set(canonical, {
          category: canonical,
          total,
          approveCount: approve,
          modifyCount: modify,
          dismissCount: dismiss,
          estimatedMinutesSaved: saved,
        });
      }
    }
    const byCategory = Array.from(mergedByCategory.values()).sort(
      (a, b) =>
        b.estimatedMinutesSaved - a.estimatedMinutesSaved ||
        b.total - a.total ||
        a.category.localeCompare(b.category)
    );
    const estimatedMinutesSaved = byCategory.reduce(
      (sum, row) => sum + row.estimatedMinutesSaved,
      0
    );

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
      estimatedMinutesSaved,
      byCategory,
      timeEstimateBasis: L5_TIME_ESTIMATE_BASIS,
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
