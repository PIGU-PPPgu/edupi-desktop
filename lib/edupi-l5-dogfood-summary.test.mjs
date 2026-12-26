import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const { readL5SelfObservationSummary } = await jiti.import("./edupi-l5-dogfood-summary.ts");

function createTempObsDb(rows) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-l5-dogfood-sum-"));
  const dbPath = path.join(dir, "edupi-l5-engine.db");
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE edupi_l5_decision_observations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id TEXT NOT NULL,
      teacher_id TEXT NOT NULL,
      category TEXT NOT NULL,
      decision TEXT NOT NULL,
      feedback_note TEXT,
      created_at TEXT NOT NULL
    );
  `);
  const insert = db.prepare(
    "INSERT INTO edupi_l5_decision_observations (run_id, teacher_id, category, decision, feedback_note, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  );
  for (const row of rows) {
    insert.run(
      row.runId,
      "teacher_default",
      row.category || "parent_meeting_pack",
      row.decision,
      row.note || "敏感备注不应泄露",
      row.createdAt
    );
  }
  db.close();
  return dir;
}

test("readL5SelfObservationSummary returns null when db or table is missing and rejects symlinks", () => {
  const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-l5-dogfood-empty-"));
  try {
    assert.equal(readL5SelfObservationSummary({ stateDir: emptyDir }), null);
    const realFile = path.join(emptyDir, "real.db");
    fs.writeFileSync(realFile, "");
    fs.symlinkSync(realFile, path.join(emptyDir, "edupi-l5-engine.db"));
    assert.equal(readL5SelfObservationSummary({ stateDir: emptyDir }), null);
  } finally {
    fs.rmSync(emptyDir, { recursive: true, force: true });
  }
});

test("readL5SelfObservationSummary computes insufficient_data, meets_dogfood_l4_bar, and below_threshold with zero PII", () => {
  const nowMs = Date.parse("2026-12-10T12:00:00.000Z");

  // 1. insufficient_data (<20 decisions)
  const dir1 = createTempObsDb([
    { runId: "r1", decision: "approve", createdAt: "2026-12-09T08:00:00.000Z" },
    { runId: "r2", decision: "modify", createdAt: "2026-12-10T08:00:00.000Z" },
    { runId: "old", decision: "dismiss", createdAt: "2026-11-20T08:00:00.000Z" }, // outside 7d window
  ]);
  try {
    const s1 = readL5SelfObservationSummary({ stateDir: dir1, nowMs });
    assert.equal(s1.status, "insufficient_data");
    assert.equal(s1.totalDecisions, 2);
    assert.equal(s1.activeDecisionDays, 2);
    assert.equal(s1.effectiveDeflectionRate, 1);
    assert.equal(s1.falseAlarmRate, 0);
    assert.equal(s1.external_send, false);
    assert.equal(s1.fact_write, false);
    assert.equal(JSON.stringify(s1).includes("敏感备注"), false);
  } finally {
    fs.rmSync(dir1, { recursive: true, force: true });
  }

  // 2. meets_dogfood_l4_bar (7 distinct days, 21 decisions: 17 approve + 2 modify + 2 dismiss -> 90.48% deflection, 9.52% FAR)
  const rows2 = [];
  for (let day = 0; day < 7; day++) {
    const date = new Date(nowMs - day * 86_400_000).toISOString().slice(0, 10);
    rows2.push({ runId: `d${day}-1`, decision: "approve", createdAt: `${date}T09:00:00.000Z` });
    rows2.push({ runId: `d${day}-2`, decision: "approve", createdAt: `${date}T10:00:00.000Z` });
    rows2.push({
      runId: `d${day}-3`,
      decision: day < 2 ? "dismiss" : day < 4 ? "modify" : "approve",
      createdAt: `${date}T11:00:00.000Z`,
    });
  }
  const dir2 = createTempObsDb(rows2);
  try {
    const s2 = readL5SelfObservationSummary({ stateDir: dir2, nowMs });
    assert.equal(s2.status, "meets_dogfood_l4_bar");
    assert.equal(s2.activeDecisionDays, 7);
    assert.equal(s2.totalDecisions, 21);
    assert.equal(s2.approveCount, 17);
    assert.equal(s2.modifyCount, 2);
    assert.equal(s2.dismissCount, 2);
    assert.ok(s2.effectiveDeflectionRate > 0.9);
    assert.ok(s2.falseAlarmRate < 0.1);
  } finally {
    fs.rmSync(dir2, { recursive: true, force: true });
  }

  // 3. below_threshold (7 days, 21 decisions, 4 dismiss -> 19.05% FAR > 10%)
  const rows3 = rows2.map((r, i) => (i < 4 ? { ...r, decision: "dismiss" } : r));
  const dir3 = createTempObsDb(rows3);
  try {
    const s3 = readL5SelfObservationSummary({ stateDir: dir3, nowMs });
    assert.equal(s3.status, "below_threshold");
    assert.ok(s3.falseAlarmRate > 0.1);
  } finally {
    fs.rmSync(dir3, { recursive: true, force: true });
  }
});

test("Phase 17B: readL5SelfObservationSummary computes category-weighted minutes saved and folds unknown labels to other (zero PII)", () => {
  const nowMs = Date.parse("2026-12-26T12:00:00.000Z");
  const dir = createTempObsDb([
    { runId: "r1", category: "parent_meeting_pack", decision: "approve", createdAt: "2026-12-25T08:00:00.000Z" }, // 25m
    { runId: "r2", category: "exam_prep_review", decision: "modify", createdAt: "2026-12-25T09:00:00.000Z" }, // 12m
    { runId: "r3", category: "lesson_prep", decision: "approve", createdAt: "2026-12-26T08:00:00.000Z" }, // 18m
    { runId: "r4", category: "parent_dm_reply", decision: "dismiss", createdAt: "2026-12-26T08:30:00.000Z" }, // 0m
    { runId: "r5", category: "张三私密自定义类别", decision: "approve", createdAt: "2026-12-26T09:00:00.000Z" }, // folded to other: 10m
  ]);
  try {
    const s = readL5SelfObservationSummary({ stateDir: dir, nowMs });
    assert.equal(s.estimatedMinutesSaved, 65);
    assert.equal(typeof s.timeEstimateBasis, "string");
    assert.ok(Array.isArray(s.byCategory) && s.byCategory.length === 5);
    assert.equal(s.byCategory[0].category, "parent_meeting_pack");
    assert.equal(s.byCategory[0].estimatedMinutesSaved, 25);
    assert.ok(s.byCategory.some((c) => c.category === "other" && c.estimatedMinutesSaved === 10));
    assert.equal(JSON.stringify(s).includes("张三私密"), false, "non-allowlisted category strings must never leak");
    assert.equal(s.external_send, false);
    assert.equal(s.fact_write, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
