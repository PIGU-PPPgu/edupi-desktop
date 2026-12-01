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

test("Core v2 Desktop snapshot pins merged e635ef58 with 1 microkernel extension and 8 orthogonal tools", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-desktop-core-v2-"));
  try {
    const prefsPath = path.join(tmpDir, "prefs.json");
    const snap = coreV2.buildDesktopCoreV2Snapshot({ prefsFilePath: prefsPath, skipPythonProbe: true });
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

test("Desktop T-1..T-7 anticipatory planner enforces switches, lead windows & daily budget circuit breaker", () => {
  const plan = coreV2.planDesktopAnticipatoryDeliveries({
    nowIso: "2026-12-01",
    prefs: {
      enabled: true,
      daily_max_runs: 2,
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
  assert.equal(plan.scheduled.length, 2);
  assert.equal(plan.budget_deferred.length, 1);
  assert.ok(plan.skipped.some((s) => s.reason === "scenario_disabled"));
  assert.ok(plan.skipped.some((s) => s.reason === "outside_lead_window"));
});

test("Desktop /api/edupi/core-v2 route enforces security guards and returns Core v2 snapshot", async () => {
  const blockedGet = await routeMod.GET(
    new Request("http://127.0.0.1:30141/api/edupi/core-v2", {
      headers: { host: "127.0.0.1:30141", origin: "https://evil.example" },
    }),
  );
  assert.equal(blockedGet.status, 403);

  const okGet = await routeMod.GET(
    new Request("http://127.0.0.1:30141/api/edupi/core-v2", {
      headers: { host: "127.0.0.1:30141" },
    }),
  );
  assert.equal(okGet.status, 200);
  const body = await okGet.json();
  assert.equal(body.ok, true);
  assert.equal(body.core_commit, "e635ef584beead0c81f47fa33e7d01b82262039d");
  assert.equal(body.microkernel.configured_extensions, 1);
  assert.equal(body.microkernel.tools.length, 8);
  assert.equal(body.external_send, false);

  const badAction = await routeMod.POST(
    new Request("http://127.0.0.1:30141/api/edupi/core-v2", {
      method: "POST",
      headers: { host: "127.0.0.1:30141", "content-type": "application/json" },
      body: JSON.stringify({ action: "unknown_op" }),
    }),
  );
  assert.equal(badAction.status, 400);
});
