import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, {
  alias: {
    "@/": `${path.resolve(process.cwd())}/`,
  },
});

const coreV2 = await jiti.import("./edupi-core-v2.ts");
const coreV2Runtime = await jiti.import("./edupi-core-v2-runtime.ts");
const routeMod = await jiti.import("../app/api/edupi/core-v2/route.ts");
const processClientMod = await jiti.import("./edupi-core-process-client.ts");
const supervisorMod = await jiti.import("./edupi-runtime-supervisor.ts");
const snapshotMod = await jiti.import("./edupi-core-snapshot.ts");
const educationServerMod = await jiti.import("./edupi-education-server.ts");
const taskArtifactsMod = await jiti.import("./edupi-task-artifacts.ts");

function addDaysIso(days) {
  const nowBeijing = new Date(Date.now() + 8 * 3600_000);
  const utc = new Date(Date.UTC(nowBeijing.getUTCFullYear(), nowBeijing.getUTCMonth(), nowBeijing.getUTCDate() + days));
  return utc.toISOString().slice(0, 10);
}

test("Core v2 Desktop snapshot pins merged f2a52926 and reports microkernel status strictly from actual session integration", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-desktop-core-v2-"));
  try {
    const prefsPath = path.join(tmpDir, "prefs.json");
    const ledgerPath = path.join(tmpDir, "ledger.json");

    // 1. Real/valid Core v2 root with manifest + package.json + extensions/edupi_kernel.ts
    const validCoreRoot = path.join(tmpDir, "valid-core-v2");
    fs.mkdirSync(path.join(validCoreRoot, "contracts"), { recursive: true });
    fs.mkdirSync(path.join(validCoreRoot, "extensions"), { recursive: true });
    fs.writeFileSync(path.join(validCoreRoot, "extensions", "edupi_kernel.ts"), "export default function register() {}\n");
    fs.writeFileSync(
      path.join(validCoreRoot, "contracts", "edupi-desktop-component-manifest.json"),
      JSON.stringify({ modules: [{ path: "extensions/edupi_kernel.ts" }], assets: [] }),
    );
    fs.writeFileSync(
      path.join(validCoreRoot, "package.json"),
      JSON.stringify({ pi: { extensions: ["./extensions/edupi_kernel.ts"] } }),
    );
    const snap = coreV2.buildDesktopCoreV2Snapshot({
      prefsFilePath: prefsPath,
      ledgerFilePath: ledgerPath,
      codeRoot: validCoreRoot,
      skipPythonProbe: true,
    });
    assert.equal(snap.ok, true);
    assert.equal(snap.core_commit, "f2a5292663ddb5d6c5733175b4bb755062ecffac");
    assert.equal(snap.microkernel.active, true);
    assert.equal(snap.microkernel.registered_in_sessions, true);
    assert.equal(snap.microkernel.extension_file_exists, true);
    assert.equal(snap.microkernel.extension, "./extensions/edupi_kernel.ts");
    assert.equal(snap.microkernel.configured_extensions, 1);
    assert.equal(snap.microkernel.context_hooks, 1);
    assert.equal(snap.microkernel.tools.length, 8);
    assert.equal(coreV2.CORE_V2_MICROKERNEL_TOOLS.length, 8);
    assert.equal(snap.external_send, false);
    assert.equal(snap.fact_write, false);

    // 2. Core root missing edupi_kernel.ts or excluding it from manifest must NOT advertise active microkernel
    const excludedCoreRoot = path.join(tmpDir, "excluded-core");
    fs.mkdirSync(path.join(excludedCoreRoot, "contracts"), { recursive: true });
    fs.writeFileSync(
      path.join(excludedCoreRoot, "contracts", "edupi-desktop-component-manifest.json"),
      JSON.stringify({ modules: [], assets: [] }),
    );
    const inactiveSnap = coreV2.buildDesktopCoreV2Snapshot({
      prefsFilePath: prefsPath,
      ledgerFilePath: ledgerPath,
      codeRoot: excludedCoreRoot,
      skipPythonProbe: true,
    });
    assert.equal(inactiveSnap.microkernel.active, false);
    assert.equal(inactiveSnap.microkernel.registered_in_sessions, false);
    assert.equal(inactiveSnap.microkernel.extension_file_exists, false);
    assert.equal(inactiveSnap.microkernel.extension, null);
    assert.equal(inactiveSnap.microkernel.configured_extensions, 0);
    assert.equal(inactiveSnap.microkernel.context_hooks, 0);
    assert.equal(inactiveSnap.microkernel.tools.length, 0);
    assert.equal(inactiveSnap.microkernel.skill_protocol_mode, "unavailable");
    assert.equal(inactiveSnap.microkernel.gvr_dual_speed, false);

    const missingCoreRoot = path.join(tmpDir, "nonexistent-core");
    const missingSnap = coreV2.buildDesktopCoreV2Snapshot({
      prefsFilePath: prefsPath,
      ledgerFilePath: ledgerPath,
      codeRoot: missingCoreRoot,
      skipPythonProbe: true,
    });
    assert.equal(missingSnap.microkernel.active, false);
    assert.equal(missingSnap.microkernel.extension_file_exists, false);
    assert.equal(missingSnap.microkernel.configured_extensions, 0);
    assert.equal(missingSnap.microkernel.tools.length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("extractDesktopAnticipatoryEventsFromWorkspace reads authoritative workspace.calendar, excludes held tasks, propagates held/unconfirmed calendar status to linked tasks, and deduplicates linked calendar entries", () => {
  const extracted = coreV2.extractDesktopAnticipatoryEventsFromWorkspace({
    calendar: [
      { id: "cal-1", date: "2026-12-05", date_status: "explicit", name: "初二上学期家长会", preparation_status: "read_only", notes: "重点汇报期中进步" },
      { id: "cal-linked-active", date: "2026-12-04", date_status: "explicit", name: "初二期中质量分析会", preparation_status: "read_only" },
      { id: "cal-linked-held", date: "2026-12-03", date_status: "explicit", name: "市级数学公开课", preparation_status: "read_only" },
      { id: "cal-held", date: "2026-12-04", date_status: "explicit", name: "待确认家长会", preparation_status: "hold" },
      { id: "cal-pending-review", date: "2026-12-04", date_status: "explicit", name: "待审核教研公开课", state: "pending_review" },
      { id: "cal-inferred", date: "2026-12-04", date_status: "explicit", name: "推断期中复盘课", confidence: "inferred" },
      { date: "2026-12-04", date_status: "explicit", name: "无ID暂缓公开课", preparation_status: "hold" },
      { id: "cal-missing", date: null, date_status: "missing", name: "日期未定公开课" },
    ],
    tasks: [
      { id: "task-linked-active", title: "初二期中质量分析包", source_event_id: "cal-linked-active", source_event_name: "初二期中质量分析会", source_event_date: "2026-12-04", due_date: "2026-12-03", status: "planned", board_stage: "todo" },
      { id: "task-held", title: "市级数学公开课教案", source_event_id: "cal-linked-held", source_event_name: "市级数学公开课", source_event_date: "2026-12-03", due_date: "2026-12-02", status: "hold", board_stage: "todo" },
      { id: "task-from-held-cal", title: "待确认家长会材料", source_event_id: "cal-held", source_event_name: "待确认家长会", source_event_date: "2026-12-04", due_date: "2026-12-03", status: "planned", board_stage: "todo" },
      { id: "task-from-pending-cal", title: "待审核教研公开课教案", source_event_id: "cal-pending-review", source_event_name: "待审核教研公开课", source_event_date: "2026-12-04", due_date: "2026-12-03", status: "planned", board_stage: "todo" },
      { id: "task-from-inferred-cal", title: "推断期中复盘课教案", source_event_id: "cal-inferred", source_event_name: "推断期中复盘课", source_event_date: "2026-12-04", due_date: "2026-12-03", status: "planned", board_stage: "todo" },
      { id: "task-from-idless-held-cal", title: "无ID暂缓公开课教案", source_event_name: "无ID暂缓公开课", source_event_date: "2026-12-04", due_date: "2026-12-03", status: "planned", board_stage: "todo" },
      { id: "task-from-missing-date-cal", title: "日期未定公开课教案", source_event_id: "cal-missing", source_event_name: "日期未定公开课", due_date: "2026-12-03", status: "planned", board_stage: "todo" },
      { id: "task-done", title: "已完成公开课教案", due_date: "2026-12-02", status: "accepted", board_stage: "done" },
    ],
  });
  assert.equal(extracted.summary.calendar_count, 8);
  assert.equal(extracted.summary.task_count, 8);
  assert.equal(extracted.events.length, 2);
  assert.deepEqual(extracted.events.map((e) => [e.id, e.source]), [
    ["cal-1", "calendar"],
    ["task-linked-active", "task"],
  ]);
  assert.equal(extracted.events[0].notes, "重点汇报期中进步");
  assert.equal(extracted.events[0].source_event_id, "cal-1");
  assert.equal(extracted.events[1].source_event_id, "cal-linked-active");

  // Legacy calendar entry without id must keep a stable content-derived identity across array index shifts
  // and leave source_event_id unset so calendarPreparedArtifacts resolves it by name + due_date.
  const legacyAtIndex1 = coreV2.extractDesktopAnticipatoryEventsFromWorkspace({
    calendar: [
      { id: "cal-prefix", date: "2026-12-01", date_status: "explicit", name: "校会", preparation_status: "read_only" },
      { date: "2026-12-05", date_status: "explicit", name: "无ID家长会", preparation_status: "read_only" },
    ],
    tasks: [],
  });
  const legacyAtIndex0 = coreV2.extractDesktopAnticipatoryEventsFromWorkspace({
    calendar: [{ date: "2026-12-05", date_status: "explicit", name: "无ID家长会", preparation_status: "read_only" }],
    tasks: [],
  });
  assert.equal(legacyAtIndex0.events.length, 1);
  assert.equal(legacyAtIndex0.events[0].source_event_id, undefined);
  assert.equal(
    legacyAtIndex1.events.find((e) => e.title === "无ID家长会").id,
    legacyAtIndex0.events[0].id,
    "ID-less calendar entry identity must remain stable when preceding entries are inserted or removed",
  );
  const legacyPlan1 = coreV2.planDesktopAnticipatoryDeliveries({
    nowIso: "2026-12-01",
    events: legacyAtIndex1.events,
  });
  assert.equal(legacyPlan1.scheduled.length, 1);
  assert.equal(legacyPlan1.scheduled[0].source_event_id, undefined);
  const legacyPlanAfterDelete = coreV2.planDesktopAnticipatoryDeliveries({
    nowIso: "2026-12-01",
    events: legacyAtIndex0.events,
    alreadyDeliveredEventKeys: [legacyPlan1.scheduled[0].event_key],
  });
  assert.equal(legacyPlanAfterDelete.scheduled.length, 0, "stable identity must preserve delivery deduplication after index shift");
});

test("rejected native Core preparation does not bypass to agent-computer and refunds reserved quota", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-core-v2-no-bypass-"));
  try {
    const prefsPath = path.join(tmpDir, "prefs.json");
    const ledgerPath = path.join(tmpDir, "ledger.json");
    coreV2.saveDesktopAnticipatoryPrefs({ enabled: true, daily_max_runs: 1 }, prefsPath);
    let agentCalls = 0;
    const result = await coreV2.runDesktopAnticipatoryExecution({
      events: [
        { id: "task-native", task_id: "task-native", title: "12月月考质量分析", due_date: "2026-12-02", source: "task", executable_by_core_prep: true },
      ],
      nowIso: "2026-12-01",
      prefsFilePath: prefsPath,
      ledgerFilePath: ledgerPath,
      startCoreTaskPrep: async () => ({ state: "error", error: "请先在自动运行中选择班级和学科" }),
      enqueueAgentComputerJob: async () => {
        agentCalls += 1;
        return { job_id: "agent_job_00000000000000000000000000000000", status: "queued" };
      },
    });
    assert.equal(agentCalls, 0, "rejected native Core preparation must not fall back to agent-computer");
    assert.equal(result.dispatched.length, 0);
    assert.equal(result.completed.length, 0);
    assert.equal(result.ledger.pending_dispatches.length, 0);
    assert.equal(result.ledger.daily_usage["2026-12-01"].runs, 0, "failed dispatch must refund reserved quota");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Desktop anticipatory prefs persist atomically and read back accurately", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-desktop-core-v2-prefs-"));
  try {
    const prefsPath = path.join(tmpDir, "desktop-core-v2-prefs.json");
    const initial = coreV2.readDesktopAnticipatoryPrefs(prefsPath);
    assert.equal(initial.enabled, true);
    assert.equal(initial.daily_max_runs, 3);
    assert.equal(initial.scenario_switches.open_lesson_prep, true);

    const saved = coreV2.saveDesktopAnticipatoryPrefs(
      { daily_max_runs: 5, scenario_switches: { open_lesson_prep: false } },
      prefsPath,
    );
    assert.equal(saved.daily_max_runs, 5);
    assert.equal(saved.scenario_switches.open_lesson_prep, false);
    assert.equal(saved.scenario_switches.term_student_reports, true);

    const reloaded = coreV2.readDesktopAnticipatoryPrefs(prefsPath);
    assert.deepEqual(reloaded, saved);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Desktop T-1..T-7 anticipatory planner enforces switches, lead windows, in-flight & completed deduplication, and daily budget", () => {
  const plan = coreV2.planDesktopAnticipatoryDeliveries({
    nowIso: "2026-12-01",
    alreadyDeliveredEventKeys: ["exam_analysis_pack:2026-12-02:e4"],
    pendingEventKeys: ["parent_meeting_pack:2026-12-05:e2"],
    prefs: {
      enabled: true,
      daily_max_runs: 1,
      daily_max_tokens: 8000,
      scenario_switches: {
        term_student_reports: true,
        parent_meeting_pack: true,
        open_lesson_prep: false,
        exam_analysis_pack: true,
        next_day_lesson_pack: true,
      },
    },
    events: [
      { id: "e1", title: "八(2)班期末学生发展报告与评语截止", due_date: "2026-12-08" },
      { id: "e2", title: "初二上学期家长会", due_date: "2026-12-05" },
      { id: "e3", title: "市级数学公开课", due_date: "2026-12-03" },
      { id: "e4", title: "12月月考质量分析", due_date: "2026-12-02" },
      { id: "e5", title: "下学期家长会", due_date: "2027-02-20" },
    ],
  });
  assert.equal(plan.ok, true);
  assert.equal(plan.external_send, false);
  assert.equal(plan.scheduled.length, 1);
  assert.equal(plan.scheduled[0].event_id, "e1");
  assert.ok(plan.skipped.some((s) => s.reason === "already_ready_for_review"));
  assert.ok(plan.skipped.some((s) => s.reason === "preparation_in_progress"));
  assert.ok(plan.skipped.some((s) => s.reason === "scenario_disabled"));
  assert.ok(plan.skipped.some((s) => s.reason === "outside_lead_window"));
});

test("concurrent anticipatory executions serialize reservation & budget so daily_max_runs=1 dispatches exactly once", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-core-v2-concurrency-"));
  try {
    const prefsPath = path.join(tmpDir, "prefs.json");
    const ledgerPath = path.join(tmpDir, "ledger.json");
    coreV2.saveDesktopAnticipatoryPrefs({ enabled: true, daily_max_runs: 1 }, prefsPath);

    let dispatchCount = 0;
    const events = [
      { id: "task-conc", task_id: "task-conc", title: "12月月考质量分析", due_date: "2026-12-02", source: "task", executable_by_core_prep: true },
    ];
    const startCoreTaskPrep = async () => {
      dispatchCount += 1;
      await new Promise((resolve) => setTimeout(resolve, 80));
      return { state: "running" };
    };

    const [first, second] = await Promise.all([
      coreV2.runDesktopAnticipatoryExecution({ events, nowIso: "2026-12-01", prefsFilePath: prefsPath, ledgerFilePath: ledgerPath, startCoreTaskPrep }),
      coreV2.runDesktopAnticipatoryExecution({ events, nowIso: "2026-12-01", prefsFilePath: prefsPath, ledgerFilePath: ledgerPath, startCoreTaskPrep }),
    ]);

    assert.equal(dispatchCount, 1, "concurrent runs must dispatch at most once");
    assert.equal(first.dispatched.length + second.dispatched.length, 1);
    assert.equal(first.completed.length + second.completed.length, 0, "running dispatch must not be recorded as a finished delivery");
    const ledger = coreV2.readDesktopAnticipatoryLedger(ledgerPath);
    assert.equal(ledger.daily_usage["2026-12-01"].runs, 1);
    assert.equal(ledger.pending_dispatches.length, 1);
    assert.equal(ledger.deliveries.length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("queued/running Core preparation separates pending from deliveries, releases on failure, and promotes only on verified artifact", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-core-v2-reconcile-"));
  try {
    const prefsPath = path.join(tmpDir, "prefs.json");
    const ledgerPath = path.join(tmpDir, "ledger.json");
    coreV2.saveDesktopAnticipatoryPrefs({ enabled: true, daily_max_runs: 1 }, prefsPath);

    const events = [
      { id: "task-g1", task_id: "task-g1", title: "12月月考质量分析", due_date: "2026-12-02", source: "task", executable_by_core_prep: true },
    ];

    // 1. Dispatch returns running -> sits in pending_dispatches, NOT deliveries.
    const run1 = await coreV2.runDesktopAnticipatoryExecution({
      events,
      nowIso: "2026-12-01",
      prefsFilePath: prefsPath,
      ledgerFilePath: ledgerPath,
      startCoreTaskPrep: async () => ({ state: "running" }),
    });
    assert.equal(run1.dispatched.length, 1);
    assert.equal(run1.completed.length, 0);
    assert.equal(run1.ledger.deliveries.length, 0);

    // 2. If Core preparation fails later, reconciliation clears pending_dispatches & refunds daily quota so retry works.
    const failedRec = await coreV2.reconcileDesktopAnticipatoryLedger({
      contract: { workCases: [{ taskId: "task-g1", currentState: "failed", artifactIds: [] }] },
      artifacts: [],
      ledgerFilePath: ledgerPath,
    });
    assert.equal(failedRec.released.length, 1);
    assert.equal(failedRec.ledger.pending_dispatches.length, 0);
    assert.equal(failedRec.ledger.deliveries.length, 0);
    assert.equal(failedRec.ledger.daily_usage["2026-12-01"].runs, 0);

    // 2b. A g1_prepare_task kernel preflight failure with a still-planned workCase also releases pending & refunds quota.
    await coreV2.runDesktopAnticipatoryExecution({
      events,
      nowIso: "2026-12-01",
      prefsFilePath: prefsPath,
      ledgerFilePath: ledgerPath,
      startCoreTaskPrep: async () => ({ state: "running" }),
    });
    const preflightRec = await coreV2.reconcileDesktopAnticipatoryLedger({
      contract: {
        workCases: [{ taskId: "task-g1", currentState: "planned", artifactIds: [] }],
        tasks: [{ id: "task-g1", revision: 2 }],
      },
      kernelRuns: [{ trigger_id: "g1_prepare_task", fire_key: "task:task-g1:r2", status: "needs_review", error_code: "excerpt_unconfirmed" }],
      artifacts: [],
      ledgerFilePath: ledgerPath,
    });
    assert.equal(preflightRec.released.length, 1, "kernel preflight failure must release still-planned pending dispatch");
    assert.equal(preflightRec.ledger.pending_dispatches.length, 0);
    assert.equal(preflightRec.ledger.daily_usage["2026-12-01"].runs, 0);

    // 3. Re-dispatch after failure succeeds into pending_dispatches, then reconciles ONLY once a real non-empty artifact exists.
    await coreV2.runDesktopAnticipatoryExecution({
      events,
      nowIso: "2026-12-01",
      prefsFilePath: prefsPath,
      ledgerFilePath: ledgerPath,
      startCoreTaskPrep: async () => ({ state: "running" }),
    });
    const noArtifactRec = await coreV2.reconcileDesktopAnticipatoryLedger({
      contract: { workCases: [{ taskId: "task-g1", currentState: "draft_ready", artifactIds: ["art-missing"] }] },
      artifacts: [],
      ledgerFilePath: ledgerPath,
    });
    assert.equal(noArtifactRec.promoted.length, 0, "cannot promote without a real available non-empty artifact");

    const verifiedRec = await coreV2.reconcileDesktopAnticipatoryLedger({
      contract: { workCases: [{ taskId: "task-g1", currentState: "draft_ready", artifactIds: ["art-real-1"] }] },
      artifacts: [{ artifact_id: "art-real-1", relative_path: ".edupi/output/preparations/exam.docx", available: true, size_bytes: 28416, task_id: "task-g1" }],
      ledgerFilePath: ledgerPath,
    });
    assert.equal(verifiedRec.promoted.length, 1);
    assert.equal(verifiedRec.ledger.pending_dispatches.length, 0);
    assert.equal(verifiedRec.ledger.deliveries.length, 1);
    assert.equal(verifiedRec.ledger.deliveries[0].artifact_id, "art-real-1");
    assert.equal(verifiedRec.ledger.deliveries[0].size_bytes, 28416);
    assert.equal(verifiedRec.ledger.deliveries[0].verified_readback, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("reconcileDesktopAnticipatoryLedger binds task-originated agent-computer artifacts to task_id before promoting", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-core-v2-task-bind-"));
  try {
    const prefsPath = path.join(tmpDir, "prefs.json");
    const ledgerPath = path.join(tmpDir, "ledger.json");
    coreV2.saveDesktopAnticipatoryPrefs({ enabled: true, daily_max_runs: 2 }, prefsPath);

    const events = [
      {
        id: "task-non-g1",
        task_id: "task-non-g1",
        source_event_id: "cal-exam-1",
        title: "初二月考质量分析",
        due_date: "2026-12-02",
        source: "task",
        executable_by_core_prep: false,
      },
    ];
    let capturedSourceRefs = [];
    const run = await coreV2.runDesktopAnticipatoryExecution({
      events,
      nowIso: "2026-12-01",
      prefsFilePath: prefsPath,
      ledgerFilePath: ledgerPath,
      enqueueAgentComputerJob: async (input) => {
        capturedSourceRefs = input.sourceRefs;
        return { job_id: "agent_job_11111111111111111111111111111111", status: "queued" };
      },
    });
    assert.equal(run.dispatched.length, 1);
    assert.equal(run.dispatched[0].task_id, "task-non-g1");
    assert.equal(run.dispatched[0].source_event_id, "cal-exam-1");
    assert.ok(capturedSourceRefs.includes("task-non-g1"));
    assert.ok(capturedSourceRefs.includes("cal-exam-1"));

    const completedJob = [{
      job_id: "agent_job_11111111111111111111111111111111",
      status: "completed",
      artifacts: [{ artifact_id: "art-unbound", kind: "docx", relative_path: ".edupi/output/agent-computer/j1/report.docx" }],
    }];
    const unboundArtifacts = [{
      artifact_id: "art-unbound",
      relative_path: ".edupi/output/agent-computer/j1/report.docx",
      available: true,
      size_bytes: 19200,
      task_id: null,
    }];

    // When artifact listing is unavailable (null), completed dispatches MUST be preserved rather than dropped/refunded.
    const unavailableRec = await coreV2.reconcileDesktopAnticipatoryLedger({
      agentJobs: completedJob,
      artifacts: null,
      ledgerFilePath: ledgerPath,
    });
    assert.equal(unavailableRec.promoted.length, 0);
    assert.equal(unavailableRec.released.length, 0, "unavailable artifact listing must not drop completed dispatches");
    assert.equal(unavailableRec.ledger.pending_dispatches.length, 1);
    assert.equal(unavailableRec.ledger.daily_usage["2026-12-01"].runs, 1);

    // Without binding (or if binding fails), task-originated artifact stays pending rather than promoting unbound.
    const blockedRec = await coreV2.reconcileDesktopAnticipatoryLedger({
      agentJobs: completedJob,
      artifacts: unboundArtifacts,
      bindArtifactToTask: async () => null,
      ledgerFilePath: ledgerPath,
    });
    assert.equal(blockedRec.promoted.length, 0);
    assert.equal(blockedRec.ledger.pending_dispatches.length, 1);

    // When an earlier successful artifact snapshot ([]) precedes registration of the completed job's
    // referenced artifact and no post-completion refresh confirms absence, retain pending dispatch.
    const staleEmptyRec = await coreV2.reconcileDesktopAnticipatoryLedger({
      agentJobs: completedJob,
      artifacts: [],
      ledgerFilePath: ledgerPath,
    });
    assert.equal(staleEmptyRec.promoted.length, 0);
    assert.equal(staleEmptyRec.released.length, 0, "stale empty listing predating registration must not drop completed dispatch");
    assert.equal(staleEmptyRec.ledger.pending_dispatches.length, 1);
    assert.equal(staleEmptyRec.ledger.daily_usage["2026-12-01"].runs, 1);

    // When refreshArtifacts fetches after completion and finds the newly registered artifact,
    // reconciliation immediately binds and promotes it on the same pass.
    let refreshCalls = 0;
    const bindCalls = [];
    const boundRec = await coreV2.reconcileDesktopAnticipatoryLedger({
      agentJobs: completedJob,
      artifacts: [],
      refreshArtifacts: async () => {
        refreshCalls += 1;
        return unboundArtifacts;
      },
      bindArtifactToTask: async (input) => {
        bindCalls.push(input);
        return { ...unboundArtifacts[0], task_id: input.taskId };
      },
      ledgerFilePath: ledgerPath,
    });
    assert.equal(refreshCalls, 1);
    assert.equal(bindCalls.length, 1);
    assert.equal(bindCalls[0].taskId, "task-non-g1");
    assert.equal(boundRec.promoted.length, 1);
    assert.equal(boundRec.promoted[0].task_id, "task-non-g1");
    assert.equal(boundRec.promoted[0].source_event_id, "cal-exam-1");
    assert.equal(boundRec.ledger.pending_dispatches.length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("startDesktopAnticipatoryScheduler runs recurring open-app scans and auto-stops when authorization ends", async () => {
  coreV2Runtime.stopDesktopAnticipatoryScheduler();
  try {
    let authorized = true;
    let ticks = 0;
    coreV2Runtime.startDesktopAnticipatoryScheduler({
      intervalMs: 25,
      isAuthorized: () => authorized,
      runScan: async () => {
        ticks += 1;
        if (ticks >= 2) authorized = false;
      },
    });
    // Duplicate start with same interval is idempotent.
    coreV2Runtime.startDesktopAnticipatoryScheduler({
      intervalMs: 25,
      isAuthorized: () => authorized,
      runScan: async () => { ticks += 100; },
    });
    assert.equal(coreV2Runtime.isDesktopAnticipatorySchedulerRunning(), true);
    await new Promise((resolve) => setTimeout(resolve, 140));
    assert.equal(ticks, 2, "scheduler should run recurring ticks until authorization becomes false");
    assert.equal(coreV2Runtime.isDesktopAnticipatorySchedulerRunning(), false, "scheduler must auto-stop when unauthorized");
  } finally {
    coreV2Runtime.stopDesktopAnticipatoryScheduler();
  }
});

test("pausing master or scenario switch mid-batch stops remaining reserved dispatches and refunds quota", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-core-v2-mid-pause-"));
  try {
    const prefsPath = path.join(tmpDir, "prefs.json");
    const ledgerPath = path.join(tmpDir, "ledger.json");
    coreV2.saveDesktopAnticipatoryPrefs({ enabled: true, daily_max_runs: 3 }, prefsPath);

    const dispatchedTitles = [];
    const events = [
      { id: "cal-1", title: "初二上学期家长会", due_date: "2026-12-03", source: "calendar" },
      { id: "cal-2", title: "市级数学公开课", due_date: "2026-12-04", source: "calendar" },
    ];
    const result = await coreV2.runDesktopAnticipatoryExecution({
      events,
      nowIso: "2026-12-01",
      prefsFilePath: prefsPath,
      ledgerFilePath: ledgerPath,
      enqueueAgentComputerJob: async (input) => {
        dispatchedTitles.push(input.title);
        // Teacher pauses automatic preparation while the first item is dispatching.
        coreV2.saveDesktopAnticipatoryPrefs({ enabled: false }, prefsPath);
        return { job_id: "agent_job_22222222222222222222222222222222", status: "queued" };
      },
    });
    assert.equal(dispatchedTitles.length, 1, "second reserved item must not dispatch after pause");
    assert.equal(result.dispatched.length, 1);
    const ledger = coreV2.readDesktopAnticipatoryLedger(ledgerPath);
    assert.equal(ledger.pending_dispatches.length, 1);
    assert.equal(ledger.daily_usage["2026-12-01"].runs, 1, "unstarted item quota must be refunded");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("live batch reservations survive concurrent aged reconciliation while orphaned/dead-process reservations are reaped", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-core-v2-live-batch-"));
  try {
    const prefsPath = path.join(tmpDir, "prefs.json");
    const ledgerPath = path.join(tmpDir, "ledger.json");
    coreV2.saveDesktopAnticipatoryPrefs({ enabled: true, daily_max_runs: 3 }, prefsPath);

    let seq = 0;
    let concurrentRec = null;
    const events = [
      { id: "cal-slow-1", title: "初二上学期家长会", due_date: "2026-12-03", source: "calendar", source_event_id: "cal-slow-1" },
      { id: "cal-slow-2", title: "市级数学公开课", due_date: "2026-12-04", source: "calendar", source_event_id: "cal-slow-2" },
    ];
    const result = await coreV2.runDesktopAnticipatoryExecution({
      events,
      nowIso: "2026-12-01",
      prefsFilePath: prefsPath,
      ledgerFilePath: ledgerPath,
      enqueueAgentComputerJob: async () => {
        seq += 1;
        if (seq === 1) {
          // Simulate >5 minutes elapsed before concurrent reconciliation while batch is still live.
          const raw = JSON.parse(fs.readFileSync(ledgerPath, "utf8"));
          raw.pending_dispatches = raw.pending_dispatches.map((entry) => ({
            ...entry,
            dispatched_at: new Date(Date.now() - 5 * 60_000).toISOString(),
          }));
          fs.writeFileSync(ledgerPath, JSON.stringify(raw, null, 2), "utf8");
          concurrentRec = await coreV2.reconcileDesktopAnticipatoryLedger({ ledgerFilePath: ledgerPath });
        }
        return { job_id: `agent_job_${String(seq).repeat(32)}`, status: "queued" };
      },
    });
    assert.equal(concurrentRec.released.length, 0, "concurrent reconcile must not reap reservations owned by a live batch");
    assert.equal(result.dispatched.length, 2);
    const ledger = coreV2.readDesktopAnticipatoryLedger(ledgerPath);
    assert.equal(ledger.pending_dispatches.length, 2, "both enqueued jobs must remain tracked");
    assert.equal(ledger.daily_usage["2026-12-01"].runs, 2, "quota usage for both enqueued jobs must be preserved");
    assert.ok(ledger.pending_dispatches.every((d) => d.status === "queued" && d.job_id));

    // Separately verify a same-process orphan (batch finished/crashed) IS reaped and refunded.
    const rawAfter = JSON.parse(fs.readFileSync(ledgerPath, "utf8"));
    rawAfter.pending_dispatches.push({
      event_key: "exam_analysis_pack:2026-12-02:cal-orphan",
      scenario_id: "exam_analysis_pack",
      scenario_title: "考试质量分析",
      title: "孤儿任务",
      due_date: "2026-12-02",
      day_key: "2026-12-01",
      estimated_tokens: 1800,
      execution_mode: "agent_computer_job",
      status: "dispatching",
      task_id: null,
      source_event_id: "cal-orphan",
      job_id: null,
      batch_id: "batch-no-longer-live",
      owner_pid: process.pid,
      dispatched_at: new Date().toISOString(),
      requires_teacher_review: true,
      external_send: false,
    });
    rawAfter.daily_usage["2026-12-01"].runs += 1;
    fs.writeFileSync(ledgerPath, JSON.stringify(rawAfter, null, 2), "utf8");

    const orphanRec = await coreV2.reconcileDesktopAnticipatoryLedger({ ledgerFilePath: ledgerPath });
    assert.equal(orphanRec.released.length, 1);
    assert.equal(orphanRec.released[0].event_key, "exam_analysis_pack:2026-12-02:cal-orphan");
    assert.equal(orphanRec.ledger.pending_dispatches.length, 2);
    assert.equal(orphanRec.ledger.daily_usage["2026-12-01"].runs, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("automatic anticipatory extraction and execution restrict candidates and materials to the activated teaching scope", async () => {
  const authorizedScope = { classId: "class-7-1", subject: "math", grantId: "grant-7-1-math" };
  const extracted = coreV2.extractDesktopAnticipatoryEventsFromWorkspace(
    {
      calendar: [
        { id: "cal-unscoped", date: "2026-12-03", date_status: "explicit", name: "全校公开课", preparation_status: "read_only" },
        { id: "cal-in-scope", date: "2026-12-03", date_status: "explicit", name: "七(1)班数学公开课", preparation_status: "read_only", class_id: "class-7-1", subject: "math" },
        { id: "cal-other-class", date: "2026-12-03", date_status: "explicit", name: "七(2)班数学公开课", preparation_status: "read_only", class_id: "class-7-2", subject: "math" },
        { id: "cal-other-subject", date: "2026-12-03", date_status: "explicit", name: "七(1)班英语公开课", preparation_status: "read_only", class_id: "class-7-1", subject: "english" },
      ],
      tasks: [
        { id: "task-in-scope-material", title: "七(1)班月考数学分析", due_date: "2026-12-02", status: "planned", board_stage: "todo", material_id: "mat-7-1-math" },
        { id: "task-other-class", title: "七(2)班月考数学分析", due_date: "2026-12-02", status: "planned", board_stage: "todo", class_id: "class-7-2", subject: "math" },
        { id: "task-other-subject", title: "七(1)班月考英语分析", due_date: "2026-12-02", status: "planned", board_stage: "todo", material_id: "mat-7-1-eng" },
        { id: "task-unscoped", title: "未标注作用域公开课", due_date: "2026-12-02", status: "planned", board_stage: "todo" },
      ],
      teacher_materials: [
        { material_id: "mat-7-1-math", title: "七(1)班数学单元卷", kind: "assessment", class_id: "class-7-1", subject: "math", relative_path: ".edupi/inbox/m1.docx", metadata_revision: 1, metadata_history_count: 0, metadata_updated_at: "2026-12-01T00:00:00.000Z", external_send: false },
        { material_id: "mat-7-1-eng", title: "七(1)班英语听写", kind: "worksheet", class_id: "class-7-1", subject: "english", relative_path: ".edupi/inbox/m2.docx", metadata_revision: 1, metadata_history_count: 0, metadata_updated_at: "2026-12-01T00:00:00.000Z", external_send: false },
      ],
    },
    { authorizedScope },
  );
  assert.deepEqual(
    extracted.events.map((e) => e.id).sort(),
    ["cal-in-scope", "task-in-scope-material"],
    "only events matching the activated classId and subject may pass automatic extraction",
  );
  assert.deepEqual(extracted.summary.material_ids, ["mat-7-1-math"]);
  assert.deepEqual(extracted.summary.material_titles, ["七(1)班数学单元卷"]);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-core-v2-scope-exec-"));
  try {
    const prefsPath = path.join(tmpDir, "prefs.json");
    const ledgerPath = path.join(tmpDir, "ledger.json");
    coreV2.saveDesktopAnticipatoryPrefs({ enabled: true, daily_max_runs: 5 }, prefsPath);
    const enqueuedTitles = [];
    const run = await coreV2.runDesktopAnticipatoryExecution({
      events: [
        { id: "e-in", title: "七(1)班数学月考分析", due_date: "2026-12-02", source: "task", class_id: "class-7-1", subject: "math" },
        { id: "e-other-class", title: "七(2)班数学月考分析", due_date: "2026-12-02", source: "task", class_id: "class-7-2", subject: "math" },
        { id: "e-other-subj", title: "七(1)班英语月考分析", due_date: "2026-12-02", source: "task", class_id: "class-7-1", subject: "english" },
        { id: "e-unscoped", title: "全校公开课", due_date: "2026-12-02", source: "calendar" },
      ],
      nowIso: "2026-12-01",
      prefsFilePath: prefsPath,
      ledgerFilePath: ledgerPath,
      authorizedScope,
      enqueueAgentComputerJob: async (input) => {
        enqueuedTitles.push(input.title);
        return { job_id: "agent_job_44444444444444444444444444444444", status: "queued" };
      },
    });
    assert.equal(run.dispatched.length, 1);
    assert.equal(enqueuedTitles.length, 1);
    assert.match(enqueuedTitles[0], /七\(1\)班数学月考分析/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("anticipatory prefs and ledger isolate storage and records per EDUPI_DATA_ROOT", async () => {
  const tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "edupi-core-v2-data-root-iso-")));
  const wsA = path.join(tmpRoot, "workspace-a");
  const wsB = path.join(tmpRoot, "workspace-b");
  fs.mkdirSync(wsA, { recursive: true, mode: 0o700 });
  fs.mkdirSync(wsB, { recursive: true, mode: 0o700 });

  const prevEnv = {
    EDUPI_DATA_ROOT: process.env.EDUPI_DATA_ROOT,
    EDUPI_DATA_ALLOWED_ROOT: process.env.EDUPI_DATA_ALLOWED_ROOT,
    EDUPI_CORE_V2_PREFS_PATH: process.env.EDUPI_CORE_V2_PREFS_PATH,
    EDUPI_CORE_V2_LEDGER_PATH: process.env.EDUPI_CORE_V2_LEDGER_PATH,
  };

  try {
    delete process.env.EDUPI_CORE_V2_PREFS_PATH;
    delete process.env.EDUPI_CORE_V2_LEDGER_PATH;
    process.env.EDUPI_DATA_ALLOWED_ROOT = tmpRoot;
    process.env.EDUPI_DATA_ROOT = wsA;

    const ledgerPathA = coreV2.resolveDesktopCoreV2LedgerPath();
    const prefsPathA = coreV2.resolveDesktopCoreV2PrefsPath();
    assert.equal(ledgerPathA, path.join(wsA, ".edupi", "desktop", "core-v2-deliveries.json"));
    assert.equal(prefsPathA, path.join(wsA, ".edupi", "desktop", "core-v2-prefs.json"));

    coreV2.saveDesktopAnticipatoryPrefs({ enabled: true, daily_max_runs: 1 });
    const sharedEvent = [{ id: "cal-shared", title: "12月月考质量分析", due_date: "2026-12-02", source: "calendar" }];
    await coreV2.runDesktopAnticipatoryExecution({
      events: sharedEvent,
      nowIso: "2026-12-01",
      enqueueAgentComputerJob: async () => ({ job_id: "agent_job_33333333333333333333333333333333", status: "queued" }),
    });
    await coreV2.reconcileDesktopAnticipatoryLedger({
      agentJobs: [{
        job_id: "agent_job_33333333333333333333333333333333",
        status: "completed",
        artifacts: [{ artifact_id: "art-ws-a", kind: "docx", relative_path: ".edupi/output/a/report.docx" }],
      }],
      artifacts: [{ artifact_id: "art-ws-a", relative_path: ".edupi/output/a/report.docx", available: true, size_bytes: 12000 }],
    });

    const snapA = coreV2.buildDesktopCoreV2Snapshot({ events: sharedEvent, nowIso: "2026-12-01", skipPythonProbe: true });
    assert.equal(snapA.anticipatory.deliveries.length, 1);
    assert.equal(snapA.anticipatory.budget_state.runs_used, 1);
    assert.equal(snapA.anticipatory.scheduled.length, 0);

    // Switch EDUPI_DATA_ROOT to workspace B (simulating set_edupi_data_root + restart with no ledger override).
    process.env.EDUPI_DATA_ROOT = wsB;
    const ledgerPathB = coreV2.resolveDesktopCoreV2LedgerPath();
    assert.equal(ledgerPathB, path.join(wsB, ".edupi", "desktop", "core-v2-deliveries.json"));
    const snapB = coreV2.buildDesktopCoreV2Snapshot({ events: sharedEvent, nowIso: "2026-12-01", skipPythonProbe: true });
    assert.equal(snapB.anticipatory.deliveries.length, 0, "workspace B must not display workspace A deliveries");
    assert.equal(snapB.anticipatory.budget_state.runs_used, 0, "workspace B must not inherit workspace A daily quota");
    assert.equal(snapB.anticipatory.prefs.daily_max_runs, 3, "workspace B must start with independent prefs");
    assert.equal(snapB.anticipatory.scheduled.length, 1, "workspace B must not suppress matching event keys from workspace A");

    // Even if an explicit shared ledger path is read under workspace B, data_root_hash rejects workspace A records.
    const crossRead = coreV2.readDesktopAnticipatoryLedger(ledgerPathA, wsB);
    assert.equal(crossRead.deliveries.length, 0);
    assert.deepEqual(crossRead.daily_usage, {});
  } finally {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("POST /api/edupi/core-v2 rejects cloud scope headers and active cloud workspace before mutating prefs or L5", async () => {
  const tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "edupi-core-v2-cloud-guard-")));
  const prefsPath = path.join(tmpDir, "prefs.json");
  const ledgerPath = path.join(tmpDir, "ledger.json");
  const prevEnv = {
    EDUPI_CORE_V2_PREFS_PATH: process.env.EDUPI_CORE_V2_PREFS_PATH,
    EDUPI_CORE_V2_LEDGER_PATH: process.env.EDUPI_CORE_V2_LEDGER_PATH,
    EDUPI_DATA_MODE: process.env.EDUPI_DATA_MODE,
    PI_DESKTOP_STATE_DIR: process.env.PI_DESKTOP_STATE_DIR,
  };
  try {
    process.env.EDUPI_CORE_V2_PREFS_PATH = prefsPath;
    process.env.EDUPI_CORE_V2_LEDGER_PATH = ledgerPath;
    process.env.PI_DESKTOP_STATE_DIR = tmpDir;
    delete process.env.EDUPI_DATA_MODE;
    coreV2.saveDesktopAnticipatoryPrefs({ enabled: true, daily_max_runs: 3 }, prefsPath);

    const cloudHeader = JSON.stringify(["cloud", "https://cloud.example", "acct-1", "ws-1", 1]);
    const headerPrefRes = await routeMod.POST(
      new Request("http://127.0.0.1:30141/api/edupi/core-v2", {
        method: "POST",
        headers: {
          host: "127.0.0.1:30141",
          "content-type": "application/json",
          "x-edupi-cloud-scope": cloudHeader,
        },
        body: JSON.stringify({ action: "update_anticipatory_prefs", prefs: { enabled: false, daily_max_runs: 1 } }),
      }),
    );
    assert.equal(headerPrefRes.status, 409);
    assert.equal(coreV2.readDesktopAnticipatoryPrefs(prefsPath).enabled, true, "cloud scope header must not mutate local prefs");
    assert.equal(coreV2.readDesktopAnticipatoryPrefs(prefsPath).daily_max_runs, 3);

    const headerGetRes = await routeMod.GET(
      new Request("http://127.0.0.1:30141/api/edupi/core-v2", {
        headers: { host: "127.0.0.1:30141", "x-edupi-cloud-scope": cloudHeader },
      }),
    );
    assert.equal(headerGetRes.status, 409);

    // Active cloud mode (even without x-edupi-cloud-scope header) rejects prefs mutation, prebuild, and GET.
    process.env.EDUPI_DATA_MODE = "cloud";
    const cloudModePrefRes = await routeMod.POST(
      new Request("http://127.0.0.1:30141/api/edupi/core-v2", {
        method: "POST",
        headers: { host: "127.0.0.1:30141", "content-type": "application/json" },
        body: JSON.stringify({ action: "update_anticipatory_prefs", prefs: { enabled: false } }),
      }),
    );
    assert.equal(cloudModePrefRes.status, 409);
    assert.equal(coreV2.readDesktopAnticipatoryPrefs(prefsPath).enabled, true, "active cloud mode must not mutate local prefs");

    const cloudModeRunRes = await routeMod.POST(
      new Request("http://127.0.0.1:30141/api/edupi/core-v2", {
        method: "POST",
        headers: { host: "127.0.0.1:30141", "content-type": "application/json" },
        body: JSON.stringify({ action: "run_prebuild" }),
      }),
    );
    assert.equal(cloudModeRunRes.status, 409);

    const cloudModeGetRes = await routeMod.GET(
      new Request("http://127.0.0.1:30141/api/edupi/core-v2", {
        headers: { host: "127.0.0.1:30141" },
      }),
    );
    assert.equal(cloudModeGetRes.status, 409);
  } finally {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Desktop /api/edupi/core-v2 reads real Core education snapshot, syncs L5 prefs, queues real agent-computer generation and reconciles verified artifact", async (t) => {
  const blockedGet = await routeMod.GET(
    new Request("http://127.0.0.1:30141/api/edupi/core-v2", {
      headers: { host: "127.0.0.1:30141", origin: "https://evil.example" },
    }),
  );
  assert.equal(blockedGet.status, 403);

  const badAction = await routeMod.POST(
    new Request("http://127.0.0.1:30141/api/edupi/core-v2", {
      method: "POST",
      headers: { host: "127.0.0.1:30141", "content-type": "application/json" },
      body: JSON.stringify({ action: "unknown_op" }),
    }),
  );
  assert.equal(badAction.status, 400);

  const cloudScopeRejected = await routeMod.POST(
    new Request("http://127.0.0.1:30141/api/edupi/core-v2", {
      method: "POST",
      headers: {
        host: "127.0.0.1:30141",
        "content-type": "application/json",
        "x-edupi-cloud-scope": JSON.stringify(["cloud", "https://cloud.example", "acct-1", "ws-1", 1]),
      },
      body: JSON.stringify({ action: "run_prebuild" }),
    }),
  );
  assert.equal(cloudScopeRejected.status, 409);

  const coreRoot = process.env.EDUPI_CORE_ROOT?.trim();
  if (!coreRoot || !fs.existsSync(coreRoot)) {
    t.diagnostic("EDUPI_CORE_ROOT not set; skipping real Core education snapshot & agent-computer reconciliation leg");
    return;
  }

  const tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "edupi-core-v2-e2e-")));
  const dataRoot = path.join(tmpRoot, "workspace");
  const desktopStateDir = path.join(tmpRoot, ".desktop-state");
  const prefsPath = path.join(tmpRoot, "prefs.json");
  const ledgerPath = path.join(tmpRoot, "ledger.json");
  const prevEnv = {
    EDUPI_DATA_ROOT: process.env.EDUPI_DATA_ROOT,
    EDUPI_DATA_ALLOWED_ROOT: process.env.EDUPI_DATA_ALLOWED_ROOT,
    EDUPI_CORE_ALLOWED_ROOT: process.env.EDUPI_CORE_ALLOWED_ROOT,
    PI_DESKTOP_STATE_DIR: process.env.PI_DESKTOP_STATE_DIR,
    EDUPI_CORE_V2_PREFS_PATH: process.env.EDUPI_CORE_V2_PREFS_PATH,
    EDUPI_CORE_V2_LEDGER_PATH: process.env.EDUPI_CORE_V2_LEDGER_PATH,
    EDUPI_CORE_V2_DISABLE_JOB_PUMP: process.env.EDUPI_CORE_V2_DISABLE_JOB_PUMP,
  };

  try {
    for (const dir of [
      dataRoot,
      path.join(dataRoot, ".edupi"),
      path.join(dataRoot, ".edupi", "memory"),
      path.join(dataRoot, ".edupi", "output"),
      desktopStateDir,
    ]) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      fs.chmodSync(dir, 0o700);
    }
    const meetingDate = addDaysIso(3);
    const openLessonDate = addDaysIso(2);
    const examDate = addDaysIso(1);

    fs.writeFileSync(
      path.join(dataRoot, ".edupi", "memory", "calendar.json"),
      JSON.stringify({
        events: [
          {
            id: "cal-parent-meeting",
            date: meetingDate,
            date_status: "explicit",
            name: "初二(2)班期中家长会",
            type: "meeting",
            source: "school_calendar",
            confidence: "confirmed",
            notes: "需同步近期数学进步趋势（绝不自动外发）",
          },
          {
            id: "cal-open-lesson",
            date: openLessonDate,
            date_status: "explicit",
            name: "市级数学公开课",
            type: "teaching",
            source: "school_calendar",
            confidence: "confirmed",
          },
        ],
      }, null, 2),
      "utf8",
    );

    fs.writeFileSync(
      path.join(dataRoot, ".edupi", "output", "rhythm_plan.json"),
      JSON.stringify({
        tasks: [
          {
            id: "task-held-exam",
            title: "初二月考质量分析（已暂缓）",
            trigger: "exam",
            source_event_id: "exam-dec-held",
            source_event_name: "初二月考质量分析",
            source_event_date: examDate,
            due_date: examDate,
            status: "hold",
            content_status: "not_generated",
            deliverables: ["质量分析报告"],
            scope: "teacher_internal",
            requires_teacher_review: true,
            external_send: false,
            evidence: {},
          },
        ],
      }, null, 2),
      "utf8",
    );

    process.env.EDUPI_DATA_ROOT = dataRoot;
    process.env.EDUPI_DATA_ALLOWED_ROOT = tmpRoot;
    process.env.EDUPI_CORE_ALLOWED_ROOT = path.dirname(coreRoot);
    process.env.PI_DESKTOP_STATE_DIR = desktopStateDir;
    process.env.EDUPI_CORE_V2_PREFS_PATH = prefsPath;
    process.env.EDUPI_CORE_V2_LEDGER_PATH = ledgerPath;
    process.env.EDUPI_CORE_V2_DISABLE_JOB_PUMP = "1";

    // 1. GET reads real calendar + tasks from Core's authoritative education snapshot.
    const getRes = await routeMod.GET(
      new Request("http://127.0.0.1:30141/api/edupi/core-v2", {
        headers: { host: "127.0.0.1:30141" },
      }),
    );
    assert.equal(getRes.status, 200);
    const initialBody = await getRes.json();
    assert.equal(initialBody.ok, true);
    assert.equal(initialBody.workspace_scan.connected, true);
    assert.equal(initialBody.workspace_scan.calendar_count, 2);
    assert.equal(initialBody.anticipatory.scheduled.length, 2);
    assert.ok(!initialBody.anticipatory.scheduled.some((item) => item.title.includes("已暂缓")), "held task must be excluded from anticipatory schedule");
    assert.ok(initialBody.anticipatory.scheduled.some((item) => item.title.includes("家长会")));
    assert.ok(initialBody.anticipatory.scheduled.some((item) => item.title.includes("公开课")));

    // 2. Pausing open_lesson_prep + setting daily_max_runs=1 updates local prefs AND syncs Core L5.
    const prefRes = await routeMod.POST(
      new Request("http://127.0.0.1:30141/api/edupi/core-v2", {
        method: "POST",
        headers: { host: "127.0.0.1:30141", "content-type": "application/json" },
        body: JSON.stringify({
          action: "update_anticipatory_prefs",
          prefs: { daily_max_runs: 1, scenario_switches: { open_lesson_prep: false } },
        }),
      }),
    );
    assert.equal(prefRes.status, 200);
    const prefBody = await prefRes.json();
    assert.equal(prefBody.anticipatory.prefs.daily_max_runs, 1);
    assert.equal(prefBody.anticipatory.prefs.scenario_switches.open_lesson_prep, false);
    assert.equal(prefBody.anticipatory.scheduled.length, 1);
    assert.ok(prefBody.anticipatory.skipped.some((s) => s.scenario_id === "open_lesson_prep" && s.reason === "scenario_disabled"));
    assert.equal(prefBody.core_sync.synced, true);
    assert.ok(prefBody.core_sync.held_topics.includes("core_v2_anticipatory:open_lesson_prep"));

    // 3. Running prebuild enqueues a real Core agent-computer content generation job (NOT a placeholder delivery).
    const runRes = await routeMod.POST(
      new Request("http://127.0.0.1:30141/api/edupi/core-v2", {
        method: "POST",
        headers: { host: "127.0.0.1:30141", "content-type": "application/json" },
        body: JSON.stringify({ action: "run_prebuild" }),
      }),
    );
    assert.equal(runRes.status, 200);
    const runBody = await runRes.json();
    assert.equal(runBody.ok, true);
    assert.equal(runBody.execution.dispatched.length, 1);
    assert.equal(runBody.execution.completed.length, 0, "queued job must not be reported as finished delivery");
    assert.equal(runBody.anticipatory.deliveries.length, 0);
    assert.equal(runBody.anticipatory.pending_dispatches.length, 1);
    const pending = runBody.execution.dispatched[0];
    assert.equal(pending.execution_mode, "agent_computer_job");
    assert.equal(pending.source_event_id, "cal-parent-meeting", "calendar-originated dispatch must retain source_event_id");
    assert.match(pending.job_id, /^agent_job_[a-f0-9]{32}$/);
    assert.equal(runBody.anticipatory.budget_state.runs_used, 1);

    // 4. Verify the job actually exists in Core's agent-computer projection with grounded instructions.
    const roots = snapshotMod.resolveEduPiBridgeRoots();
    const jobsRes = await processClientMod.runCoreProcess({
      ...roots,
      timeoutMs: 5000,
      request: {
        protocol: "edupi-desktop-bridge",
        protocol_version: 1,
        producer: "edupi-desktop",
        request_id: crypto.randomUUID(),
        operation: "agent-computer",
      },
    });
    assert.equal(jobsRes.ok, true);
    const realJob = (jobsRes.projection?.jobs || []).find((j) => j.job_id === pending.job_id);
    assert.ok(realJob, "enqueued job must exist in Core agent-computer projection");
    assert.equal(realJob.status, "queued");
    const persistedJobs = JSON.parse(fs.readFileSync(path.join(dataRoot, ".edupi", "output", "agent_computer_jobs.json"), "utf8"));
    const persistedJob = (persistedJobs.jobs || []).find((j) => j.job_id === pending.job_id);
    assert.ok(Array.isArray(persistedJob?.source_refs) && persistedJob.source_refs.includes("cal-parent-meeting"), "persisted agent-computer job must carry calendar source_event_id in source_refs");
    assert.match(realJob.instructions, /external_send=false/);

    // 5. Simulate pausing automatic preparation BEFORE background completion, then verify BOTH
    // ensureDesktopAnticipatoryPrebuild() (while paused) AND ordinary education/calendar projection
    // still reconcile the already-dispatched job without starting any new generation.
    coreV2.saveDesktopAnticipatoryPrefs({ enabled: false }, prefsPath);

    const outDir = path.join(dataRoot, ".edupi", "output", "agent-computer", pending.job_id);
    fs.mkdirSync(outDir, { recursive: true });
    const realOutputFile = path.join(outDir, "exam-analysis.md");
    fs.writeFileSync(realOutputFile, "# 初二月考质量分析\n\n基于真实工作区材料生成的讲评方案与巩固练习。\n", "utf8");

    const regRes = await processClientMod.runCoreProcess({
      ...roots,
      timeoutMs: 5000,
      request: {
        protocol: "edupi-desktop-bridge",
        protocol_version: 1,
        producer: "edupi-desktop",
        request_id: crypto.randomUUID(),
        operation: "generated-artifacts",
        action: "register",
        file_path: realOutputFile,
        session_id: `background-${pending.job_id}`,
      },
    });
    assert.equal(regRes.ok, true);
    const registeredArtifact = regRes.artifact;
    assert.ok(registeredArtifact?.artifact_id);

    await processClientMod.runCoreProcess({
      ...roots,
      timeoutMs: 5000,
      request: {
        protocol: "edupi-desktop-bridge",
        protocol_version: 1,
        producer: "edupi-desktop",
        request_id: crypto.randomUUID(),
        operation: "agent-computer",
        action: "claim",
        owner_pid: process.pid,
      },
    });
    await processClientMod.runCoreProcess({
      ...roots,
      timeoutMs: 5000,
      request: {
        protocol: "edupi-desktop-bridge",
        protocol_version: 1,
        producer: "edupi-desktop",
        request_id: crypto.randomUUID(),
        operation: "agent-computer",
        action: "complete",
        job_id: pending.job_id,
        artifacts: [{
          artifact_id: registeredArtifact.artifact_id,
          kind: "md",
          relative_path: registeredArtifact.relative_path,
        }],
      },
    });

    // While paused (enabled=false) and without visiting /api/edupi/core-v2, ensureDesktopAnticipatoryPrebuild
    // must still reconcile the completed job into deliveries and dispatch zero new jobs.
    const pausedTick = await coreV2Runtime.ensureDesktopAnticipatoryPrebuild();
    assert.equal(pausedTick.dispatchedCount, 0, "paused anticipatory prebuild must not dispatch new jobs");
    assert.equal(pausedTick.completedCount, 1, "paused anticipatory prebuild must still reconcile completed dispatches");

    // Re-enable prefs for the remaining daily-cap test assertions below.
    coreV2.saveDesktopAnticipatoryPrefs({ enabled: true }, prefsPath);

    const afterCompleteRes = await routeMod.GET(
      new Request("http://127.0.0.1:30141/api/edupi/core-v2", {
        headers: { host: "127.0.0.1:30141" },
      }),
    );
    assert.equal(afterCompleteRes.status, 200);
    const reconciledBody = await afterCompleteRes.json();
    assert.equal(reconciledBody.anticipatory.pending_dispatches.length, 0);
    assert.equal(reconciledBody.anticipatory.deliveries.length, 1);
    assert.equal(reconciledBody.anticipatory.deliveries[0].artifact_id, registeredArtifact.artifact_id);
    assert.equal(reconciledBody.anticipatory.deliveries[0].source_event_id, "cal-parent-meeting");
    assert.equal(reconciledBody.anticipatory.deliveries[0].relative_path, registeredArtifact.relative_path);
    assert.ok(reconciledBody.anticipatory.deliveries[0].size_bytes > 0);
    assert.equal(reconciledBody.anticipatory.deliveries[0].verified_readback, true);

    // 5b. Projecting the education contract exposes the verified calendar-originated artifact on its source calendar item.
    const projectedContract = await educationServerMod.projectEducationContract(
      await snapshotMod.readEduPiEducationSnapshot({ roots }),
    );
    const calendarArtifacts = taskArtifactsMod.calendarPreparedArtifacts(
      { id: "cal-parent-meeting", date: meetingDate },
      projectedContract,
    );
    assert.equal(calendarArtifacts.length, 1, "originating calendar item must resolve its verified prepared artifact");
    assert.equal(calendarArtifacts[0].id, registeredArtifact.artifact_id);
    assert.equal(calendarArtifacts[0].available, true);
    assert.equal(calendarArtifacts[0].path, `${dataRoot.replaceAll("\\", "/")}/${registeredArtifact.relative_path}`);

    // 6. Daily cap circuit breaker prevents exceeding 1 run/day once another scenario is re-enabled.
    await routeMod.POST(
      new Request("http://127.0.0.1:30141/api/edupi/core-v2", {
        method: "POST",
        headers: { host: "127.0.0.1:30141", "content-type": "application/json" },
        body: JSON.stringify({ action: "update_anticipatory_prefs", prefs: { daily_max_runs: 1, scenario_switches: { open_lesson_prep: true } } }),
      }),
    );
    const secondRunRes = await routeMod.POST(
      new Request("http://127.0.0.1:30141/api/edupi/core-v2", {
        method: "POST",
        headers: { host: "127.0.0.1:30141", "content-type": "application/json" },
        body: JSON.stringify({ action: "run_prebuild" }),
      }),
    );
    assert.equal(secondRunRes.status, 200);
    const secondRunBody = await secondRunRes.json();
    assert.equal(secondRunBody.execution.dispatched.length, 0);
    assert.equal(secondRunBody.execution.skipped_reason, "daily_budget_exhausted");

    // 7. Turning master switch OFF blocks execution and reports anticipatory_disabled.
    await routeMod.POST(
      new Request("http://127.0.0.1:30141/api/edupi/core-v2", {
        method: "POST",
        headers: { host: "127.0.0.1:30141", "content-type": "application/json" },
        body: JSON.stringify({ action: "update_anticipatory_prefs", prefs: { enabled: false, daily_max_runs: 5 } }),
      }),
    );
    const pausedRunRes = await routeMod.POST(
      new Request("http://127.0.0.1:30141/api/edupi/core-v2", {
        method: "POST",
        headers: { host: "127.0.0.1:30141", "content-type": "application/json" },
        body: JSON.stringify({ action: "run_prebuild" }),
      }),
    );
    assert.equal(pausedRunRes.status, 200);
    const pausedRunBody = await pausedRunRes.json();
    assert.equal(pausedRunBody.execution.dispatched.length, 0);
    assert.equal(pausedRunBody.execution.skipped_reason, "anticipatory_disabled");
  } finally {
    try {
      const roots = snapshotMod.resolveEduPiBridgeRoots();
      const handle = await supervisorMod.ensureEduPiRuntime(roots);
      await handle.close();
    } catch { /* best-effort daemon cleanup */ }
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("installDesktopScienceSandbox enforces fixed 6-package whitelist, single-flight lock, error cleanup, and live probe refresh", async () => {
  assert.deepEqual(
    [...coreV2.DESKTOP_SCIENCE_SANDBOX_WHITELIST_PACKAGES],
    ["sympy", "scipy", "ortools", "python-docx", "openpyxl", "python-pptx"],
  );

  const tmpVenv = path.join(os.tmpdir(), `edupi-venv-test-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  const recordedCalls = [];
  let releasePip;
  const pipGate = new Promise((resolve) => { releasePip = resolve; });
  let probeRefreshed = false;

  const firstPromise = coreV2.installDesktopScienceSandbox({
    venvDir: tmpVenv,
    basePythonBin: "/usr/bin/python3",
    runExecFile: async (file, args) => {
      recordedCalls.push({ file, args: [...args] });
      if (args.includes("pip")) {
        await pipGate;
        return { stdout: "Successfully installed", stderr: "" };
      }
      if (args[0] === "-c") {
        return { stdout: "3.13\n", stderr: "" };
      }
      return { stdout: "", stderr: "" };
    },
    probeFn: (forceRefresh) => {
      probeRefreshed = Boolean(forceRefresh);
      return {
        checked_at: new Date().toISOString(),
        available: true,
        full_office_ready: true,
        python_bin_label: "~/.edupi/science-venv",
        missing_packages: [],
        packages: {
          sympy: "1.14.0",
          ortools: true,
          scipy: "1.15.3",
          docx: "1.2.0",
          openpyxl: "3.1.5",
          pptx: "1.0.2",
        },
      };
    },
  });

  // Allow version check & venv creation to reach the pip step
  await new Promise((r) => setTimeout(r, 20));
  const concurrent = await coreV2.installDesktopScienceSandbox({ venvDir: tmpVenv });
  assert.equal(concurrent.ok, false);
  assert.equal(concurrent.in_progress, true);
  assert.equal(concurrent.external_send, false);

  releasePip();
  const firstResult = await firstPromise;
  assert.equal(firstResult.ok, true);
  assert.equal(firstResult.external_send, false);
  assert.equal(probeRefreshed, true);
  assert.equal(firstResult.sandbox.full_office_ready, true);
  assert.equal(firstResult.sandbox.packages.pptx, "1.0.2");

  const pipCall = recordedCalls.find((c) => c.args.includes("pip"));
  assert.ok(pipCall, "must invoke pip inside venv python");
  assert.equal(pipCall.file, path.join(path.resolve(tmpVenv), "bin", "python3"));
  assert.deepEqual(
    pipCall.args.slice(-6),
    ["sympy", "scipy", "ortools", "python-docx", "openpyxl", "python-pptx"],
  );

  // Failure path must release single-flight lock cleanly
  const failResult = await coreV2.installDesktopScienceSandbox({
    venvDir: tmpVenv,
    basePythonBin: "/usr/bin/python3",
    runExecFile: async () => {
      throw new Error("simulated offline pip failure");
    },
  });
  assert.equal(failResult.ok, false);
  assert.equal(Boolean(failResult.in_progress), false);
  assert.match(failResult.error, /Python 3\.10\+|simulated offline pip failure/);

  // Lock must be released after failure so a subsequent run executes normally
  let thirdRan = false;
  const thirdResult = await coreV2.installDesktopScienceSandbox({
    venvDir: tmpVenv,
    basePythonBin: "/usr/bin/python3",
    runExecFile: async (_file, args) => {
      thirdRan = true;
      return { stdout: args[0] === "-c" ? "3.13\n" : "", stderr: "" };
    },
    probeFn: () => ({
      checked_at: new Date().toISOString(),
      available: true,
      full_office_ready: true,
      python_bin_label: "~/.edupi/science-venv",
      missing_packages: [],
      packages: { sympy: "1.14.0", ortools: true, scipy: "1.15.3", docx: "1.2.0", openpyxl: "3.1.5", pptx: "1.0.2" },
    }),
  });
  assert.equal(thirdRan, true);
  assert.equal(thirdResult.ok, true);

  // Verify live host probe reports full 6-package schema (sympy/ortools/scipy/docx/openpyxl/pptx)
  const liveProbe = coreV2.probeDesktopScienceSandbox(true);
  assert.equal(typeof liveProbe.full_office_ready, "boolean");
  assert.ok(Array.isArray(liveProbe.missing_packages));
  assert.ok("pptx" in liveProbe.packages);
  assert.ok("openpyxl" in liveProbe.packages);
});

test("installDesktopScienceSandbox handles EDUPI_PYTHON_BIN override conflict, partial office readiness, and existing 3.10+ venv repair", async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-venv-edge-"));
  const prevPyBin = process.env.EDUPI_PYTHON_BIN;
  try {
    // 1. Existing external EDUPI_PYTHON_BIN (even when venv python symlinks to it) must be rejected BEFORE mutating venv.
    const externalPy = path.join(tmpRoot, "custom-python3");
    fs.writeFileSync(externalPy, "#!/bin/sh\nexit 0\n", "utf8");
    const venvDir = path.join(tmpRoot, "science-venv");
    fs.mkdirSync(path.join(venvDir, "bin"), { recursive: true });
    const venvPy = path.join(venvDir, "bin", "python3");
    fs.symlinkSync(externalPy, venvPy);

    process.env.EDUPI_PYTHON_BIN = externalPy;
    let execCalled = false;
    const conflictRes = await coreV2.installDesktopScienceSandbox({
      venvDir,
      basePythonBin: "/nonexistent/python3",
      runExecFile: async () => {
        execCalled = true;
        return { stdout: "", stderr: "" };
      },
      probeFn: () => ({
        checked_at: new Date().toISOString(),
        available: true,
        full_office_ready: false,
        python_bin_label: "EDUPI_PYTHON_BIN",
        missing_packages: ["openpyxl", "python-pptx"],
        packages: { sympy: "1.14.0", ortools: true, scipy: "1.15.3", docx: "1.2.0", openpyxl: null, pptx: null },
      }),
    });
    assert.equal(conflictRes.ok, false);
    assert.equal(conflictRes.override_conflict, true);
    assert.equal(execCalled, false, "must refuse override before executing venv or pip");
    assert.match(conflictRes.error, /EDUPI_PYTHON_BIN/);

    // 2. When EDUPI_PYTHON_BIN points to the venv python itself (or is unset) and existing venv is >= 3.10,
    // repair must validate venvPython directly and NEVER invoke an unusable base interpreter.
    process.env.EDUPI_PYTHON_BIN = venvPy;
    const repairCalls = [];
    const repairRes = await coreV2.installDesktopScienceSandbox({
      venvDir,
      basePythonBin: "/usr/bin/old-python3.9",
      runExecFile: async (file, args) => {
        repairCalls.push({ file, args: [...args] });
        if (file === "/usr/bin/old-python3.9") {
          throw new Error("base interpreter should not be invoked when existing venv is Python 3.10+");
        }
        if (args[0] === "-c") return { stdout: "3.12:pip\n", stderr: "" };
        return { stdout: "Successfully installed", stderr: "" };
      },
      probeFn: () => ({
        checked_at: new Date().toISOString(),
        available: true,
        full_office_ready: true,
        python_bin_label: "~/.edupi/science-venv",
        missing_packages: [],
        packages: { sympy: "1.14.0", ortools: true, scipy: "1.15.3", docx: "1.2.0", openpyxl: "3.1.5", pptx: "1.0.2" },
      }),
    });
    assert.equal(repairRes.ok, true);
    assert.equal(repairCalls.length, 2, "must only version+pip-check existing venv and run pip install");
    assert.equal(repairCalls[0].file, venvPy);
    assert.equal(repairCalls[0].args[0], "-c");
    assert.equal(repairCalls[1].file, venvPy);
    assert.ok(repairCalls[1].args.includes("pip"));

    // 3. Partial office readiness (available=true but openpyxl/pptx still missing) must report ok=false.
    delete process.env.EDUPI_PYTHON_BIN;
    const partialRes = await coreV2.installDesktopScienceSandbox({
      venvDir,
      basePythonBin: "/usr/bin/old-python3.9",
      runExecFile: async (_file, args) => ({ stdout: args[0] === "-c" ? "3.12:pip\n" : "", stderr: "" }),
      probeFn: () => ({
        checked_at: new Date().toISOString(),
        available: true,
        full_office_ready: false,
        python_bin_label: "~/.edupi/science-venv",
        missing_packages: ["python-pptx"],
        packages: { sympy: "1.14.0", ortools: true, scipy: "1.15.3", docx: "1.2.0", openpyxl: "3.1.5", pptx: null },
      }),
    });
    assert.equal(partialRes.ok, false);
    assert.match(partialRes.error, /python-pptx/);

    // 4. Existing 3.10+ venv missing pip (interrupted creation) bootstraps pip via ensurepip without basePythonBin.
    const bootstrapCalls = [];
    let bootstrappedPip = false;
    const bootstrapRes = await coreV2.installDesktopScienceSandbox({
      venvDir,
      basePythonBin: "/usr/bin/old-python3.9",
      runExecFile: async (file, args) => {
        bootstrapCalls.push({ file, args: [...args] });
        if (file === "/usr/bin/old-python3.9") {
          throw new Error("base interpreter should not be invoked when ensurepip succeeds");
        }
        if (args.includes("ensurepip")) {
          bootstrappedPip = true;
          return { stdout: "Successfully installed pip", stderr: "" };
        }
        if (args[0] === "-c") return { stdout: bootstrappedPip ? "3.14:pip\n" : "3.14:no-pip\n", stderr: "" };
        return { stdout: "Successfully installed", stderr: "" };
      },
      probeFn: () => ({
        checked_at: new Date().toISOString(),
        available: true,
        full_office_ready: true,
        python_bin_label: "~/.edupi/science-venv",
        missing_packages: [],
        packages: { sympy: "1.14.0", ortools: true, scipy: "1.15.3", docx: "1.2.0", openpyxl: "3.1.5", pptx: "1.0.2" },
      }),
    });
    assert.equal(bootstrapRes.ok, true);
    assert.ok(bootstrapCalls.some((c) => c.file === venvPy && c.args.includes("ensurepip")), "must bootstrap pip when existing venv lacks pip");
    assert.ok(!bootstrapCalls.some((c) => c.args.includes("venv")), "must not recreate venv when ensurepip restores pip");

    // 5. Existing 3.10+ venv missing pip whose ensurepip fails must fall back to basePythonBin and recreate with --clear.
    const pipFailRecreateCalls = [];
    const pipFailRecreateRes = await coreV2.installDesktopScienceSandbox({
      venvDir,
      basePythonBin: "/opt/homebrew/bin/python3.12",
      runExecFile: async (file, args) => {
        pipFailRecreateCalls.push({ file, args: [...args] });
        if (file === venvPy && args[0] === "-c") return { stdout: "3.14:no-pip\n", stderr: "" };
        if (file === venvPy && args.includes("ensurepip")) throw new Error("No module named ensurepip");
        if (args[0] === "-c") return { stdout: "3.12\n", stderr: "" };
        return { stdout: "", stderr: "" };
      },
      probeFn: () => ({
        checked_at: new Date().toISOString(),
        available: true,
        full_office_ready: true,
        python_bin_label: "~/.edupi/science-venv",
        missing_packages: [],
        packages: { sympy: "1.14.0", ortools: true, scipy: "1.15.3", docx: "1.2.0", openpyxl: "3.1.5", pptx: "1.0.2" },
      }),
    });
    assert.equal(pipFailRecreateRes.ok, true);
    const pipFailVenvCall = pipFailRecreateCalls.find((c) => c.args.includes("venv"));
    assert.ok(pipFailVenvCall, "must recreate pip-less venv when ensurepip fails");
    assert.ok(pipFailVenvCall.args.includes("--clear"));

    // 6. Corrupt or <3.10 existing venv must fall back to basePythonBin and recreate with --clear.
    const recreateCalls = [];
    const recreateRes = await coreV2.installDesktopScienceSandbox({
      venvDir,
      basePythonBin: "/opt/homebrew/bin/python3.12",
      runExecFile: async (file, args) => {
        recreateCalls.push({ file, args: [...args] });
        if (file === venvPy && args[0] === "-c") {
          throw new Error("old python 3.9 exit code 2");
        }
        if (args[0] === "-c") return { stdout: "3.12\n", stderr: "" };
        return { stdout: "", stderr: "" };
      },
      probeFn: () => ({
        checked_at: new Date().toISOString(),
        available: true,
        full_office_ready: true,
        python_bin_label: "~/.edupi/science-venv",
        missing_packages: [],
        packages: { sympy: "1.14.0", ortools: true, scipy: "1.15.3", docx: "1.2.0", openpyxl: "3.1.5", pptx: "1.0.2" },
      }),
    });
    assert.equal(recreateRes.ok, true);
    const venvCreateCall = recreateCalls.find((c) => c.args.includes("venv"));
    assert.ok(venvCreateCall, "must recreate invalid venv with basePythonBin");
    assert.equal(venvCreateCall.file, "/opt/homebrew/bin/python3.12");
    assert.ok(venvCreateCall.args.includes("--clear"));
  } finally {
    if (prevPyBin === undefined) delete process.env.EDUPI_PYTHON_BIN;
    else process.env.EDUPI_PYTHON_BIN = prevPyBin;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
