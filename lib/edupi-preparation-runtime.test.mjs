import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";

class CloudError extends Error {
  constructor(code, message = "合成云端错误", status = 503) { super(message); this.code = code; this.status = status; }
}

function load(host, data, connected = true, pump = async () => {}, kernelRuns = [], scoped = false,
  state = async () => ({ mode: "local", generation: 0 }),
  ensureAnticipatory = async () => ({ ok: true, dispatchedCount: 0, completedCount: 0, skippedReason: "no_due_events" }),
  schedulerHooks = { start: () => {}, stop: () => {} }) {
  const dependencies = {
    EduPiCloudError: CloudError,
    createEduPiCloudClient: () => ({ state }),
    stateScopeKey: value => JSON.stringify([value.mode, value.generation]),
    resolveEduPiBridgeRoots: () => ({ runtime: {}, dataRoot: { root: "/test" } }),
    ensureEduPiRuntime: async () => host,
    getPendingEduPiRuntime: () => connected ? Promise.resolve(host) : null,
    g1ScopeForActivation: activation => activation.enabled && activation.scope ? { ...activation.scope, grantId: activation.grantId || "grant-test" } : null,
    readEduPiProactivityActivation: () => scoped ? { enabled: true, scope: { classId: "class-7-1", subject: "数学" }, grantId: "grant-7-1-math" } : { enabled: false, scope: null, grantId: null },
    readEducationContract: async () => { if (data instanceof Error) throw data; return data; },
    pumpBackgroundJobs: pump,
    ensureDesktopAnticipatoryPrebuild: ensureAnticipatory,
    startDesktopAnticipatoryScheduler: schedulerHooks.start,
    stopDesktopAnticipatoryScheduler: schedulerHooks.stop,
    readEduPiKernelProjection: async () => ({ projection: { runs: kernelRuns } }),
  };
  const source = fs.readFileSync(new URL("./edupi-preparation-runtime.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, { exports, require: () => dependencies });
  return exports;
}

for (const [code, status] of [["login_required", 401], ["scope_changed", 409], ["invalid_response", 502]]) {
  test(`preparation helpers keep typed cloud ${code} errors at the HTTP boundary`, async () => {
    const error = new CloudError(code, "合成云端错误", status);
    const api = load({ call: async operation => ({ ok: true, result: operation === "health"
      ? { queue: { queued: 0, claimed: 0 } } : { tasks: [] } }) }, error, true, async () => {}, [], true);
    await assert.rejects(api.preparationStatus("synthetic-task"), value => value === error);
    await assert.rejects(api.startPreparation({ taskId: "synthetic-task" }), value => value === error);
    await assert.rejects(api.ensurePreparation(), value => value === error);
  });
}

test("cloud preparation never dispatches a cloud task or due scan to local Core", async () => {
  let calls = 0;
  let anticipatoryCalls = 0;
  const api = load({ call: async () => { calls++; return { ok: true }; } }, { workCandidates: [] },
    true, async () => {}, [], false, async () => ({ mode: "cloud", generation: 1 }),
    async () => { anticipatoryCalls++; return { ok: true, executedCount: 0, skippedReason: null }; });
  await assert.rejects(api.startPreparation({ taskId: "same-id" }), { code: "unsupported_cloud_operation", status: 409 });
  await assert.rejects(api.startPreparation(), { code: "unsupported_cloud_operation", status: 409 });
  await assert.rejects(api.ensurePreparation(), { code: "unsupported_cloud_operation", status: 409 });
  assert.equal(calls, 0);
  assert.equal(anticipatoryCalls, 0);
});

test("local ensurePreparation skips Core v2 anticipatory prebuild when proactive scope is inactive, and triggers + schedules it once activated", async () => {
  let inactiveCalls = 0;
  let inactiveStarts = 0;
  let inactiveStops = 0;
  const inactiveApi = load({ call: async () => ({ ok: true, result: { tasks: [] } }) }, { workCases: [] },
    true, async () => {}, [], false, async () => ({ mode: "local", generation: 0 }),
    async () => { inactiveCalls++; return { ok: true, dispatchedCount: 0, completedCount: 0, skippedReason: null }; },
    { start: () => { inactiveStarts++; }, stop: () => { inactiveStops++; } });
  assert.equal((await inactiveApi.ensurePreparation()).state, "idle");
  assert.equal(inactiveCalls, 0);
  assert.equal(inactiveStarts, 0);
  assert.equal(inactiveStops, 1);

  const capturedAnticipatoryOptions = [];
  let activeStarts = 0;
  let activeStops = 0;
  const activeApi = load({ call: async (op) => ({ ok: true, result: op === "health" ? { queue: { queued: 0, claimed: 0 } } : { tasks: [] } }) },
    { workCases: [] }, true, async () => {}, [], true, async () => ({ mode: "local", generation: 0 }),
    async (options) => { capturedAnticipatoryOptions.push(options); return { ok: true, dispatchedCount: 1, completedCount: 0, skippedReason: null }; },
    { start: () => { activeStarts++; }, stop: () => { activeStops++; } });
  await activeApi.ensurePreparation();
  assert.equal(capturedAnticipatoryOptions.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(capturedAnticipatoryOptions[0])), {
    authorizedScope: { classId: "class-7-1", subject: "数学", grantId: "grant-7-1-math" },
  });
  assert.equal(activeStarts, 1);
  assert.equal(activeStops, 0);
});

test("a mode change after a failed Core response cannot dispatch its automatic retry", async () => {
  let selected = { mode: "local", generation: 0 };
  const calls = [];
  const api = load({ call: async operation => {
    calls.push(operation);
    selected = { mode: "cloud", generation: 1 };
    return { ok: true, result: { state: "failed", event_id: "one", attempt: 1 } };
  } }, { workCandidates: [{ taskId: "same-id", revision: 0 }] },
  true, async () => {}, [], false, async () => selected);
  await assert.rejects(api.startPreparation({ taskId: "same-id" }), { code: "scope_changed", status: 409 });
  assert.deepEqual(calls, ["prepare_task"]);
});

test("a mode change during startup recovery stops the due scan", async () => {
  let reads = 0, calls = 0;
  const api = load({ call: async () => { calls++; return { ok: true }; } }, { workCandidates: [] },
    true, async () => {}, [], true, async () => ++reads === 1
      ? { mode: "local", generation: 0 } : { mode: "cloud", generation: 1 });
  await assert.rejects(api.ensurePreparation(), { code: "scope_changed", status: 409 });
  assert.equal(calls, 0);
});

test("a mode switch while resolving a local task stops before dispatch", async () => {
  let reads = 0, calls = 0;
  const api = load({ call: async () => { calls++; return { ok: true }; } },
    { workCandidates: [{ taskId: "same-id", revision: 0 }] }, true, async () => {}, [], false,
    async () => ++reads === 1 ? { mode: "local", generation: 0 } : { mode: "cloud", generation: 1 });
  await assert.rejects(api.startPreparation({ taskId: "same-id" }), { code: "scope_changed", status: 409 });
  assert.equal(calls, 0);
});

test("preparation submits only canonical task identity and reads completion back", async () => {
  const calls = [];
  const data = { workCandidates: [{ taskId: "task-1", revision: 3 }], workCases: [] };
  const api = load({ call: async (operation, payload) => {
    calls.push([operation, JSON.parse(JSON.stringify(payload))]);
    return { ok: true, result: operation === "health" ? { queue: { queued: 0, claimed: 0 } } : { status: "accepted" } };
  } }, data);
  assert.equal((await api.startPreparation({ taskId: "task-1" })).state, "running");
  assert.deepEqual(calls[0], ["prepare_task", { task_id: "task-1", expected_revision: 3 }]);
  data.workCases.push({ taskId: "task-1", currentState: "draft_ready", artifactIds: ["file-1"] });
  const result = await api.preparationStatus();
  assert.equal(result.state, "ready");
  assert.equal(result.prepared, 1);
});

test("missing excerpts remain an error rather than a completed preparation", async () => {
  const api = load({ call: async () => ({ ok: false, error_code: "excerpt_unconfirmed" }) }, { workCandidates: [{ taskId: "task-1", revision: 0 }], workCases: [] });
  const result = await api.startPreparation({ taskId: "task-1" });
  assert.equal(result.state, "error");
  assert.equal(result.error, "请先确认材料内容");
  assert.equal(result.prepared, 0);
});

test("manual preparation without a scoped activation gives the teacher a next action", async () => {
  const api = load({ call: async () => ({ ok: false, error_code: "activation_pending" }) },
    { workCandidates: [{ taskId: "task-1", revision: 0 }], workCases: [] });
  const result = await api.startPreparation({ taskId: "task-1" });
  assert.equal(result.state, "error");
  assert.equal(result.error, "请先在自动运行中选择班级和学科");
});

test("explicit preparation retries a failed attempt and does not rerun completed work", async () => {
  for (const state of ["failed", "cancelled", "completed"]) {
    const calls = [];
    const api = load({ call: async (operation, payload) => {
      calls.push([operation, JSON.parse(JSON.stringify(payload))]);
      return { ok: true, result: { event_id: "event-1", attempt: 1, state: operation === "retry_preparation" ? "queued" : state } };
    } }, { workCandidates: [{ taskId: "task-1", revision: 2 }], workCases: state === "completed" ? [{ taskId: "task-1", currentState: "draft_ready", artifactIds: ["file-1"] }] : [] });
    const result = await api.startPreparation({ taskId: "task-1" });
    if (state === "completed") {
      assert.equal(result.state, "ready");
      assert.equal(calls.length, 1);
    } else {
      assert.equal(result.state, "running");
      assert.deepEqual(calls[1], ["retry_preparation", { event_id: "event-1", expected_attempt: 1 }]);
    }
  }
});

test("historical read-only artifacts cannot make a held preparation ready", async () => {
  const data = { workCandidates: [{ taskId: "held", revision: 2 }], workCases: [{ taskId: "held", currentState: "held", artifactIds: ["old-file"] }] };
  const api = load({ call: async () => ({ ok: true, result: { event_id: "event-1", attempt: 1, state: "completed" } }) }, data);
  assert.equal((await api.preparationStatus("held")).state, "idle");
  assert.equal((await api.startPreparation({ taskId: "held" })).state, "idle");
  assert.equal((await api.preparationStatus("held")).prepared, 0);
});

test("task status reads its own persisted work while another task is running", async () => {
  const api = load({ call: async () => ({ ok: true, result: { queue: { queued: 1, claimed: 1 } } }) }, {
    workCandidates: [], workCases: [
      { taskId: "finished", currentState: "draft_ready", artifactIds: ["file"] },
      { taskId: "other", currentState: "running", artifactIds: [] },
    ],
  });
  const result = await api.preparationStatus("finished");
  assert.equal(result.taskId, "finished");
  assert.equal(result.state, "ready");
  assert.equal((await api.preparationStatus("other")).state, "running");
});

test("lost runtime does not leave persisted running work appearing live", async () => {
  const api = load({}, { workCases: [{ taskId: "lost", currentState: "running", artifactIds: [] }] }, false);
  const result = await api.preparationStatus("lost");
  assert.equal(result.state, "error");
  assert.equal(result.error, "备课执行已断开，请重试");
});

test("an explicit Core preflight failure survives a Desktop status reload", async () => {
  const task = { id: "task-preflight", revision: 2 };
  const api = load({}, { tasks: [task], workCases: [{ taskId: task.id, currentState: "planned", artifactIds: [] }] }, false, async () => {}, [{ trigger_id: "g1_prepare_task", fire_key: `task:${task.id}:r2`, status: "failed", error_code: "excerpt_unconfirmed" }]);
  const result = await api.preparationStatus(task.id);
  assert.equal(result.state, "error");
  assert.equal(result.error, "请先确认材料内容");
});

test("a transient status read failure remains retryable", async () => {
  const api = load({}, new Error("temporary read failure"), true);
  const result = await api.preparationStatus("task-1");
  assert.equal(result.taskId, "task-1");
  assert.equal(result.state, "error");
  assert.equal(result.retryable, true);
});

test("refreshes a synchronized task revision once without starting other tasks", async () => {
  const data = { workCandidates: [{ taskId: "task-1", revision: 1 }], workCases: [] };
  const calls = [];
  const api = load({ call: async (operation, payload) => {
    calls.push([operation, JSON.parse(JSON.stringify(payload))]);
    if (calls.length === 1) { data.workCandidates[0].revision = 2; return { ok: false, error_code: "stale_revision" }; }
    return { ok: true, result: { state: "queued", event_id: "event", attempt: 0 } };
  } }, data);
  assert.equal((await api.startPreparation({ taskId: "task-1" })).state, "running");
  assert.deepEqual(calls, [["prepare_task", { task_id: "task-1", expected_revision: 1 }], ["prepare_task", { task_id: "task-1", expected_revision: 2 }]]);
});

test("runtime startup immediately scans due Core work and resumes managed background jobs", async () => {
  let pumps = 0;
  const calls = [];
  const api = load({ call: async (operation, payload) => {
    calls.push([operation, payload]);
    return { ok: true, result: operation === "health" ? { queue: { queued: 0, claimed: 0 } } : { tasks: [], failures: [] } };
  } }, { workCases: [] }, true, async () => { pumps++; }, [], true);
  await api.ensurePreparation();
  assert.equal(pumps, 1);
  assert.deepEqual(calls.map(([operation]) => operation), ["prepare_due", "health"]);
});

test("runtime startup stays healthy when G1 Live is deliberately inactive", async () => {
  let pumps = 0;
  const calls = [];
  const api = load({ call: async (operation) => {
    calls.push(operation);
    return operation === "prepare_due" ? { ok: false, error_code: "activation_pending" }
      : { ok: true, result: { queue: { queued: 0, claimed: 0 } } };
  } }, { workCases: [] }, true, async () => { pumps++; });
  const result = await api.ensurePreparation();
  assert.equal(result.state, "idle");
  assert.equal(result.error, null);
  assert.equal(pumps, 1);
  assert.deepEqual(calls, []);
});

test("default-off startup does not depend on the education snapshot", async () => {
  let calls = 0;
  const api = load({ call: async () => { calls++; throw new Error("must not request G1"); } },
    new Error("education projection temporarily unavailable"));
  const result = await api.ensurePreparation();
  assert.equal(result.state, "idle");
  assert.equal(result.error, null);
  assert.equal(calls, 0);
});

test("a failed preparation scan does not block independent background recovery", async () => {
  let pumps = 0;
  const api = load({ call: async () => ({ ok: false, error_code: "invalid_state" }) }, { workCases: [] }, true, async () => { pumps++; }, [], true);
  const result = await api.ensurePreparation();
  assert.equal(result.state, "error");
  assert.equal(pumps, 1);
});

test("a public future plan can be prepared before its review candidate exists", async () => {
  const calls = [];
  const api = load({ call: async (operation, payload) => { calls.push([operation, JSON.parse(JSON.stringify(payload))]); return { ok: true, result: { state: "queued", attempt: 0 } }; } }, {
    tasks: [{ id: "future-meeting", revision: 0 }], workCandidates: [], workCases: [{ taskId: "future-meeting", kind: "calendar_preparation" }],
  });
  assert.equal((await api.startPreparation({ taskId: "future-meeting" })).state, "running");
  assert.deepEqual(calls, [["prepare_task", { task_id: "future-meeting", expected_revision: 0 }]]);
});
