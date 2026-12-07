import assert from "node:assert/strict";
import { fork, execFileSync } from "node:child_process";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createJiti } from "jiti";
import { classifyCoreRuntimeStartupError, createParentModelExecutor, startCoreRuntimeHost } from "./core-runtime-host.mjs";

test("template-only startup forwards an immutable exact selection without model or capability authority", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-runtime-host-templates-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "scripts"));
  fs.writeFileSync(path.join(root, "scripts/core_runtime_daemon.mjs"), "export let received; export async function createCoreRuntimeDaemon(options) { received = options; return { async close() {} }; }");
  const channel = new EventEmitter(); channel.connected = true;
  const sent = []; channel.send = message => sent.push(message);
  const options = { dataRoot: root, token: "token", supervisorSessionId: "templates", coreCommit: "a".repeat(40),
    componentManifestHash: `sha256:${"b".repeat(64)}`, port: 0, ambientPlanning: true, ownerControlToken: "control" };
  const selection = { ownerId: "selected-owner", grantId: "selected-template-grant",
    scope: { class_id: "selected-class", subject: "数学" }, templateIds: ["weekly-template", "monthly-template"] };
  const opening = startCoreRuntimeHost({ coreRoot: root, options: { ...options, teacherTemplates: selection } }, channel);
  selection.scope.class_id = "foreign-class"; selection.templateIds.push("unselected-template");
  const host = await opening;
  const daemon = await import(pathToFileURL(path.join(root, "scripts/core_runtime_daemon.mjs")).href);
  const forwarded = daemon.received;
  assert.deepEqual(forwarded.g3Live, { allowedBindings: [], teacherTemplates: {
    ownerId: "selected-owner", grantId: "selected-template-grant",
    scope: { class_id: "selected-class", subject: "数学" }, templateIds: ["weekly-template", "monthly-template"],
  } });
  assert.ok(Object.isFrozen(forwarded.g3Live));
  assert.ok(Object.isFrozen(forwarded.g3Live.allowedBindings));
  assert.ok(Object.isFrozen(forwarded.g3Live.teacherTemplates.scope));
  assert.ok(Object.isFrozen(forwarded.g3Live.teacherTemplates.templateIds));
  assert.equal(forwarded.teacherTemplates, undefined);
  assert.equal(forwarded.g1Live, undefined);
  assert.equal(forwarded.ownerMessageContinuation, undefined,
    "a template-only binding does not authorize Core's separately scoped conversation continuation");
  assert.deepEqual(sent, [], "deterministic template startup reads neither model configuration nor a provider");
  await host.close();
  let getterCalled = false;
  const getter = { ...selection, get scope() { getterCalled = true; return selection.scope; } };
  for (const unsafe of [
    null, {}, { ...selection, allowAll: true }, { ...selection, grantVersion: 1 },
    { ...selection, templateIds: [] }, { ...selection, templateIds: ["same", "same"] },
    { ...selection, templateIds: new Array(2) }, { ...selection, scope: { ...selection.scope, term_id: "term" } },
    { ...selection, scope: { ...selection.scope, subject: " 数学 " } }, getter,
  ]) await assert.rejects(startCoreRuntimeHost({ coreRoot: root, options: { ...options, teacherTemplates: unsafe } }, channel), /Invalid runtime bootstrap/);
  assert.equal(getterCalled, false);
  for (const override of [{ ambientPlanning: false }, { ownerControlToken: undefined }, { ownerControlToken: "" }]) {
    await assert.rejects(startCoreRuntimeHost({ coreRoot: root, options: { ...options, teacherTemplates: selection, ...override } }, channel), /Invalid runtime bootstrap/);
  }
  assert.deepEqual(sent, []);
});

test("G3 forwards a frozen exact grant snapshot without reading model configuration and rejects broad or executable configuration", { skip: process.platform !== "darwin" }, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-runtime-host-g3-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const previous = process.env.EDUPI_DESKTOP_ISOLATED_CANARY; process.env.EDUPI_DESKTOP_ISOLATED_CANARY = "1";
  t.after(() => { if (previous === undefined) delete process.env.EDUPI_DESKTOP_ISOLATED_CANARY; else process.env.EDUPI_DESKTOP_ISOLATED_CANARY = previous; });
  fs.mkdirSync(path.join(root, "scripts"));
  fs.writeFileSync(path.join(root, "scripts/core_runtime_daemon.mjs"), "export let received; export async function createCoreRuntimeDaemon(options) { received = options; return { async close() {} }; }");
  fs.writeFileSync(path.join(root, "scripts/recall_source_support.mjs"), "export function createRecallSupportAssessor({runModel}) { return {assess:runModel,waitForIdle:async()=>{}}; }");
  fs.writeFileSync(path.join(root, "scripts/core_runtime_root.mjs"), "export function prepareCoreRuntimeRoot(dataRoot) { return { ok: true, dataRoot }; }");
  fs.writeFileSync(path.join(root, "scripts/ambient_planning_store.mjs"), `
    let version = 1;
    export function setVersion(value) { version = value; }
    export const AMBIENT_PLANNING_STORE_FILE = "ambient-planning-v1.json";
    export function readAmbientPlanningMigrationFile() { return { bytes: Buffer.from(JSON.stringify({storage_version: version})) }; }
    export function readAmbientPlanningV1Tombstone() {
      if (version !== 2) throw new Error("invalid tombstone");
      return { tombstone: {storage_version: 2, kind: "planning-v1-retired"} };
    }
  `);
  const channel = new EventEmitter(); channel.connected = true; const sent = []; channel.send = value => sent.push(value);
  const options = { dataRoot: root, token: "token", supervisorSessionId: "g3", coreCommit: "a".repeat(40), componentManifestHash: `sha256:${"b".repeat(64)}`,
    port: 0, ambientPlanning: true, ownerControlToken: "control", ownerMessageRegistration: true };
  const bindings = [{ domain: "lesson_reflection", grantId: "selected-grant", ownerId: "selected-owner", scope: { class_id: "selected-class", subject: "math" } }];
  const opening = startCoreRuntimeHost({ coreRoot: root, options: { ...options, g3Bindings: bindings } }, channel);
  bindings[0].grantId = "foreign-grant"; bindings[0].scope.class_id = "foreign-class";
  const host = await opening, daemonModule = await import(pathToFileURL(path.join(root, "scripts/core_runtime_daemon.mjs")).href);
  assert.deepEqual(daemonModule.received.g3Live.allowedBindings, [{ domain: "lesson_reflection", grantId: "selected-grant", ownerId: "selected-owner", scope: { class_id: "selected-class", subject: "math" } }]);
  assert.ok(Object.isFrozen(daemonModule.received.g3Live.allowedBindings[0].scope)); assert.equal(daemonModule.received.g3Live.durableCalendarAdministration, false);
  assert.equal(daemonModule.received.ownerMessageContinuation, true); assert.deepEqual(sent, []); await host.close();
  const adminBindings = [{ domain: "calendar_administration", grantId: "selected-admin-grant", ownerId: "selected-owner",
    scope: { class_id: "selected-class", subject: "administration" } }];
  const adminHost = await startCoreRuntimeHost({ coreRoot: root, options: { ...options, g3Bindings: adminBindings } }, channel);
  assert.deepEqual(daemonModule.received.g3Live.allowedBindings, adminBindings);
  assert.equal(daemonModule.received.g3Live.durableCalendarAdministration, true, "exact selected admin grant enables Durable only in the isolated canary");
  assert.equal(daemonModule.received.g3Live.sourceAdministrativeGoals, undefined, "existing admin bindings do not silently enable source goals");
  assert.deepEqual(sent, [], "G3 Durable cannot request model configuration");
  await adminHost.close();
  const sourceHost = await startCoreRuntimeHost({ coreRoot: root, options: { ...options, g3Bindings: adminBindings, sourceAdministrativeGoals: true } }, channel);
  assert.equal(daemonModule.received.g3Live.sourceAdministrativeGoals, true);
  assert.equal(daemonModule.received.g3Live.durableCalendarAdministration, true, "manual admin cases retain Durable while Core routes source drafts to its zero-model path");
  assert.deepEqual(sent, [], "source-driven administrative drafts do not request a model");
  await sourceHost.close();
  const parentBindings = [{ domain: "parent_communication", grantId: "parent-grant", ownerId: "selected-owner",
    scope: { class_id: "selected-class", subject: "math" } }];
  const parentHost = await startCoreRuntimeHost({ coreRoot: root, options: { ...options, g3Bindings: parentBindings, sourceParentQuestionGoals: true } }, channel);
  assert.equal(daemonModule.received.g3Live.sourceParentQuestionGoals, true);
  assert.deepEqual(daemonModule.received.g3Live.allowedBindings, parentBindings);
  assert.deepEqual(sent, [], "source parent drafts do not request model configuration");
  await parentHost.close();
  const reflectionBindings = [{ domain: "lesson_reflection", grantId: "reflection-grant", ownerId: "selected-owner",
    scope: { class_id: "selected-class", subject: "math" } }];
  for (let boot = 0; boot < 2; boot++) {
    const reflectionHost = await startCoreRuntimeHost({ coreRoot: root,
      options: { ...options, g3Bindings: reflectionBindings, sourceReflectionGoals: true } }, channel);
    assert.equal(daemonModule.received.g3Live.sourceReflectionGoals, true);
    assert.equal(daemonModule.received.sourceReflectionGoals, undefined);
    assert.equal(daemonModule.received.g3Live.sourceParentQuestionGoals, undefined);
    assert.equal(daemonModule.received.g3Live.sourceAdministrativeGoals, undefined);
    assert.equal(daemonModule.received.g3Live.durableCalendarAdministration, false);
    assert.deepEqual(daemonModule.received.g3Live.allowedBindings, reflectionBindings);
    assert.ok(Object.isFrozen(daemonModule.received.g3Live));
    assert.ok(Object.isFrozen(daemonModule.received.g3Live.allowedBindings[0].scope));
    assert.deepEqual(sent, [], "reflection source startup and cold reopen never request model configuration");
    await reflectionHost.close();
  }
  const planningModule = await import(pathToFileURL(path.join(root, "scripts/ambient_planning_store.mjs")).href);
  for (const version of [1, 2]) {
    planningModule.setVersion(version);
    for (const [extraBindings, sourceFlag] of [[reflectionBindings, "sourceReflectionGoals"], [parentBindings, "sourceParentQuestionGoals"]]) {
      for (let boot = 0; boot < 2; boot++) {
        const combination = [...adminBindings, ...extraBindings];
        const combinedChannel = new EventEmitter(); combinedChannel.connected = true; combinedChannel.send = channel.send;
        const combinedHost = await startCoreRuntimeHost({ coreRoot: root, options: { ...options,
          g3Bindings: combination, sourceAdministrativeGoals: true, [sourceFlag]: true } }, combinedChannel);
        assert.equal(daemonModule.received.g3Live.durableCalendarAdministration, version === 1 ? true : undefined,
          "Main4 source combinations must omit the legacy Durable switch while old planning retains it");
        assert.deepEqual(daemonModule.received.g3Live.allowedBindings, combination);
        assert.equal(daemonModule.received.g3Live.sourceAdministrativeGoals, true);
        assert.equal(daemonModule.received.g3Live[sourceFlag], true);
        assert.deepEqual(sent, [], "combined startup and cold reopen never request a model");
        await combinedHost.close();
      }
      const sourceChannel = new EventEmitter(); sourceChannel.connected = true; sourceChannel.send = channel.send;
      const sourceOnly = await startCoreRuntimeHost({ coreRoot: root, options: { ...options,
        g3Bindings: extraBindings, [sourceFlag]: true } }, sourceChannel);
      assert.equal(daemonModule.received.g3Live.durableCalendarAdministration, version === 1 ? false : undefined);
      await sourceOnly.close();
    }
  }
  planningModule.setVersion(1);
  for (const unsafe of [undefined, [], [{ domain: "lesson_reflection", grantId: "reflection-grant", scope: reflectionBindings[0].scope }],
    [reflectionBindings[0], { ...reflectionBindings[0], grantId: "second-reflection-grant" }], parentBindings]) {
    await assert.rejects(startCoreRuntimeHost({ coreRoot: root, options: { ...options, g3Bindings: unsafe, sourceReflectionGoals: true } }, channel), /Invalid runtime bootstrap/);
  }
  for (const override of [{ ownerMessageRegistration: undefined }, { sourceReflectionGoals: false }, { sourceReflectionGoals: "true" }]) {
    await assert.rejects(startCoreRuntimeHost({ coreRoot: root, options: { ...options, g3Bindings: reflectionBindings,
      sourceReflectionGoals: true, ...override } }, channel), /Invalid runtime bootstrap/);
  }
  for (const unsafe of [[], [{ ...parentBindings[0], ownerId: undefined }], adminBindings]) {
    await assert.rejects(startCoreRuntimeHost({ coreRoot: root, options: { ...options, g3Bindings: unsafe, sourceParentQuestionGoals: true } }, channel), /Invalid runtime bootstrap/);
  }
  await assert.rejects(startCoreRuntimeHost({ coreRoot: root, options: { ...options, ownerMessageRegistration: undefined,
    g3Bindings: parentBindings, sourceParentQuestionGoals: true } }, channel), /Invalid runtime bootstrap/);
  for (const unsafe of [[{ ...adminBindings[0], ownerId: undefined }], [{ ...adminBindings[0], scope: { ...adminBindings[0].scope, subject: "数学" } }]]) {
    await assert.rejects(startCoreRuntimeHost({ coreRoot: root, options: { ...options, g3Bindings: unsafe, sourceAdministrativeGoals: true } }, channel), /Invalid runtime bootstrap/);
  }
  let getterCalled = false;
  const getter = { domain: "lesson_reflection", grantId: "selected-grant", get scope() { getterCalled = true; return bindings[0].scope; } };
  for (const g3Bindings of [[getter], [{ domain: "lesson_reflection" }], [{ ...bindings[0], allowedDomains: ["lesson_reflection"] }], [bindings[0], bindings[0]]]) {
    await assert.rejects(startCoreRuntimeHost({ coreRoot: root, options: { ...options, g3Bindings } }, channel), /Invalid runtime bootstrap/);
  }
  assert.equal(getterCalled, false);
  delete process.env.EDUPI_DESKTOP_ISOLATED_CANARY;
  await assert.rejects(startCoreRuntimeHost({ coreRoot: root, options: { ...options, g3Bindings: bindings } }, channel), /Invalid runtime bootstrap/);
  await assert.rejects(startCoreRuntimeHost({ coreRoot: root, options: { ...options, g3Bindings: adminBindings, sourceAdministrativeGoals: true } }, channel), /Invalid runtime bootstrap/);
  await assert.rejects(startCoreRuntimeHost({ coreRoot: root, options: { ...options, g3Bindings: parentBindings, sourceParentQuestionGoals: true } }, channel), /Invalid runtime bootstrap/);
  await assert.rejects(startCoreRuntimeHost({ coreRoot: root, options: { ...options, g3Bindings: reflectionBindings, sourceReflectionGoals: true } }, channel), /Invalid runtime bootstrap/);
});

test("runtime startup errors expose only bounded operational categories", () => {
  assert.equal(classifyCoreRuntimeStartupError({ code: "database_unavailable", message: "/private/teacher/data" }), "runtime_database_unavailable");
  assert.equal(classifyCoreRuntimeStartupError({ code: "invalid_state" }), "runtime_state_invalid");
  assert.equal(classifyCoreRuntimeStartupError({ code: "writer_admission_unavailable" }), "runtime_writer_unavailable");
  assert.equal(classifyCoreRuntimeStartupError({ code: "layout_mismatch" }), "runtime_root_invalid");
  assert.equal(classifyCoreRuntimeStartupError({ code: "writer_admission_root_mismatch" }), "runtime_root_invalid");
  assert.equal(classifyCoreRuntimeStartupError({ code: "ambient_planning_store_state_invalid" }), "runtime_root_invalid");
  assert.equal(classifyCoreRuntimeStartupError({ code: "unexpected_private_detail" }), "runtime_unavailable");
  assert.equal(classifyCoreRuntimeStartupError(null), "runtime_unavailable");
});

test("runtime host child reports a classified startup failure without private details", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-runtime-host-error-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "scripts"));
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ type: "module" }));
  fs.writeFileSync(path.join(root, "scripts/core_runtime_daemon.mjs"), `
    export async function createCoreRuntimeDaemon() {
      throw Object.assign(new Error("private teacher path: ${root}"), { code: "database_unavailable" });
    }
  `);
  const child = fork(fileURLToPath(new URL("./core-runtime-host.mjs", import.meta.url)), [], { stdio: ["ignore", "ignore", "ignore", "ipc"] });
  const exited = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code) => resolve(code));
  });
  const message = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("runtime host did not report startup failure")), 5_000);
    child.once("message", (value) => { clearTimeout(timer); resolve(value); });
  });
  child.send({ type: "runtime-start", coreRoot: root, options: { dataRoot: root, token: "private-token", supervisorSessionId: "private-session", coreCommit: "a".repeat(40), componentManifestHash: `sha256:${"b".repeat(64)}`, port: 0 } });
  assert.deepEqual(await message, { type: "runtime-error", code: "runtime_database_unavailable" });
  assert.equal(await exited, 1);
});

test("private model IPC correlates results, forwards cancellation and rejects on disconnect", async () => {
  const channel = new EventEmitter(); channel.connected = true;
  const sent = []; channel.send = (value, callback) => { sent.push(value); callback?.(); };
  const host = createParentModelExecutor(channel);
  const controller = new AbortController();
  const request = { deadline_at: new Date(Date.now() + 20000).toISOString(), input: { title: "Synthetic" } };
  const running = host.run(request, { signal: controller.signal });
  const id = sent[0].id;
  assert.deepEqual(sent[0], { type: "model-run", id, request });
  controller.abort();
  assert.deepEqual(sent[1], { type: "model-cancel", id });
  channel.emit("message", { type: "unrelated", id, result: "ignored" });
  channel.emit("message", { type: "model-result", id: "wrong", result: "ignored" });
  channel.emit("message", { type: "model-result", id, result: { ok: false, error_code: "cancelled" } });
  assert.deepEqual(await running, { ok: false, error_code: "cancelled" });
  const disconnected = host.run(request, { signal: new AbortController().signal });
  channel.connected = false; channel.emit("disconnect");
  await assert.rejects(disconnected, { code: "model_unavailable" });
  host.close();
});

test("runtime host leaves G1 Live off without an exact scoped grant and forwards an explicit one", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-runtime-host-ambient-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "scripts"));
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ type: "module" }));
  fs.writeFileSync(path.join(root, "scripts/core_runtime_daemon.mjs"), `
    let received = null;
    export async function createCoreRuntimeDaemon(options) {
      received = options;
      return { async close() {} };
    }
    export function lastOptions() { return received; }
  `);
  fs.writeFileSync(path.join(root, "scripts/core_runtime_isolated_model.mjs"), `
    const runners = new WeakSet();
    export function createIsolatedG1ModelRunner(config) {
      if (config.maxCalls !== 12 || config.timeoutMs !== 300000) throw new Error('unbounded runner');
      const runner = async () => ({}); runner.waitForIdle = async () => {}; runners.add(runner); return runner;
    }
    export const isIsolatedG1ModelRunner = value => runners.has(value);
  `);
  fs.writeFileSync(path.join(root, "scripts/recall_source_support.mjs"), `
    export function createRecallSupportAssessor(options) {
      if (options.maxCalls !== 64 || options.timeoutMs !== 12000) throw new Error('unbounded recall');
      return { assess: options.runModel, waitForIdle: async () => {} };
    }
  `);
  const channel = new EventEmitter();
  channel.connected = true;
  const messages = [];
  channel.send = value => { messages.push(value); if (value.type === "model-config-request") queueMicrotask(() => channel.emit("message", { type: "model-config-result", id: value.id, configuration: syntheticConfiguration() })); };
  const options = { dataRoot: root, token: "token", supervisorSessionId: "session", coreCommit: "a".repeat(40), componentManifestHash: `sha256:${"b".repeat(64)}`, port: 0, ambientPlanning: true };
  const host = await startCoreRuntimeHost({
    coreRoot: root,
    options,
  }, channel);
  const { lastOptions } = await import(path.join(root, "scripts/core_runtime_daemon.mjs"));
  assert.equal(lastOptions().ambientPlanning, true);
  assert.equal(lastOptions().g1Live, undefined);
  assert.equal(lastOptions().g3Live, undefined);
  assert.deepEqual(messages, [], "scope-off must not read credentials or create a model runner");
  await host.close();

  const scope = { classId: "class-7-1", subject: "数学", grantId: "desktop_canary_class_7_math" };
  const scoped = await startCoreRuntimeHost({ coreRoot: root,
    options: { ...options, ownerControlToken: "owner-control-test", ownerMessageRegistration: true, g1Scope: scope } }, channel);
  assert.equal(lastOptions().ownerMessageRegistration, true);
  assert.deepEqual(lastOptions().g1Live.scope, { classId: scope.classId, subject: scope.subject });
  assert.equal(lastOptions().g1Live.grantId, scope.grantId);
  assert.equal(lastOptions().ownerMessageContinuation, true);
  assert.equal(lastOptions().g1Live.durableTeachingPreparation, undefined);
  const { isIsolatedG1ModelRunner } = await import(path.join(root, "scripts/core_runtime_isolated_model.mjs"));
  assert.equal(isIsolatedG1ModelRunner(lastOptions().g1Live.modelRunner), true);
  assert.equal(lastOptions().g1Live.hostExecutor, undefined);
  assert.equal(typeof lastOptions().recallSupport.assess, "function");
  assert.equal(messages.length, 1);
  assert.equal(messages[0].type, "model-config-request");
  assert.equal(lastOptions().g3Live, undefined);
  await scoped.close();
  for (const field of ["durableTeachingPreparation", "durableCalendarAdministration", "g1Live", "g3Live"]) {
    await assert.rejects(startCoreRuntimeHost({ coreRoot: root, options: { ...options, [field]: {} } }, channel), /Invalid runtime bootstrap/);
  }
  await assert.rejects(startCoreRuntimeHost({ coreRoot: root,
    options: { ...options, ambientPlanning: false, g1Scope: scope } }, channel), /Invalid runtime bootstrap/);
  await assert.rejects(startCoreRuntimeHost({ coreRoot: root,
    options: { ...options, ownerMessageRegistration: true } }, channel), /Invalid runtime bootstrap/);
});

function syntheticConfiguration() {
  return { model: { id: "synthetic", name: "Synthetic", provider: "synthetic", api: "openai-completions", baseUrl: "https://example.invalid/v1",
    reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 32000, maxTokens: 4096 },
    apiKey: "synthetic-not-a-secret", maxTokens: 4096, allowLoopback: false };
}

test("private configuration IPC correlates one bounded response and rejects overrides, duplicates, timeout and cancellation", async () => {
  const channel = new EventEmitter(); channel.connected = true;
  const sent = []; channel.send = (value, callback) => { sent.push(value); callback?.(); };
  const host = createParentModelExecutor(channel, { configurationTimeoutMs: 15 });
  assert.equal(typeof host.configuration, "function");
  try {
    const first = host.configuration({ signal: new AbortController().signal });
    assert.deepEqual(Object.keys(sent[0]).sort(), ["id", "type"]);
    channel.emit("message", { type: "model-config-result", id: "unknown", configuration: syntheticConfiguration() });
    channel.emit("message", { type: "model-result", id: sent[0].id, result: syntheticConfiguration() });
    channel.emit("message", { type: "model-config-result", id: sent[0].id, configuration: syntheticConfiguration() });
    assert.deepEqual(await first, syntheticConfiguration());
    channel.emit("message", { type: "model-config-result", id: sent[0].id, configuration: { bad: true } });
    const override = host.configuration({ signal: new AbortController().signal });
    channel.emit("message", { type: "model-config-result", id: sent.at(-1).id, configuration: { ...syntheticConfiguration(), maxCalls: 1000 } });
    await assert.rejects(override, { code: "model_unavailable" });
    const oversized = host.configuration({ signal: new AbortController().signal });
    const config = syntheticConfiguration(); config.model.extra = "x".repeat(40_000);
    channel.emit("message", { type: "model-config-result", id: sent.at(-1).id, configuration: config });
    await assert.rejects(oversized, { code: "model_unavailable" });
    const abort = new AbortController();
    const cancelled = host.configuration({ signal: abort.signal });
    abort.abort();
    await assert.rejects(cancelled, { code: "model_unavailable" });
    assert.equal(sent.at(-1).type, "model-config-cancel");
    await assert.rejects(host.configuration({ signal: new AbortController().signal }), { code: "model_unavailable" });
    assert.equal(sent.at(-1).type, "model-config-cancel");
    const disconnected = host.configuration({ signal: new AbortController().signal });
    channel.connected = false; channel.emit("disconnect");
    await assert.rejects(disconnected, { code: "model_unavailable" });
  } finally { host.close(); }
});

test("unavailable G1 configuration leaves the daemon readable and never falls back to a host executor", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-g1-config-pending-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "scripts"));
  fs.writeFileSync(path.join(root, "package.json"), '{"type":"module"}');
  fs.writeFileSync(path.join(root, "scripts/core_runtime_daemon.mjs"), `
    export async function createCoreRuntimeDaemon(options) {
      if (options.g1Live || options.g3Live) throw new Error('generation must stay off');
      return { readable: true, ownerControlAvailable: Boolean(options.ownerControlToken), async close() {} };
    }
  `);
  const channel = new EventEmitter(); channel.connected = true;
  const sent = []; channel.send = value => { sent.push(value); queueMicrotask(() => channel.emit("message", { type: "model-config-error", id: value.id, code: "model_unavailable" })); };
  const host = await startCoreRuntimeHost({ coreRoot: root, options: { dataRoot: root, token: "test", supervisorSessionId: "test", coreCommit: "a".repeat(40),
    componentManifestHash: `sha256:${"b".repeat(64)}`, port: 0, ambientPlanning: true, ownerControlToken: "owner-test",
    g1Scope: { classId: "class-1", subject: "数学", grantId: "g1-test" } } }, channel);
  assert.equal(host.daemon.readable, true);
  assert.equal(host.daemon.ownerControlAvailable, true);
  assert.deepEqual(sent.map(item => item.type), ["model-config-request"]);
  await host.close();
});

test("G2 bootstrap uses Core's isolated factory and exact grant binding", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-g2-host-unit-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "scripts"));
  fs.writeFileSync(path.join(root, "package.json"), '{"type":"module"}');
  fs.writeFileSync(path.join(root, "scripts/core_runtime_daemon.mjs"), `
    let received;
    export async function createCoreRuntimeDaemon(options) { received = options; return { async close() {} }; }
    export function lastOptions() { return received; }
  `);
  fs.writeFileSync(path.join(root, "scripts/student_followup_model_adapter.mjs"), `
    export function createIsolatedStudentFollowUpModelAdapter(config) {
      if (config.maxCalls !== 4 || config.timeoutMs !== 120000 || config.apiKey !== 'synthetic-key') throw new Error('unbounded G2 model');
      return { isolated: true, waitForIdle: async () => {} };
    }
  `);
  const channel = new EventEmitter(); channel.connected = true;
  const sent = []; channel.send = (value, callback) => {
    sent.push(value); callback?.();
    if (value.type === "model-config-request") queueMicrotask(() => channel.emit("message", {
      type: "model-config-result", id: value.id, configuration: { ...syntheticConfiguration(), apiKey: "synthetic-key" },
    }));
  };
  const options = { dataRoot: root, token: "test", supervisorSessionId: "test", coreCommit: "a".repeat(40),
    componentManifestHash: `sha256:${"b".repeat(64)}`, port: 0, ambientPlanning: true, ownerControlToken: "owner-test",
    g2Scope: { classId: "class-1", subject: "数学", grantId: "g2-test" } };
  const host = await startCoreRuntimeHost({coreRoot:root, options}, channel);
  const {lastOptions} = await import(path.join(root, "scripts/core_runtime_daemon.mjs"));
  try {
    assert.equal(lastOptions().g1Live, undefined);
    assert.equal(lastOptions().g2Live.modelAdapter.isolated, true);
    assert.deepEqual(lastOptions().g2Live.binding, { grantId: "g2-test", classId: "class-1", subject: "数学" });
    assert.equal(lastOptions().g2Live.leaseMs, 120000);
    assert.equal(lastOptions().ownerMessageContinuation, true);
    assert.deepEqual(sent.map(item => item.type), ["model-config-request"]);
  } finally { await host.close(); }
  await assert.rejects(startCoreRuntimeHost({coreRoot:root, options:{...options, ownerControlToken:undefined}}, channel), /Invalid runtime bootstrap/);
});

test("G2 without private model configuration remains inactive", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-g2-unavailable-unit-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "scripts"));
  fs.writeFileSync(path.join(root, "package.json"), '{"type":"module"}');
  fs.writeFileSync(path.join(root, "scripts/core_runtime_daemon.mjs"), `
    let received;
    export async function createCoreRuntimeDaemon(options) { received = options; return { async close() {} }; }
    export function lastOptions() { return received; }
  `);
  const channel = new EventEmitter(); channel.connected = true;
  channel.send = (value, callback) => { callback?.(); queueMicrotask(() => channel.emit("message", { type: "model-config-error", id: value.id })); };
  const host = await startCoreRuntimeHost({ coreRoot: root, options: { dataRoot: root, token: "test", supervisorSessionId: "test",
    coreCommit: "a".repeat(40), componentManifestHash: `sha256:${"b".repeat(64)}`, port: 0, ambientPlanning: true,
    ownerControlToken: "owner-test", g2Scope: { classId: "class-1", subject: "数学", grantId: "g2-test" } } }, channel);
  const { lastOptions } = await import(path.join(root, "scripts/core_runtime_daemon.mjs"));
  assert.equal(lastOptions().g2Live, undefined);
  assert.equal(lastOptions().ownerMessageContinuation, undefined);
  await host.close();
  // L4-B: Non-math teaching subjects (e.g. 语文, 英语, 物理) are accepted; administration / empty / >64 chars stay rejected
  const zhHost = await startCoreRuntimeHost({ coreRoot: root, options: { dataRoot: root, token: "test", supervisorSessionId: "test",
    coreCommit: "a".repeat(40), componentManifestHash: `sha256:${"b".repeat(64)}`, port: 0, ambientPlanning: true,
    ownerControlToken: "owner-test", g2Scope: { classId: "class-1", subject: "语文", grantId: "g2-zh" } } }, channel);
  await zhHost.close();
  for (const badSubject of ["", "  ", "administration", " 语文", "学".repeat(65)]) {
    await assert.rejects(startCoreRuntimeHost({ coreRoot: root, options: { dataRoot: root, token: "test", supervisorSessionId: "test",
      coreCommit: "a".repeat(40), componentManifestHash: `sha256:${"b".repeat(64)}`, port: 0, ambientPlanning: true,
      ownerControlToken: "owner-test", g2Scope: { classId: "class-1", subject: badSubject, grantId: "g2-bad" } } }, channel), /Invalid runtime bootstrap/);
  }
});

test("paired Core accepts only the real isolated G2 adapter brand", { skip: !process.env.EDUPI_CORE_ROOT }, async () => {
  const coreRoot = fs.realpathSync(process.env.EDUPI_CORE_ROOT);
  const { createIsolatedStudentFollowUpModelAdapter, createStudentFollowUpModelAdapter } = await import(pathToFileURL(path.join(coreRoot, "scripts/student_followup_model_adapter.mjs")).href);
  const { validateStudentFollowUpExecutionLiveOptions } = await import(pathToFileURL(path.join(coreRoot, "scripts/student_followup_execution_runtime.mjs")).href);
  const configuration = { ...syntheticConfiguration(), apiKey: "synthetic-key", maxCalls: 4, timeoutMs: 120000 };
  const isolated = createIsolatedStudentFollowUpModelAdapter(configuration);
  assert.equal(validateStudentFollowUpExecutionLiveOptions({ modelAdapter: isolated, binding: { grantId: "g2-test", classId: "class-1", subject: "数学" } }).modelAdapter, isolated);
  const generic = createStudentFollowUpModelAdapter({ runModel: async () => ({ output: "{}" }) });
  assert.throws(() => validateStudentFollowUpExecutionLiveOptions({ modelAdapter: generic }), /invalid G2 live options/);
  await isolated.waitForIdle();
});

test("Main4 admin source combinations activate the real Core processor across cold starts without models", {
  skip: process.platform !== "darwin" || !process.env.EDUPI_CORE_ROOT, timeout: 120_000,
}, async context => {
  const coreRoot = fs.realpathSync(process.env.EDUPI_CORE_ROOT);
  const from = name => import(pathToFileURL(path.join(coreRoot, "scripts", name)).href);
  const { DatabaseSync } = await import("node:sqlite");
  const { prepareCoreRuntimeRoot } = await from("core_runtime_root.mjs");
  const store = await from("core_runtime_store.mjs");
  const admission = await from("core_runtime_writer_admission.mjs");
  const { activateCoreOwnerHistoryV3 } = await from("core_owner_history_v3_store.mjs");
  const { createCoreRuntimeMigrationQuiescenceProof } = await from("core_runtime_migration_quiescence.mjs");
  const { createAmbientAuthorizationStore } = await from("ambient_authorization_store.mjs");
  const protocol = await from("core_runtime_protocol.mjs");
  const coreCommit = execFileSync("git", ["-C", coreRoot, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const ownerControlToken = createHash("sha256").update("r03-v3-persist-isolated-token").digest("base64url");
  const bounded = async (promise, label) => {
    let timer;
    try { return await Promise.race([promise, new Promise((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error(label)), 15_000);
    })]); } finally { clearTimeout(timer); }
  };
  for (const [domain, sourceFlag] of [["lesson_reflection", "sourceReflectionGoals"], ["parent_communication", "sourceParentQuestionGoals"]]) {
    await context.test(domain, async () => {
      const fixture = JSON.parse(execFileSync(process.execPath, ["--disable-warning=ExperimentalWarning",
        path.join(coreRoot, "scripts/test_core_owner_history_v3_persist_plan.mjs"),
        "--create-candidate-publish-root", "desktop-main4-combination", "2", "none"],
      { encoding: "utf8", timeout: 60_000, stdio: ["ignore", "pipe", "pipe"] }));
      const { dataRoot, ownerId } = fixture;
      assert.equal(path.dirname(dataRoot), fs.realpathSync(os.tmpdir()));
      assert.match(path.basename(dataRoot), /^edupi-r03-v3-persist-desktop-main4-combination-/u);
      const environment = { EDUPI_PROJECT_ROOT: dataRoot, EDUPI_DATA_ROOT: dataRoot,
        EDUPI_HOME: path.join(dataRoot, ".edupi"), EDUPI_MEMORY_DIR: path.join(dataRoot, ".edupi/memory"),
        EDUPI_OUTPUT_DIR: path.join(dataRoot, ".edupi/output"), EDUPI_LOCK_DIR: path.join(dataRoot, ".edupi/locks") };
      const previous = new Map(Object.keys(environment).map(key => [key, process.env[key]]));
      Object.assign(process.env, environment);
      let lease;
      try {
        const root = prepareCoreRuntimeRoot(dataRoot);
        assert.equal(root.ok, true);
        lease = await admission.acquireCoreRuntimeWriterAdmissionV2Migration({ root });
        await store.publishCoreOwnerHistoryV3SQLiteCandidate({ root, admissionLease: lease, ownerControlToken });
        await activateCoreOwnerHistoryV3({ root, admissionLease: lease, ownerControlToken });
        await lease.release();
        lease = await admission.acquireCoreRuntimeWriterAdmissionV3Runtime({ root, kind: "daemon", ownerControlToken });
        const authorization = createAmbientAuthorizationStore({ root,
          verifyControl: value => value === ownerControlToken,
          macKey: createHmac("sha256", Buffer.from(ownerControlToken, "base64url"))
            .update(`edupi.owner.authorization.mac-key.v1\0${root.dataRootFingerprint}`).digest() });
        const g3Bindings = ["calendar_administration", domain].map(selected => ({ domain: selected,
          grantId: `isolated-${selected}`, ownerId, scope: { class_id: "isolated-combination-class",
            subject: selected === "calendar_administration" ? "administration" : "math" } }));
        for (const binding of g3Bindings) authorization.control({
          root_ref: root.dataRootFingerprint, expected_owner_id: ownerId, command_id: `create-${binding.domain}`,
          action: "create", grant_id: binding.grantId, expected_version: 0,
          spec: { scope: binding.scope, domains: [binding.domain], actions: ["update"], source_ids: ["synthetic-source"],
            starts_at: new Date(Date.now() - 86_400_000).toISOString(),
            ends_at: new Date(Date.now() + 86_400_000).toISOString(),
            budget: { id: `budget-${binding.domain}`, max_calls: 4 } },
        }, authorization.authorizeControl(ownerControlToken));
        const snapshot = () => {
          const database = new DatabaseSync(root.databasePath, { readOnly: true });
          try {
            const authority = { ...database.prepare("SELECT * FROM authority WHERE singleton=1").get() };
            return { root_ref: root.dataRootFingerprint, fencing_generation: authority.fencing_generation, authority };
          } finally { database.close(); }
        };
        const before = snapshot();
        const proof = createCoreRuntimeMigrationQuiescenceProof({ rootRef: before.root_ref,
          generation: before.fencing_generation, authority: before.authority, admissionLease: lease, checkCurrent: snapshot });
        admission.prepareCoreRuntimeWriterAdmissionV3Transition(lease, proof).commit();
        lease = await admission.acquireCoreRuntimeWriterAdmissionV3Migration({ root });
        assert.equal((await store.migrateCoreRuntimePlanningV4({ root, admissionLease: lease, ownerControlToken })).schema_version, 4);
        await lease.release(); lease = null;
        let generation = before.fencing_generation;
        for (let boot = 0; boot < 2; boot++) {
          const token = randomBytes(32).toString("base64url");
          const messages = [];
          const child = fork(fileURLToPath(new URL("./core-runtime-host.mjs", import.meta.url)), [], {
            execArgv: ["--disable-warning=ExperimentalWarning"], stdio: ["ignore", "ignore", "ignore", "ipc"],
            env: { PATH: process.env.PATH, LANG: "C.UTF-8", TZ: "Asia/Shanghai",
              ...environment, EDUPI_DESKTOP_ISOLATED_CANARY: "1" },
          });
          const exited = new Promise(resolve => child.once("exit", code => resolve(code)));
          const ready = new Promise((resolve, reject) => {
            child.once("error", reject);
            child.on("message", value => {
              messages.push(value.type);
              if (value.type === "runtime-ready") resolve(value);
              if (value.type === "runtime-error") reject(new Error(value.code));
              if (value.type.startsWith("model-")) reject(new Error("source startup requested a model"));
            });
          });
          try {
            child.send({ type: "runtime-start", coreRoot, options: { dataRoot, token, ownerControlToken,
              coreCommit, componentManifestHash: protocol.CORE_RUNTIME_SCHEMA_HASH, supervisorSessionId: `combination-${boot}`,
              port: 0, ambientPlanning: true, ownerMessageRegistration: true, g3Bindings,
              sourceAdministrativeGoals: true, [sourceFlag]: true } });
            const metadata = await bounded(ready, "Main4 combination startup timed out");
            const response = await fetch(metadata.endpoint, { method: "POST", signal: AbortSignal.timeout(5000),
              headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
              body: JSON.stringify({ protocol: protocol.CORE_RUNTIME_PROTOCOL,
                protocol_version: protocol.CORE_RUNTIME_PROTOCOL_VERSION, schema_hash: protocol.CORE_RUNTIME_SCHEMA_HASH,
                request_id: `health-${domain}-${boot}`, operation: "health", payload: null }) });
            const health = await response.json();
            assert.equal(health.ok, true);
            assert.equal(health.result.capabilities.g3_processor, "active");
            assert.equal(health.result.capabilities.ambient_planning, "active");
            assert.ok(health.result.fencing_generation > generation);
            generation = health.result.fencing_generation;
            child.send({ type: "runtime-stop" });
            assert.equal(await bounded(exited, "Main4 combination shutdown timed out"), 0);
            assert.deepEqual(messages, ["runtime-ready"]);
          } finally {
            if (child.exitCode === null) child.kill("SIGKILL");
            await exited;
          }
        }
      } finally {
        if (lease?.status === "held") await lease.release();
        for (const [key, value] of previous) {
          if (value === undefined) delete process.env[key]; else process.env[key] = value;
        }
        fs.rmSync(dataRoot, { recursive: true, force: true });
      }
    });
  }
});

test("real Core host uses private configuration for default Durable math, preserves reserves on restart and reaps on disconnect", { skip: !process.env.EDUPI_CORE_ROOT, timeout: 60_000 }, async () => {
  const coreRoot = fs.realpathSync(process.env.EDUPI_CORE_ROOT);
  const coreCommit = execFileSync("git", ["-C", coreRoot, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const from = name => import(pathToFileURL(path.join(coreRoot, "scripts", name)).href);
  const { createG1TeachingRehearsalRoot, createG1TeachingRehearsalTokens, createG1TeachingLoopbackProvider, launchG1TeachingRehearsal } = await from("g1_teaching_rehearsal_support.mjs");
  const protocol = await from("core_runtime_protocol.mjs");
  const { prepareCoreRuntimeRoot } = await from("core_runtime_root.mjs");
  const { createRuntimeModelHost, attachRuntimeModelHost } = await createJiti(import.meta.url).import("../lib/edupi-runtime-model-host.ts");
  const root = createG1TeachingRehearsalRoot({ prefix: "edupi-desktop-durable-host-" });
  const tokens = createG1TeachingRehearsalTokens();
  let hold = false, current, seed;
  const provider = await createG1TeachingLoopbackProvider({ onRequest(record) { if (!hold || record.phase === "plan") record.reply(); } });
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const until = async (predicate, label) => {
    const deadline = Date.now() + 20_000;
    while (!predicate()) { if (Date.now() >= deadline) throw new Error(label); await pause(25); }
  };
  const bounded = async (promise, label, ms = 20_000) => {
    let timer;
    try { return await Promise.race([promise, new Promise((_resolve, reject) => { timer = setTimeout(() => reject(new Error(label)), ms); })]); }
    finally { clearTimeout(timer); }
  };
  const snapshot = async (classId = "durable-703") => {
    seed = await launchG1TeachingRehearsal({ root, ...tokens, options: { disabled: true, baseUrl: provider.baseUrl, budget: 6, classId } });
    const value = await seed.rpc("snapshot"); await seed.close(); seed = null; return value;
  };
  let requestId = 0;
  async function launch(agentDir, scope = { classId: "durable-703", subject: "math", grantId: "durable-g1-grant" }) {
    const child = fork(fileURLToPath(new URL("./core-runtime-host.mjs", import.meta.url)), [], {
      execArgv: ["--disable-warning=ExperimentalWarning"], stdio: ["ignore", "ignore", "ignore", "ipc"],
      env: { PATH: process.env.PATH, LANG: "C.UTF-8", TZ: "Asia/Shanghai", EDUPI_PROJECT_ROOT: root, EDUPI_DATA_ROOT: root,
        EDUPI_HOME: path.join(root, ".edupi"), EDUPI_MEMORY_DIR: path.join(root, ".edupi/memory"),
        EDUPI_OUTPUT_DIR: path.join(root, ".edupi/output"), EDUPI_LOCK_DIR: path.join(root, ".edupi/locks") },
    });
    const exited = new Promise(resolve => child.once("exit", (code, signal) => resolve({ code, signal })));
    const broker = attachRuntimeModelHost(child, createRuntimeModelHost({ coreRoot, projectRoot: root, agentDir }));
    const ready = new Promise((resolve, reject) => child.on("message", value => {
      if (value.type === "runtime-ready") resolve(value);
      if (value.type === "runtime-error") reject(new Error(value.code));
    }));
    child.send({ type: "runtime-start", coreRoot, options: { dataRoot: root, token: tokens.token, ownerControlToken: tokens.ownerToken,
      supervisorSessionId: "desktop-durable-test", coreCommit, componentManifestHash: protocol.CORE_RUNTIME_SCHEMA_HASH,
      port: 0, ambientPlanning: true, g1Scope: scope } });
    let metadata;
    try { metadata = await bounded(ready, "private Core host startup"); }
    catch (error) { child.kill("SIGKILL"); await exited; await broker.close(); throw error; }
    const call = async (operation, payload) => {
      const response = await fetch(metadata.endpoint, { method: "POST", signal: AbortSignal.timeout(5000),
        headers: { "content-type": "application/json", authorization: `Bearer ${tokens.token}`, "x-edupi-owner-control": tokens.ownerToken },
        body: JSON.stringify({ protocol: protocol.CORE_RUNTIME_PROTOCOL, protocol_version: protocol.CORE_RUNTIME_PROTOCOL_VERSION,
          schema_hash: protocol.CORE_RUNTIME_SCHEMA_HASH, request_id: `desktop-durable-${++requestId}`, operation, payload }) });
      return response.json();
    };
    return { child, metadata, call, exited, async close(disconnect = false) {
      if (child.connected) { if (disconnect) child.disconnect(); else child.send({ type: "runtime-stop" }); }
      try { assert.equal((await bounded(exited, "Core host reaped", 8000)).code, 0); }
      finally { child.kill("SIGKILL"); await exited; await broker.close(); }
    } };
  }
  try {
    const initial = await snapshot();
    const agentDir = path.join(root, "agent"); fs.mkdirSync(agentDir);
    current = await launch(agentDir);
    assert.equal(current.metadata.coreCommit, coreCommit);
    assert.equal((await current.call("health", null)).ok, true, "missing credentials must preserve Core reads");
    assert.equal(provider.requests.length, 0);
    await current.close(); current = null;
    fs.writeFileSync(path.join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "synthetic", defaultModel: "synthetic" }));
    fs.writeFileSync(path.join(agentDir, "auth.json"), JSON.stringify({ synthetic: { type: "api_key", key: "synthetic-not-a-real-key" } }));
    fs.writeFileSync(path.join(agentDir, "models.json"), JSON.stringify({ providers: { synthetic: { baseUrl: provider.baseUrl, api: "openai-completions",
      models: [{ id: "synthetic", name: "Synthetic", reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 32000, maxTokens: 4096 }] } } }));
    const runtimeDirectory = prepareCoreRuntimeRoot(root).runtimeDirectory;
    const executions = () => {
      try { return JSON.parse(fs.readFileSync(path.join(root, ".edupi/output/calendar_work_execution_state.json"), "utf8")).executions; }
      catch (error) { if (error.code === "ENOENT") return []; throw error; }
    };
    current = await launch(agentDir);
    assert.equal(JSON.stringify(current.metadata).includes("synthetic-not-a-real-key"), false);
    const started = await current.call("prepare_task", { task_id: "durable-task-a", expected_revision: initial.candidates.find(item => item.task_id === "durable-task-a").revision });
    assert.equal(started.ok, true);
    await until(() => executions().some(item => item.task_id === "durable-task-a" && item.status === "draft_ready"), "default Durable completion");
    assert.deepEqual(provider.requests.map(item => item.phase), ["plan", "draft"]);
    assert.equal(executions().find(item => item.task_id === "durable-task-a").artifacts.length, 4);
    assert.equal(fs.existsSync(path.join(runtimeDirectory, "teaching-preparation-durable-v1.sqlite")), true);
    const denied = await current.call("model-config-request", { baseUrl: "https://caller.invalid", maxCalls: 999 });
    assert.notEqual(denied.ok, true);
    assert.equal(JSON.stringify(denied).includes("synthetic-not-a-real-key"), false);
    await current.close(); current = null;
    const completed = await snapshot();
    assert.equal(completed.budget[0].used_calls, 2);
    assert.equal(completed.grants.find(item => item.id === "durable-g1-grant").budget.max_calls, 6);
    current = await launch(agentDir);
    const replayed = await current.call("prepare_task", { task_id: "durable-task-a", expected_revision: completed.candidates.find(item => item.task_id === "durable-task-a").revision });
    assert.equal(replayed.ok, true);
    assert.equal(replayed.result.replayed, true);
    assert.equal(provider.requests.length, 2, "fresh runner cannot reset completed work or Core's signed reserves");
    hold = true;
    const runningB = await current.call("prepare_task", { task_id: "durable-task-b", expected_revision: completed.candidates.find(item => item.task_id === "durable-task-b").revision });
    assert.equal(runningB.ok, true);
    await until(() => provider.requests.length >= 4, "held worker draft");
    const cancelled = provider.requests.at(-1);
    assert.equal((await current.call("cancel_preparation", { event_id: runningB.result.event_id })).ok, true);
    assert.equal(cancelled.closed, true, "teacher cancellation must reap the real Core model worker before returning");
    await current.close(); current = null;
    const anotherScope = await snapshot("durable-704");
    current = await launch(agentDir, { classId: "durable-704", subject: "math", grantId: "durable-g1-other" });
    assert.equal((await current.call("prepare_task", { task_id: "durable-task-c", expected_revision: anotherScope.candidates.find(item => item.task_id === "durable-task-c").revision })).ok, true);
    await until(() => provider.requests.length >= 6, "another scoped worker draft");
    const held = provider.requests.at(-1);
    await current.close(true); current = null;
    assert.equal(held.closed, true, "disconnect must close the real provider socket before the 300s model deadline");
    const closed = await snapshot();
    assert.equal(closed.budget.find(item => item.grant_id === "durable-g1-grant").used_calls, 4, "cancelled attempts remain reserved across restart");
    assert.equal(closed.budget.find(item => item.grant_id === "durable-g1-other").used_calls, 2, "disconnected attempts remain reserved under their exact grant");
    assert.deepEqual(provider.errors, []);
    assert.equal(fs.existsSync(path.join(agentDir, "sessions")), false);
  } finally {
    if (current) try { await current.close(); } catch { current.child.kill("SIGKILL"); }
    if (seed) try { await seed.close(); } catch { seed.process.kill("SIGKILL"); await seed.exited; }
    await provider.close(); fs.rmSync(root, { recursive: true, force: true });
  }
});
