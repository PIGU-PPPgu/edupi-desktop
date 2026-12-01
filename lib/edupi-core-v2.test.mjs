import assert from "node:assert/strict";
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
const routeMod = await jiti.import("../app/api/edupi/core-v2/route.ts");
const artifactsMod = await jiti.import("./edupi-generated-artifacts.ts");
const supervisorMod = await jiti.import("./edupi-runtime-supervisor.ts");
const snapshotMod = await jiti.import("./edupi-core-snapshot.ts");

function addDaysIso(days) {
  const nowBeijing = new Date(Date.now() + 8 * 3600_000);
  const utc = new Date(Date.UTC(nowBeijing.getUTCFullYear(), nowBeijing.getUTCMonth(), nowBeijing.getUTCDate() + days));
  return utc.toISOString().slice(0, 10);
}

test("Core v2 Desktop snapshot pins merged e635ef58 with 1 microkernel extension and 8 orthogonal tools", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-desktop-core-v2-"));
  try {
    const prefsPath = path.join(tmpDir, "prefs.json");
    const ledgerPath = path.join(tmpDir, "ledger.json");
    const snap = coreV2.buildDesktopCoreV2Snapshot({ prefsFilePath: prefsPath, ledgerFilePath: ledgerPath, skipPythonProbe: true });
    assert.equal(snap.ok, true);
    assert.equal(snap.core_commit, "e635ef584beead0c81f47fa33e7d01b82262039d");
    assert.equal(snap.microkernel.configured_extensions, 1);
    assert.equal(snap.microkernel.context_hooks, 1);
    assert.equal(snap.microkernel.tools.length, 8);
    assert.equal(coreV2.CORE_V2_MICROKERNEL_TOOLS.length, 8);
    assert.equal(snap.external_send, false);
    assert.equal(snap.fact_write, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("extractDesktopAnticipatoryEventsFromWorkspace reads authoritative workspace.calendar and active workspace.tasks", () => {
  const extracted = coreV2.extractDesktopAnticipatoryEventsFromWorkspace({
    calendar: [
      { id: "cal-1", date: "2026-12-05", date_status: "explicit", name: "初二上学期家长会", preparation_status: "read_only", notes: "重点汇报期中进步" },
      { id: "cal-held", date: "2026-12-04", date_status: "explicit", name: "待确认家长会", preparation_status: "hold" },
      { id: "cal-missing", date: null, date_status: "missing", name: "日期未定公开课" },
    ],
    tasks: [
      { id: "task-1", title: "12月月考质量分析", due_date: "2026-12-03", status: "planned", board_stage: "todo" },
      { id: "task-done", title: "已完成公开课教案", due_date: "2026-12-02", status: "accepted", board_stage: "done" },
    ],
  });
  assert.equal(extracted.summary.calendar_count, 3);
  assert.equal(extracted.summary.task_count, 2);
  assert.equal(extracted.events.length, 2);
  assert.deepEqual(extracted.events.map((e) => [e.id, e.source]), [
    ["cal-1", "calendar"],
    ["task-1", "task"],
  ]);
  assert.equal(extracted.events[0].notes, "重点汇报期中进步");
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

test("Desktop T-1..T-7 anticipatory planner enforces switches, lead windows, deduplication & daily budget circuit breaker", () => {
  const plan = coreV2.planDesktopAnticipatoryDeliveries({
    nowIso: "2026-12-01",
    alreadyDeliveredEventKeys: ["exam_analysis_pack:2026-12-02:e4"],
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
  assert.equal(plan.budget_deferred.length, 1);
  assert.ok(plan.skipped.some((s) => s.reason === "already_ready_for_review"));
  assert.ok(plan.skipped.some((s) => s.reason === "scenario_disabled"));
  assert.ok(plan.skipped.some((s) => s.reason === "outside_lead_window"));
});

test("Desktop /api/edupi/core-v2 reads real Core education snapshot, syncs L5 prefs, builds real verified artifact and registers it with Core", async (t) => {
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

  const coreRoot = process.env.EDUPI_CORE_ROOT?.trim();
  if (!coreRoot || !fs.existsSync(coreRoot)) {
    t.diagnostic("EDUPI_CORE_ROOT not set; skipping real Core education snapshot & artifact registration leg");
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
  };

  try {
    fs.mkdirSync(dataRoot, { recursive: true, mode: 0o700 });
    fs.mkdirSync(path.join(dataRoot, ".edupi"), { recursive: true, mode: 0o700 });
    fs.mkdirSync(path.join(dataRoot, ".edupi", "memory"), { recursive: true, mode: 0o700 });
    fs.mkdirSync(path.join(dataRoot, ".edupi", "output"), { recursive: true, mode: 0o700 });
    fs.mkdirSync(desktopStateDir, { recursive: true, mode: 0o700 });
    for (const dir of [dataRoot, path.join(dataRoot, ".edupi"), path.join(dataRoot, ".edupi", "memory"), path.join(dataRoot, ".edupi", "output")]) {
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
            id: "task-exam-pack",
            title: "初二月考质量分析",
            trigger: "exam",
            source_event_id: "exam-dec",
            source_event_name: "初二月考质量分析",
            source_event_date: examDate,
            due_date: examDate,
            status: "planned",
            content_status: "not_generated",
            deliverables: ["质量分析报告", "讲评清单"],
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
    assert.ok(initialBody.anticipatory.scheduled.length >= 2, `expected real calendar/task events, got ${JSON.stringify(initialBody.anticipatory)}`);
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

    // 3. Running prebuild produces a real verified artifact inside dataRoot AND registers it in Core's generated-artifacts!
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
    assert.equal(runBody.execution.executed.length, 1);
    const receipt = runBody.execution.executed[0];
    assert.equal(receipt.external_send, false);
    assert.equal(receipt.requires_teacher_review, true);
    assert.equal(receipt.verified_readback, true);
    assert.ok(receipt.size_bytes > 0);
    assert.ok(receipt.artifact_id, "artifact must be registered with Core generated-artifacts");
    assert.ok(receipt.relative_path, "artifact must report workspace-relative path");
    assert.equal(fs.existsSync(path.join(dataRoot, receipt.relative_path)), true);
    assert.equal(runBody.anticipatory.budget_state.runs_used, 1);

    // 4. Cross-entry check: Core's generated-artifacts list exposes the exact registered artifact!
    const listed = await artifactsMod.generatedArtifactsRequest("list");
    assert.equal(listed.ok, true);
    const registeredItem = (listed.artifacts || []).find((a) => a.artifact_id === receipt.artifact_id);
    assert.ok(registeredItem, "generated artifact must be visible from Core generated-artifacts list");
    assert.equal(registeredItem.available, true);
    assert.equal(registeredItem.relative_path, receipt.relative_path);

    // 5. Daily cap circuit breaker prevents exceeding 1 run/day on immediate re-run.
    const secondRunRes = await routeMod.POST(
      new Request("http://127.0.0.1:30141/api/edupi/core-v2", {
        method: "POST",
        headers: { host: "127.0.0.1:30141", "content-type": "application/json" },
        body: JSON.stringify({ action: "run_prebuild" }),
      }),
    );
    assert.equal(secondRunRes.status, 200);
    const secondRunBody = await secondRunRes.json();
    assert.equal(secondRunBody.execution.executed.length, 0);
    assert.equal(secondRunBody.execution.skipped_reason, "daily_budget_exhausted");

    // 6. Turning master switch OFF blocks execution and reports anticipatory_disabled.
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
    assert.equal(pausedRunBody.execution.executed.length, 0);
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
