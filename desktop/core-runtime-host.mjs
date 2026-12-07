import { randomUUID } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { boundedPrivateData, privateDataKeys, validatePrivateModelConfiguration, validatePrivateRecallModelConfiguration, MAX_PRIVATE_MODEL_CONFIG_BYTES,
  G1_MODEL_MAX_CALLS, G1_MODEL_TIMEOUT_MS, RECALL_MODEL_MAX_CALLS, RECALL_MODEL_TIMEOUT_MS } from "./core-runtime-model-config.mjs";

const STARTUP_ERROR_CODES = Object.freeze({
  database_unavailable: "runtime_database_unavailable",
  runtime_store_unavailable: "runtime_database_unavailable",
  runtime_store_busy: "runtime_writer_unavailable",
  authority_unavailable: "runtime_writer_unavailable",
  writer_admission_unavailable: "runtime_writer_unavailable",
  schema_mismatch: "runtime_state_invalid",
  root_fingerprint_mismatch: "runtime_state_invalid",
  invalid_state: "runtime_state_invalid",
  unsupported_root: "runtime_root_invalid",
  native_attestation_required: "runtime_root_invalid",
  invalid_root: "runtime_root_invalid",
  runtime_path_invalid: "runtime_root_invalid",
  layout_mismatch: "runtime_root_invalid",
  writer_admission_root_mismatch: "runtime_root_invalid",
  writer_admission_path_invalid: "runtime_root_invalid",
  ambient_planning_store_state_invalid: "runtime_root_invalid",
});

export function classifyCoreRuntimeStartupError(error) {
  const code = typeof error?.code === "string" ? error.code : "";
  return STARTUP_ERROR_CODES[code] || (code.startsWith("writer_admission_") ? "runtime_writer_unavailable" : "runtime_unavailable");
}

export function createParentModelExecutor(channel = process, { configurationTimeoutMs = 6000 } = {}) {
  const pending = new Map();
  let closed = false;
  const error = () => Object.assign(new Error("Model host unavailable."), { code: "model_unavailable" });
  const message = value => {
    if (!value || !["model-result", "model-error", "model-config-result", "model-config-error"].includes(value.type)) return;
    const item = pending.get(value.id);
    if (!item) return;
    if ((item.kind === "configuration") !== value.type.startsWith("model-config-")) return;
    pending.delete(value.id); item.cleanup();
    try {
      if (value.type === "model-config-result") {
        if (!privateDataKeys(value, ["type", "id", "configuration"]) || !boundedPrivateData(value, MAX_PRIVATE_MODEL_CONFIG_BYTES + 256)) throw error();
        item.resolve(validatePrivateModelConfiguration(value.configuration));
      } else if (value.type === "model-result" && boundedPrivateData(value.result, 2 * 1024 * 1024 + 4096)) item.resolve(value.result);
      else item.reject(error());
    } catch { item.reject(error()); }
  };
  const close = () => {
    closed = true; channel.off("message", message);
    for (const [id, item] of pending) { if (channel.connected) channel.send({ type: item.kind === "configuration" ? "model-config-cancel" : "model-cancel", id }, () => {}); item.cleanup(); item.reject(error()); }
    pending.clear();
  };
  channel.on("message", message);
  channel.once("disconnect", close);
  return {
    configuration({ signal }) {
      if (closed || !channel.connected || signal.aborted || pending.size >= 2) return Promise.reject(error());
      const id = randomUUID();
      return new Promise((resolve, reject) => {
        const cancel = () => {
          if (!pending.has(id)) return;
          if (channel.connected) channel.send({ type: "model-config-cancel", id }, () => {});
          pending.delete(id); cleanup(); reject(error());
        };
        const timer = setTimeout(cancel, Math.max(1, Math.min(6000, configurationTimeoutMs)));
        const cleanup = () => { clearTimeout(timer); signal.removeEventListener("abort", cancel); };
        pending.set(id, { kind: "configuration", resolve, reject, cleanup });
        signal.addEventListener("abort", cancel, { once: true });
        channel.send({ type: "model-config-request", id }, sendError => { if (sendError) { pending.delete(id); cleanup(); reject(error()); } });
        if (signal.aborted) cancel();
      });
    },
    run(request, { signal, retainUntilSettled = false }) {
      if (closed || !channel.connected || signal.aborted || pending.size >= 2 || !boundedPrivateData(request, 100_000)) return Promise.reject(error());
      const id = randomUUID();
      return new Promise((resolve, reject) => {
        const cancel = () => { if (channel.connected) channel.send({ type: "model-cancel", id }, () => {}); };
        const timer = setTimeout(() => {
          cancel();
          // A response deadline cannot release an unfinished answer assessor.
          // The broker reports actual completion, or disconnects after draining.
          if (!retainUntilSettled) { pending.delete(id); cleanup(); reject(error()); }
        }, Math.max(1, Math.min(305000, Date.parse(request.deadline_at) - Date.now() + 5000)));
        const cleanup = () => { clearTimeout(timer); signal.removeEventListener("abort", cancel); };
        pending.set(id, { kind: "run", resolve, reject, cleanup });
        signal.addEventListener("abort", cancel, { once: true });
        channel.send({ type: "model-run", id, request }, sendError => { if (sendError) { pending.delete(id); cleanup(); reject(error()); } });
        if (signal.aborted) cancel();
      });
    },
    close,
  };
}

function validScope(scope) {
  return scope && typeof scope === "object" && !Array.isArray(scope)
    && Object.keys(scope).length === 3 && ["classId", "subject", "grantId"].every(key => Object.hasOwn(scope, key))
    && /^[A-Za-z0-9][A-Za-z0-9._:@/+~=-]{0,159}$/u.test(scope.classId)
    && typeof scope.subject === "string" && scope.subject.trim() === scope.subject
    && scope.subject.length > 0 && scope.subject.length <= 128 && !/[\u0000-\u001f\u007f]/u.test(scope.subject)
    && /^[A-Za-z0-9][A-Za-z0-9._:@/+~=-]{0,159}$/u.test(scope.grantId);
}

function snapshotG3Bindings(bindings) {
  const fail = () => { throw new Error("Invalid runtime bootstrap."); };
  const ownData = (value, keys, optional = []) => {
    if (!value || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) fail();
    const actual = Reflect.ownKeys(value);
    if (actual.some(key => typeof key !== "string" || ![...keys, ...optional].includes(key)) || keys.some(key => !actual.includes(key))
      || actual.some(key => { const descriptor = Object.getOwnPropertyDescriptor(value, key); return !descriptor?.enumerable || !Object.hasOwn(descriptor, "value"); })) fail();
  };
  if (process.platform !== "darwin" || process.env.EDUPI_DESKTOP_ISOLATED_CANARY !== "1"
    || !Array.isArray(bindings) || Object.getPrototypeOf(bindings) !== Array.prototype
    || bindings.length < 1 || bindings.length > 3 || Reflect.ownKeys(bindings).length !== bindings.length + 1) fail();
  const id = value => typeof value === "string" && /^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,127}$/u.test(value);
  const seen = new Set(), snapshot = [];
  for (let index = 0; index < bindings.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(bindings, index);
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor, "value")) fail();
    const binding = descriptor.value;
    ownData(binding, ["domain", "grantId", "scope"], ["ownerId"]);
    ownData(binding.scope, ["class_id", "subject"]);
    if (!["calendar_administration", "lesson_reflection", "parent_communication"].includes(binding.domain)
      || !id(binding.grantId) || !id(binding.scope.class_id) || Object.hasOwn(binding, "ownerId") && !id(binding.ownerId)
      || typeof binding.scope.subject !== "string" || !binding.scope.subject.trim() || binding.scope.subject.length > 128
      || binding.scope.subject.trim() !== binding.scope.subject || /[\u0000-\u001f\u007f]/u.test(binding.scope.subject)) fail();
    if (seen.has(binding.domain)) fail();
    seen.add(binding.domain);
    snapshot.push(Object.freeze({ domain: binding.domain, grantId: binding.grantId,
      scope: Object.freeze({ class_id: binding.scope.class_id, subject: binding.scope.subject }),
      ...(Object.hasOwn(binding, "ownerId") ? { ownerId: binding.ownerId } : {}) }));
  }
  return Object.freeze(snapshot);
}

function snapshotTeacherTemplates(value) {
  const fail = () => { throw new Error("Invalid runtime bootstrap."); };
  const ownData = (input, required) => {
    if (!input || typeof input !== "object" || Array.isArray(input)
      || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) fail();
    const keys = Reflect.ownKeys(input);
    if (keys.length !== required.length || keys.some(key => !required.includes(key)
      || !Object.getOwnPropertyDescriptor(input, key)?.enumerable
      || !Object.hasOwn(Object.getOwnPropertyDescriptor(input, key), "value"))) fail();
  };
  ownData(value, ["ownerId", "grantId", "scope", "templateIds"]);
  ownData(value.scope, ["class_id", "subject"]);
  const id = input => typeof input === "string" && /^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,127}$/u.test(input);
  if (!id(value.ownerId) || !id(value.grantId) || !id(value.scope.class_id)
    || typeof value.scope.subject !== "string" || !value.scope.subject || value.scope.subject.length > 128
    || value.scope.subject.trim() !== value.scope.subject || /[\u0000-\u001f\u007f]/u.test(value.scope.subject)) fail();
  const ids = value.templateIds, selected = [];
  if (!Array.isArray(ids) || Object.getPrototypeOf(ids) !== Array.prototype || ids.length < 1 || ids.length > 40
    || Reflect.ownKeys(ids).length !== ids.length + 1) fail();
  for (let index = 0; index < ids.length; index++) {
    const slot = Object.getOwnPropertyDescriptor(ids, index);
    if (!slot?.enumerable || !Object.hasOwn(slot, "value") || typeof slot.value !== "string"
      || !/^[A-Za-z0-9][A-Za-z0-9._:@/+~=-]{0,159}$/u.test(slot.value) || selected.includes(slot.value)) fail();
    selected.push(slot.value);
  }
  return Object.freeze({ ownerId: value.ownerId, grantId: value.grantId,
    scope: Object.freeze({ class_id: value.scope.class_id, subject: value.scope.subject }),
    templateIds: Object.freeze(selected) });
}

async function usesPlanningV2(coreRoot, dataRoot) {
  const planning = await import(pathToFileURL(path.join(coreRoot, "scripts/ambient_planning_store.mjs")).href);
  if (typeof planning.readAmbientPlanningMigrationFile !== "function") return false;
  const { prepareCoreRuntimeRoot } = await import(pathToFileURL(path.join(coreRoot, "scripts/core_runtime_root.mjs")).href);
  const root = prepareCoreRuntimeRoot(dataRoot);
  if (!root.ok) throw Object.assign(new Error("Invalid runtime root."), { code: root.code });
  const source = planning.readAmbientPlanningMigrationFile({ root, fileName: planning.AMBIENT_PLANNING_STORE_FILE });
  if (!source || JSON.parse(source.bytes.toString("utf8")).storage_version !== 2) return false;
  planning.readAmbientPlanningV1Tombstone({ root });
  return true;
}

function validEnabledToggle(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return false;
  const keys = Reflect.ownKeys(value);
  return keys.length === 1 && keys[0] === "enabled" && typeof value.enabled === "boolean";
}

function validL5WorkspaceOption(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return false;
  const keys = Reflect.ownKeys(value);
  if (!keys.includes("enabled") || typeof value.enabled !== "boolean") return false;
  if (keys.some(key => key !== "enabled" && key !== "attentionPolicy")) return false;
  if (value.attentionPolicy !== undefined) {
    const policy = value.attentionPolicy;
    if (!policy || typeof policy !== "object" || Array.isArray(policy)
      || ![Object.prototype, null].includes(Object.getPrototypeOf(policy))) return false;
    const allowed = new Set(["maxSurfaceNowPerDay", "quietHoursStart", "quietHoursEnd", "timezoneOffsetMinutes"]);
    for (const key of Reflect.ownKeys(policy)) {
      if (typeof key !== "string" || !allowed.has(key) || !Number.isInteger(policy[key])) return false;
    }
  }
  return true;
}

export async function startCoreRuntimeHost({ coreRoot, options }, channel = process) {
  const hasModelScope = options?.g1Scope !== undefined || options?.g2Scope !== undefined;
  if (!options || Object.keys(options).some(key => !["dataRoot", "token", "supervisorSessionId", "coreCommit", "componentManifestHash", "port", "ambientPlanning", "ownerControlToken", "ownerMessageRegistration", "g1Scope", "g2Scope", "g3Bindings", "teacherTemplates", "sourceAdministrativeGoals", "sourceParentQuestionGoals", "sourceReflectionGoals", "recallAnswers", "autonomousProfileMode", "webIntel", "l5Workspace", "rsiEngine"].includes(key))
    || (options.ambientPlanning !== undefined && typeof options.ambientPlanning !== "boolean")
    || (options.autonomousProfileMode !== undefined && !["declarative_profile", "legacy_explicit"].includes(options.autonomousProfileMode))
    || (options.webIntel !== undefined && !validEnabledToggle(options.webIntel))
    || (options.l5Workspace !== undefined && !validL5WorkspaceOption(options.l5Workspace))
    || (options.rsiEngine !== undefined && !validEnabledToggle(options.rsiEngine))
    || (options.ownerMessageRegistration !== undefined && (options.ownerMessageRegistration !== true
      || options.ambientPlanning !== true || typeof options.ownerControlToken !== "string"))
    || (options.sourceAdministrativeGoals !== undefined && options.sourceAdministrativeGoals !== true)
    || (options.sourceParentQuestionGoals !== undefined && (options.sourceParentQuestionGoals !== true || options.ownerMessageRegistration !== true))
    || (options.sourceReflectionGoals !== undefined && (options.sourceReflectionGoals !== true || options.ownerMessageRegistration !== true))
    || (options.recallAnswers !== undefined && (options.recallAnswers !== true || options.ambientPlanning !== true
      || options.ownerMessageRegistration !== true || typeof options.ownerControlToken !== "string" || !options.ownerControlToken.trim()))
    || (hasModelScope || options.g3Bindings !== undefined || options.teacherTemplates !== undefined)
      && (options.ambientPlanning !== true || typeof options.ownerControlToken !== "string" || !options.ownerControlToken.trim())
    || options.g1Scope !== undefined && !validScope(options.g1Scope)
    || options.g2Scope !== undefined && (!validScope(options.g2Scope) || options.g2Scope.subject.length > 64 || options.g2Scope.subject === "administration")) throw new Error("Invalid runtime bootstrap.");
  const g3Bindings = options.g3Bindings === undefined ? null : snapshotG3Bindings(options.g3Bindings);
  const teacherTemplates = options.teacherTemplates === undefined ? null : snapshotTeacherTemplates(options.teacherTemplates);
  if (options.sourceAdministrativeGoals === true && !g3Bindings?.some(binding => binding.domain === "calendar_administration"
    && binding.scope.subject === "administration" && binding.ownerId)) throw new Error("Invalid runtime bootstrap.");
  if (options.sourceParentQuestionGoals === true && g3Bindings?.filter(binding => binding.domain === "parent_communication" && binding.ownerId).length !== 1) throw new Error("Invalid runtime bootstrap.");
  if (options.sourceReflectionGoals === true && g3Bindings?.filter(binding => binding.domain === "lesson_reflection" && binding.ownerId).length !== 1) throw new Error("Invalid runtime bootstrap.");
  const hostExecutor = hasModelScope || options.ownerMessageRegistration ? createParentModelExecutor(channel) : null;
  try {
    const { createCoreRuntimeDaemon } = await import(pathToFileURL(path.join(coreRoot, "scripts/core_runtime_daemon.mjs")).href);
    const sourcePlanningV2 = (options.sourceAdministrativeGoals === true || options.sourceParentQuestionGoals === true
      || options.sourceReflectionGoals === true) && await usesPlanningV2(coreRoot, options.dataRoot);
    const { g1Scope, g2Scope, ...daemonOptions } = options;
    delete daemonOptions.g3Bindings;
    delete daemonOptions.teacherTemplates;
    delete daemonOptions.sourceAdministrativeGoals;
    delete daemonOptions.sourceParentQuestionGoals;
    delete daemonOptions.sourceReflectionGoals;
    delete daemonOptions.recallAnswers;
    let recallSupport;
    let recallAnswers;
    if (options.recallAnswers === true) {
      try {
        validatePrivateRecallModelConfiguration(await hostExecutor.configuration({ signal: new AbortController().signal }),
          { allowLoopback: process.env.EDUPI_DESKTOP_ISOLATED_CANARY === "1" });
        const { createRecallFacetAnswerAssessor } = await import(pathToFileURL(path.join(coreRoot, "scripts/recall_facet_answer_assessor.mjs")).href);
        recallAnswers = createRecallFacetAnswerAssessor({ maxCalls: RECALL_MODEL_MAX_CALLS, timeoutMs: RECALL_MODEL_TIMEOUT_MS,
          runModel: ({ prompt, signal }) => hostExecutor.run({ model_kind: "recall_answer", prompt,
            deadline_at: new Date(Date.now() + RECALL_MODEL_TIMEOUT_MS).toISOString() }, { signal, retainUntilSettled: true }) });
      } catch {
        // An incomplete private Live profile cannot advertise answer support.
      }
      if (!channel.connected) throw Object.assign(new Error("Model host unavailable."), { code: "model_unavailable" });
    }
    if (options.ownerMessageRegistration) {
      const { createRecallSupportAssessor } = await import(pathToFileURL(path.join(coreRoot, "scripts/recall_source_support.mjs")).href);
      // Core filters the exact captured turn before invoking this assessor.
      // No configuration or model is read until a query actually needs it.
      recallSupport = createRecallSupportAssessor({ maxCalls: RECALL_MODEL_MAX_CALLS, timeoutMs: RECALL_MODEL_TIMEOUT_MS,
        runModel: ({ prompt, signal }) => hostExecutor.run({ model_kind: "memory_recall", prompt,
            deadline_at: new Date(Date.now() + RECALL_MODEL_TIMEOUT_MS).toISOString() },
        { signal, retainUntilSettled: Boolean(recallAnswers) }) });
    }
    let g1Runner;
    if (g1Scope) {
      try {
        const configuration = await hostExecutor.configuration({ signal: new AbortController().signal });
        const { createIsolatedG1ModelRunner } = await import(pathToFileURL(path.join(coreRoot, "scripts/core_runtime_isolated_model.mjs")).href);
        // This exact factory/function belongs to the actual Core process's brand
        // registry. Core owns Durable selection, claims and persistent reserves.
        g1Runner = createIsolatedG1ModelRunner({ ...configuration, maxCalls: G1_MODEL_MAX_CALLS, timeoutMs: G1_MODEL_TIMEOUT_MS });
      } catch {
        // Missing/unsupported configuration leaves generation inactive, while
        // Core read-only health and owner revoke/cancel remain available.
      }
      if (!channel.connected) throw Object.assign(new Error("Model host unavailable."), { code: "model_unavailable" });
    }
    let g2Live;
    if (g2Scope) {
      try {
        const configuration = await hostExecutor.configuration({ signal: new AbortController().signal });
        const { createIsolatedStudentFollowUpModelAdapter } = await import(pathToFileURL(path.join(coreRoot, "scripts/student_followup_model_adapter.mjs")).href);
        // The factory and isolated worker must come from this exact Core
        // process: the Live validator rejects generic or copied adapters.
        g2Live = { modelAdapter: createIsolatedStudentFollowUpModelAdapter({ ...configuration, maxCalls: 4, timeoutMs: 120000 }),
          leaseMs: 120000, binding: { grantId: g2Scope.grantId, classId: g2Scope.classId, subject: g2Scope.subject } };
      } catch {
        // No supported private model keeps G2 inactive. Core reads and
        // revocation remain available without a permissive fallback.
      }
      if (!channel.connected) throw Object.assign(new Error("Model host unavailable."), { code: "model_unavailable" });
    }
    const daemon = await createCoreRuntimeDaemon({ ...daemonOptions,
      ...(recallSupport ? { recallSupport } : {}),
      ...(recallAnswers ? { recallAnswers } : {}),
      ...(g1Runner || g2Live || g3Bindings ? { ownerMessageContinuation: true } : {}),
      ...(g3Bindings || teacherTemplates ? { g3Live: Object.freeze({ allowedBindings: g3Bindings ?? Object.freeze([]),
        ...(g3Bindings && !sourcePlanningV2 ? { durableCalendarAdministration: g3Bindings.some(binding => binding.domain === "calendar_administration") } : {}),
        ...(options.sourceAdministrativeGoals === true ? { sourceAdministrativeGoals: true } : {}),
        ...(options.sourceParentQuestionGoals === true ? { sourceParentQuestionGoals: true } : {}),
        ...(options.sourceReflectionGoals === true ? { sourceReflectionGoals: true } : {}),
        ...(teacherTemplates ? { teacherTemplates } : {}) }) } : {}),
      ...(g2Live ? { g2Live } : {}),
      ...(g1Runner ? { g1Live: { modelRunner: g1Runner, leaseMs: 300000,
        scope: { classId: g1Scope.classId, subject: g1Scope.subject }, grantId: g1Scope.grantId } } : {}) });
    let closing;
    return { daemon, recallAnswersActive: Boolean(recallAnswers), close() {
      return closing ||= (async () => {
        if (!recallAnswers) hostExecutor?.close();
        try { await daemon.close(); } finally {
          try { await Promise.all([g1Runner?.waitForIdle(), g2Live?.modelAdapter.waitForIdle(),
            recallSupport?.waitForIdle(), recallAnswers?.waitForIdle()]); }
          finally { hostExecutor?.close(); }
        }
      })();
    } };
  } catch (error) { hostExecutor?.close(); throw error; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  let started = false;
  let startup;
  let closing = false;
  const stop = async () => {
    if (closing) return;
    closing = true;
    try { const host = await startup; await host?.close(); process.exit(0); } catch { process.exit(1); }
  };
  process.once("disconnect", () => { void stop(); });
  process.once("SIGTERM", () => { void stop(); });
  process.once("SIGINT", () => { void stop(); });
  const startupTimer = setTimeout(() => { void stop(); }, 10000);
  process.on("message", value => {
    if (value?.type === "runtime-stop") { void stop(); return; }
    if (value?.type !== "runtime-start" || started || closing) return;
    started = true; clearTimeout(startupTimer);
    startup = startCoreRuntimeHost(value);
    void startup.then(({ daemon, recallAnswersActive }) => {
      if (!process.connected || closing) return;
      const { endpoint, host, port, protocol, protocolVersion, contractVersion, schemaHash, supervisorSessionId, instanceNonce, coreCommit, componentManifestHash, dataRootFingerprint, fencingGeneration } = daemon;
      process.send({ type: "runtime-ready", endpoint, host, port, protocolVersion, protocol, contractVersion, schemaHash, supervisorSessionId, instanceNonce, coreCommit, componentManifestHash, dataRootFingerprint, fencingGeneration, recallAnswersActive });
    }, error => { if (process.connected) process.send({ type: "runtime-error", code: classifyCoreRuntimeStartupError(error) }, () => process.exit(1)); else process.exit(1); });
  });
}
