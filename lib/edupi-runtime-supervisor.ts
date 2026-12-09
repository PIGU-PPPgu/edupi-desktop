import { fork } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { validateContainedRegularFile, type ResolvedEduPiCore, type ResolvedEduPiDataRoot } from "./edupi-core-root";
import { attachRuntimeModelHost, createRuntimeModelHost } from "./edupi-runtime-model-host";
import { loadRuntimeOwnerControlToken } from "./edupi-owner-control-token";
import { invalidateEduPiRecallRoot } from "./edupi-recall-state";
import { readEduPiRecallActivation } from "./edupi-recall-config";
import { parseEduPiTeacherTemplateBinding, readEduPiTeacherTemplateConfig, type EduPiTeacherTemplateConfig } from "./edupi-teacher-template-config";
import { ownerForSelectedTemplate, ownerForTeacherTemplateBridge } from "./edupi-teacher-template-runtime";
import { assertTeacherTemplateStorage } from "./edupi-teacher-template-storage";
import { EDUPI_CAPABILITY_DOMAINS, readEduPiProactivityActivation, type EduPiCapabilityDomain, type EduPiProactivityActivation } from "./edupi-proactivity-config";
import { canStartEduPiCapabilityDrafts, canStartEduPiProactivity, canStartEduPiStudentFollowup, coreRuntimeCanaryEnvironment } from "./safe-mode";

export type EduPiRuntimeHandle = { readonly recallAnswersActive?: boolean; readonly dataRootFingerprint?: string; call(operation: string, payload: unknown, signal?: AbortSignal, timeoutMs?: number): Promise<Record<string, unknown>>; callOwnerControl(operation: string, payload: unknown, signal?: AbortSignal): Promise<Record<string, unknown>>; callBridge(request: unknown, signal?: AbortSignal): Promise<Record<string, unknown>>; close(): Promise<void> };
export function eduPiBridgeRequestBudget(request: unknown): { processingMs: number; transportMs: number } {
  const frame = request && typeof request === "object" && !Array.isArray(request) ? request as Record<string, unknown> : null;
  const envelope = frame?.envelope && typeof frame.envelope === "object" ? frame.envelope as Record<string, unknown> : null;
  const command = envelope?.command && typeof envelope.command === "object" ? envelope.command as Record<string, unknown> : null;
  const intake = frame?.operation === "command" && command?.command_type === "intake_material";
  return intake ? { processingMs: 37_000, transportMs: 38_000 } : { processingMs: 15_000, transportMs: 15_000 };
}
type Entry = { identity: string; startup: Promise<EduPiRuntimeHandle>; handle?: EduPiRuntimeHandle; kill?: () => void };
const shared = globalThis as typeof globalThis & {
  __edupiRuntimeSupervisors?: Map<string, Entry>;
  __edupiRuntimeRestartLocks?: Map<string, Promise<EduPiRuntimeHandle>>;
  __edupiRuntimeQuarantine?: Set<string>;
  __edupiRuntimeQuarantineDrains?: Map<string, Promise<void>>;
  __edupiRuntimeExitHook?: boolean;
};
const entries = shared.__edupiRuntimeSupervisors ||= new Map<string, Entry>();
const restartLocks = shared.__edupiRuntimeRestartLocks ||= new Map<string, Promise<EduPiRuntimeHandle>>();
const quarantined = shared.__edupiRuntimeQuarantine ||= new Set<string>();
const quarantineDrains = shared.__edupiRuntimeQuarantineDrains ||= new Map<string, Promise<void>>();
const STARTUP_FAILURE_REASONS = Object.freeze({
  runtime_database_unavailable: "Core Runtime 数据库不可用（runtime_database_unavailable）",
  runtime_root_invalid: "Core Runtime 数据目录校验失败（runtime_root_invalid）",
  runtime_state_invalid: "Core Runtime 状态需要修复（runtime_state_invalid）",
  runtime_writer_unavailable: "Core Runtime 正被另一个写入进程占用（runtime_writer_unavailable）",
  owner_control_credential_unavailable: "主动运行授权凭据不可用；原数据已保留，需要恢复授权状态后再启用",
});
type StartupFailureCode = keyof typeof STARTUP_FAILURE_REASONS | "runtime_unavailable";
const STARTUP_FAILURE_CODES = new Set<StartupFailureCode>([...(Object.keys(STARTUP_FAILURE_REASONS) as Array<keyof typeof STARTUP_FAILURE_REASONS>), "runtime_unavailable"]);
function startupFailureCode(value: unknown): StartupFailureCode {
  const code = typeof value === "object" && value && "code" in value ? (value as { code?: unknown }).code : value;
  return typeof code === "string" && STARTUP_FAILURE_CODES.has(code as StartupFailureCode) ? code as StartupFailureCode : "runtime_unavailable";
}
const unavailable = (code: StartupFailureCode = "runtime_unavailable") => Object.assign(new Error("EduPi runtime unavailable."), { code: startupFailureCode(code) });

export function g1ScopeForActivation(activation: EduPiProactivityActivation): { classId: string; subject: string; grantId: string } | null {
  if (!canStartEduPiProactivity() || !activation.enabled || activation.source !== "desktop_canary" || activation.configurationStatus !== "ready"
    || !activation.scope || !activation.grantId) return null;
  return { classId: activation.scope.classId, subject: activation.scope.subject, grantId: activation.grantId };
}

export function g2ScopeForActivation(activation: EduPiProactivityActivation): ReturnType<typeof g1ScopeForActivation> {
  const subject = activation.scope?.subject;
  if (!canStartEduPiStudentFollowup() || !activation.enabled || activation.source !== "desktop_canary"
    || activation.configurationStatus !== "ready" || !activation.scope || !activation.grantId
    || typeof subject !== "string" || !subject.length || subject.length > 64
    || subject.trim() !== subject || subject === "administration" || /[\u0000-\u001f\u007f]/u.test(subject)) return null;
  return { ...activation.scope, grantId: activation.grantId };
}

export type EduPiCapabilityBinding = { domain: EduPiCapabilityDomain; grantId: string; scope: Readonly<{ class_id: string; subject: string }>; ownerId?: string };
export function g3BindingForActivation(domain: EduPiCapabilityDomain, activation: EduPiProactivityActivation): EduPiCapabilityBinding | null {
  if (!canStartEduPiCapabilityDrafts() || !activation.enabled || activation.source !== "desktop_canary"
    || activation.configurationStatus !== "ready" || !activation.scope || !activation.grantId) return null;
  return Object.freeze({ domain, grantId: activation.grantId,
    scope: Object.freeze({ class_id: activation.scope.classId, subject: activation.scope.subject }),
    ...(activation.ownerId ? { ownerId: activation.ownerId } : {}) });
}

export function sourceAdministrativeGoalsForBindings(bindings: readonly EduPiCapabilityBinding[]): boolean {
  return canStartEduPiCapabilityDrafts() && bindings.some(binding => binding.domain === "calendar_administration"
    && binding.scope.subject === "administration" && Boolean(binding.ownerId));
}

export function sourceParentQuestionGoalsForBindings(bindings: readonly EduPiCapabilityBinding[]): boolean {
  return canStartEduPiCapabilityDrafts() && bindings.filter(binding => binding.domain === "parent_communication").length === 1
    && Boolean(bindings.find(binding => binding.domain === "parent_communication")?.ownerId);
}

export function sourceReflectionGoalsForBindings(bindings: readonly EduPiCapabilityBinding[]): boolean {
  return canStartEduPiCapabilityDrafts() && bindings.filter(binding => binding.domain === "lesson_reflection").length === 1
    && Boolean(bindings.find(binding => binding.domain === "lesson_reflection")?.ownerId);
}

export function describeEduPiRuntimeStartupFailure(error: unknown): string | null {
  const code = startupFailureCode(error);
  return code === "runtime_unavailable" ? null : STARTUP_FAILURE_REASONS[code];
}
if (!shared.__edupiRuntimeExitHook) {
  shared.__edupiRuntimeExitHook = true;
  process.once("exit", () => { for (const entry of entries.values()) entry.kill?.(); });
}

export function getActiveEduPiRuntime(dataRoot: string): EduPiRuntimeHandle | null { return entries.get(dataRoot)?.handle || null; }
export function getPendingEduPiRuntime(dataRoot: string): Promise<EduPiRuntimeHandle> | null { return entries.get(dataRoot)?.startup || null; }
export async function closeAllEduPiRuntimes(): Promise<void> {
  await Promise.allSettled([...entries.values()].map(async entry => { try { await (await entry.startup).close(); } catch { entry.kill?.(); } }));
}

export async function quarantineEduPiRuntime(dataRoot: string, { requireClosed = false }: { requireClosed?: boolean } = {}): Promise<void> {
  quarantined.add(dataRoot);
  const entry = entries.get(dataRoot);
  let closing = quarantineDrains.get(dataRoot);
  if (!entry && !closing) return;
  if (!closing) {
    closing = entry!.startup.then(handle => handle.close());
    quarantineDrains.set(dataRoot, closing);
    const admitted = closing;
    void closing.then(() => {
      if (quarantineDrains.get(dataRoot) === admitted) quarantineDrains.delete(dataRoot);
    }, () => { /* A failed close retains its unknown fence until process recovery. */ });
  }
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    if (requireClosed) await Promise.race([closing, new Promise<never>((_resolve, reject) => {
      deadline = setTimeout(() => reject(unavailable()), 48_000);
    })]);
    else await closing;
  }
  catch {
    entry?.kill?.();
    if (!requireClosed && entries.get(dataRoot) === entry) entries.delete(dataRoot);
    if (requireClosed) throw unavailable();
  }
  finally { if (deadline) clearTimeout(deadline); }
}

export function clearEduPiRuntimeQuarantine(dataRoot: string): void {
  if (quarantineDrains.has(dataRoot)) throw unavailable();
  quarantined.delete(dataRoot);
}

export function ensureEduPiRuntime({ runtime, dataRoot }: { runtime: ResolvedEduPiCore; dataRoot: ResolvedEduPiDataRoot }): Promise<EduPiRuntimeHandle> {
  if (quarantined.has(dataRoot.root) || quarantineDrains.has(dataRoot.root)) return Promise.reject(unavailable());
  const activation = readEduPiProactivityActivation({ dataRoot: dataRoot.root });
  const g2Activation = readEduPiProactivityActivation({ dataRoot: dataRoot.root, domain: "student_followup" });
  const g3Bindings = Object.freeze(EDUPI_CAPABILITY_DOMAINS.flatMap((domain) => {
    const binding = g3BindingForActivation(domain, readEduPiProactivityActivation({ dataRoot: dataRoot.root, domain }));
    return binding ? [binding] : [];
  }));
  const executionAllowed = canStartEduPiProactivity();
  const g1Scope = g1ScopeForActivation(activation);
  const g2Scope = g2ScopeForActivation(g2Activation);
  const recallActivation = readEduPiRecallActivation({ dataRoot: dataRoot.root });
  const recallAnswersRequested = recallActivation.enabled;
  const templateConfig = readEduPiTeacherTemplateConfig({ dataRoot: dataRoot.root }).config;
  const identity = `${runtime.root}:${runtime.coreCommit}:${runtime.componentManifestHash}:${activation.enabled}:${activation.source}:${activation.updatedAt || "none"}:${executionAllowed}:${JSON.stringify(g1Scope)}:${g2Activation.updatedAt || "none"}:${JSON.stringify(g2Scope)}:${JSON.stringify(g3Bindings)}:${recallActivation.mode}:${recallActivation.config?.updatedAt || "none"}:${recallAnswersRequested}:${templateConfig?.updatedAt || "none"}`;
  const existing = entries.get(dataRoot.root);
  if (existing) {
    if (existing.identity !== identity) return Promise.reject(unavailable());
    return existing.startup;
  }
  const entry: Entry = { identity, startup: Promise.resolve(null as unknown as EduPiRuntimeHandle) };
  entries.set(dataRoot.root, entry);
  entry.startup = start(runtime, dataRoot, entry, activation, g1Scope, g2Scope, g3Bindings, executionAllowed, recallAnswersRequested, templateConfig).then(handle => { entry.handle = handle; return handle; }).catch(error => { if (entries.get(dataRoot.root) === entry) entries.delete(dataRoot.root); throw unavailable(startupFailureCode(error)); });
  return entry.startup;
}

export function restartEduPiRuntime(args: { runtime: ResolvedEduPiCore; dataRoot: ResolvedEduPiDataRoot }): Promise<EduPiRuntimeHandle> {
  const key = args.dataRoot.root;
  const existingRestart = restartLocks.get(key);
  if (existingRestart) return existingRestart;

  const restart = (async () => {
    invalidateEduPiRecallRoot(key);
    const existing = entries.get(key);
    if (existing) {
      try {
        const handle = await existing.startup;
        await handle.close();
      } catch {
        existing.kill?.();
        if (entries.get(key) === existing) entries.delete(key);
      }
    }
    return ensureEduPiRuntime(args);
  })();
  restartLocks.set(key, restart);
  void restart.finally(() => {
    if (restartLocks.get(key) === restart) restartLocks.delete(key);
  }).catch(() => {});
  return restart;
}

async function start(runtime: ResolvedEduPiCore, dataRoot: ResolvedEduPiDataRoot, entry: Entry, activation: EduPiProactivityActivation,
  g1Scope: ReturnType<typeof g1ScopeForActivation>, g2Scope: ReturnType<typeof g2ScopeForActivation>, g3Bindings: readonly EduPiCapabilityBinding[], executionAllowed: boolean,
  recallAnswersRequested: boolean, templateConfig: EduPiTeacherTemplateConfig | null, ownerHistoryV3 = false,
  capacityChecked = false, templateVerified: boolean | null = null): Promise<EduPiRuntimeHandle> {
  const load = (file: string) => import(/* webpackIgnore: true */ pathToFileURL(path.join(runtime.root, "scripts", file)).href);
  const manifestFile = validateContainedRegularFile({ allowedRoot: runtime.root, candidate: path.join(runtime.root, "contracts/edupi-core-runtime-component-manifest.json") });
  const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
  if (manifest.entrypoint !== "scripts/core_runtime_daemon.mjs" || manifest.component_manifest_version !== "1" || !/^sha256:[a-f0-9]{64}$/.test(manifest.component_manifest_hash)) throw unavailable();
  for (const file of [...manifest.modules, ...manifest.assets]) validateContainedRegularFile({ allowedRoot: runtime.root, candidate: path.resolve(runtime.root, file.path) });
  for (const dependency of manifest.runtime_dependencies) for (const file of dependency.files) validateContainedRegularFile({ allowedRoot: runtime.root, candidate: path.resolve(runtime.root, file.path), allowNodeModulesSymlink: true });
  const { generateComponentManifest } = await load("edupi_component_manifest.mjs");
  const expected = generateComponentManifest({ root: runtime.root, entrypoint: manifest.entrypoint, assets: manifest.assets.map((item: { path: string }) => item.path), outputPath: manifestFile, write: false });
  if (!isDeepStrictEqual(expected, manifest)) throw unavailable();
  const protocol = await load("core_runtime_protocol.mjs");
  const { verifyCoreRuntimeRoot } = await load("core_runtime_root.mjs");
  const token = randomBytes(32).toString("hex");
  const supervisorSessionId = randomUUID();
  const packaged = path.join(process.cwd(), "core-runtime-host.mjs");
  const bootstrap = fs.existsSync(packaged) ? packaged : path.join(process.cwd(), "desktop/core-runtime-host.mjs");
  const configuredStateDir = process.env.PI_DESKTOP_STATE_DIR?.trim();
  // Capacity is exposed only while Core's ambient planning and owner conversation
  // stores are active. Probe without G3 so it cannot stale reviewed work before
  // the V3 source goals are selected.
  const wantsParentQuestionGoals = sourceParentQuestionGoalsForBindings(g3Bindings);
  const wantsReflectionGoals = sourceReflectionGoalsForBindings(g3Bindings);
  const capacityProbe = (wantsParentQuestionGoals || wantsReflectionGoals) && !capacityChecked;
  const templateSelection = templateConfig?.enabled ? parseEduPiTeacherTemplateBinding(templateConfig.binding) : null;
  const templateProbe = templateSelection !== null && templateVerified === null;
  const probing = capacityProbe || templateProbe;
  const teacherTemplates = templateVerified === true ? templateSelection : null;
  const ambientPlanning = capacityProbe || activation.enabled && executionAllowed || g2Scope !== null || g3Bindings.length > 0
    || recallAnswersRequested || templateSelection !== null;
  const sourceAdministrativeGoals = sourceAdministrativeGoalsForBindings(g3Bindings);
  const sourceParentQuestionGoals = wantsParentQuestionGoals && ownerHistoryV3;
  const sourceReflectionGoals = wantsReflectionGoals && ownerHistoryV3;
  const ownerControlAvailable = ambientPlanning || Boolean(configuredStateDir && path.isAbsolute(configuredStateDir));
  const ownerControlToken = ownerControlAvailable
    ? loadRuntimeOwnerControlToken(configuredStateDir, dataRoot.root, { required: ambientPlanning })
    : null;
  const recallAnswers = recallAnswersRequested && ambientPlanning && !probing && Boolean(ownerControlToken);
  const l5ForwardEnv: Record<string, string> = {};
  if (process.env.EDUPI_L5_DISABLE_IM_FORWARD !== "1") {
    const explicitL5EndpointFile = process.env.EDUPI_L5_ENDPOINT_FILE?.trim();
    if (explicitL5EndpointFile && path.isAbsolute(explicitL5EndpointFile)) {
      l5ForwardEnv.EDUPI_L5_ENDPOINT_FILE = path.resolve(explicitL5EndpointFile);
    } else if (configuredStateDir && path.isAbsolute(configuredStateDir)) {
      l5ForwardEnv.EDUPI_L5_ENDPOINT_FILE = path.resolve(configuredStateDir, "l5-engine", "daemon-endpoint.json");
    }
    const explicitL5Url = process.env.EDUPI_L5_ENGINE_URL?.trim();
    if (explicitL5Url) {
      try {
        const parsedL5Url = new URL(explicitL5Url);
        if (parsedL5Url.protocol === "http:" && (parsedL5Url.hostname === "127.0.0.1" || parsedL5Url.hostname === "localhost" || parsedL5Url.hostname === "::1" || parsedL5Url.hostname === "[::1]")) {
          l5ForwardEnv.EDUPI_L5_ENGINE_URL = explicitL5Url;
          const explicitL5Token = process.env.EDUPI_L5_AUTH_TOKEN?.trim();
          if (explicitL5Token) l5ForwardEnv.EDUPI_L5_AUTH_TOKEN = explicitL5Token;
        }
      } catch {
        // Ignore malformed non-loopback L5 URL overrides
      }
    }
  }
  const child = fork(bootstrap, [], {
    cwd: runtime.root, execArgv: [], stdio: ["ignore", "ignore", "ignore", "ipc"],
    env: { PATH: process.env.PATH, LANG: process.env.LANG || "en_US.UTF-8", TZ: process.env.TZ || "Asia/Shanghai", NODE_ENV: process.env.NODE_ENV || "production", EDUPI_PROJECT_ROOT: dataRoot.root, EDUPI_HOME: path.join(dataRoot.root, ".edupi"), EDUPI_MEMORY_DIR: dataRoot.memoryDir, EDUPI_OUTPUT_DIR: dataRoot.outputDir, EDUPI_LOCK_DIR: dataRoot.lockDir, EDUPI_CORE_COMMIT: runtime.coreCommit, EDUPI_CORE_PARENT_PID: String(process.pid), ...(configuredStateDir && path.isAbsolute(configuredStateDir) ? { PI_DESKTOP_STATE_DIR: path.resolve(configuredStateDir) } : {}), ...l5ForwardEnv, ...coreRuntimeCanaryEnvironment(process.platform, process.env) },
  });
  entry.kill = () => { child.kill("SIGKILL"); };
  const modelHost = attachRuntimeModelHost(child, createRuntimeModelHost({ coreRoot: runtime.root, projectRoot: dataRoot.root,
    allowLoopback: recallAnswersRequested && readEduPiRecallActivation({ dataRoot: dataRoot.root }).mode === "canary" }));
  let exited = false, stopping = false;
  let hasMaterialCompletion = false;
  let hasRecallAnswerCompletion = false;
  const requests = new Set<AbortController>();
  const exit = new Promise<void>(resolve => {
    const settled = () => {
      if (exited) return;
      exited = true;
      child.off("exit", settled); child.off("close", settled);
      for (const controller of requests) controller.abort();
      resolve();
      if (!stopping) void close();
    };
    // stdout/stderr are ignored. Process exit proves this writer is gone;
    // the independent parent model drain is still awaited below.
    child.once("exit", settled);
    child.once("close", settled); // Also covers a failed spawn without exit.
  });
  let closing: Promise<void> | undefined;
  const close = (preserveEntry = false) => {
    if (closing) return closing;
    invalidateEduPiRecallRoot(dataRoot.root);
    stopping = true;
    for (const controller of requests) controller.abort();
    closing = (async () => {
      // A caller timeout/cancel does not reap Core's FIFO-delayed extraction.
      // Core closes its admission and owns actual completion; allow the full
      // bounded completion window from shutdown, not the caller's start.
      const timer = setTimeout(() => child.kill("SIGKILL"), hasRecallAnswerCompletion ? 46_000 : hasMaterialCompletion ? 38_000 : 5000);
      try {
        if (!exited) { if (child.connected) child.send({ type: "runtime-stop" }, () => {}); else child.kill("SIGTERM"); }
        const modelsClosed = modelHost.close().then(() => {
          // The broker stops delivering results when close begins. Keep the
          // child assessor pending until its real model work has been reaped.
          if (hasRecallAnswerCompletion && !exited && child.connected) child.disconnect();
        });
        await Promise.all([exit, modelsClosed]);
      } finally { clearTimeout(timer); if (!preserveEntry && entries.get(dataRoot.root) === entry) entries.delete(dataRoot.root); }
    })();
    return closing;
  };
  child.once("disconnect", () => { void close(); });
  child.once("error", () => { void close(); });
  let endpoint: string;
  let verifiedRootRef = "";
  let recallAnswersActive = false;
  try {
    endpoint = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => { cleanup(); reject(unavailable()); }, 15000);
      const failed = (code: StartupFailureCode = "runtime_unavailable") => { cleanup(); reject(unavailable(code)); };
      const failedGenerically = () => { failed(); };
      const cleanup = () => { clearTimeout(timer); child.off("message", ready); child.off("exit", failedGenerically); child.off("error", failedGenerically); child.off("disconnect", failedGenerically); };
      const ready = (message: unknown) => {
        if (!message || typeof message !== "object") return;
        const value = message as Record<string, unknown>;
        if (value.type === "runtime-error") { failed(startupFailureCode(value.code)); return; }
        if (value.type !== "runtime-ready") return;
        try {
          const url = new URL(String(value.endpoint));
          const verifiedRoot = verifyCoreRuntimeRoot(dataRoot.root);
          if (!verifiedRoot.ok || value.dataRootFingerprint !== verifiedRoot.dataRootFingerprint) throw unavailable();
          if (value.recallAnswersActive !== undefined && typeof value.recallAnswersActive !== "boolean") throw unavailable();
          if (value.host !== "127.0.0.1" || url.hostname !== "127.0.0.1" || url.protocol !== "http:" || url.pathname !== protocol.CORE_RUNTIME_ENDPOINT || url.username || url.password || url.search || url.hash || Number(url.port) !== value.port || value.protocol !== protocol.CORE_RUNTIME_PROTOCOL || value.protocolVersion !== protocol.CORE_RUNTIME_PROTOCOL_VERSION || value.contractVersion !== protocol.CORE_RUNTIME_CONTRACT_VERSION || value.schemaHash !== protocol.CORE_RUNTIME_SCHEMA_HASH || value.supervisorSessionId !== supervisorSessionId || value.coreCommit !== runtime.coreCommit || value.componentManifestHash !== manifest.component_manifest_hash || !/^sha256:[a-f0-9]{64}$/.test(String(value.dataRootFingerprint)) || !Number.isSafeInteger(value.fencingGeneration) || Number(value.fencingGeneration) < 1 || typeof value.instanceNonce !== "string" || !value.instanceNonce) throw unavailable();
          recallAnswersActive = recallAnswers && value.recallAnswersActive === true;
          verifiedRootRef = String(value.dataRootFingerprint);
          cleanup(); resolve(url.href);
        } catch { failed(); }
      };
      child.on("message", ready); child.once("exit", failedGenerically); child.once("error", failedGenerically); child.once("disconnect", failedGenerically);
      child.send({ type: "runtime-start", coreRoot: runtime.root, options: {
        dataRoot: dataRoot.root, token, supervisorSessionId, coreCommit: runtime.coreCommit,
        componentManifestHash: manifest.component_manifest_hash, port: 0,
        ...(ambientPlanning ? { ambientPlanning: true } : {}),
        ...(ambientPlanning && !probing ? { ownerMessageRegistration: true } : {}),
        ...(recallAnswers ? { recallAnswers: true } : {}),
        ...(ownerControlToken ? { ownerControlToken } : {}),
        ...(!probing && g1Scope ? { g1Scope } : {}),
        ...(!probing && g2Scope ? { g2Scope } : {}),
        ...(!probing && g3Bindings.length > 0 ? { g3Bindings } : {}),
        ...(!probing && teacherTemplates ? { teacherTemplates } : {}),
        ...(!probing && sourceAdministrativeGoals ? { sourceAdministrativeGoals: true } : {}),
        ...(!probing && sourceParentQuestionGoals ? { sourceParentQuestionGoals: true } : {}),
        ...(!probing && sourceReflectionGoals ? { sourceReflectionGoals: true } : {}),
        ...(!probing ? {
          autonomousProfileMode: "declarative_profile",
          webIntel: { enabled: true },
          l5Workspace: {
            enabled: true,
            attentionPolicy: {
              maxSurfaceNowPerDay: 6,
              quietHoursStart: 22,
              quietHoursEnd: 7,
              timezoneOffsetMinutes: 480,
            },
          },
          rsiEngine: { enabled: true },
        } : {}),
      } }, error => { if (error) failed(); });
    });
  } catch (error) { await close(); throw unavailable(startupFailureCode(error)); }
  const callRuntime = async (operation: string, payload: unknown, signal?: AbortSignal, ownerControl = false, timeoutMs = 15_000) => {
    if (ownerControl && !ownerControlToken) throw unavailable("owner_control_credential_unavailable");
    if (exited || stopping) throw unavailable();
    const request = { protocol: protocol.CORE_RUNTIME_PROTOCOL, protocol_version: protocol.CORE_RUNTIME_PROTOCOL_VERSION, schema_hash: protocol.CORE_RUNTIME_SCHEMA_HASH, request_id: randomUUID(), operation, payload };
    if (!protocol.validateRuntimeRequest(request).ok) throw Object.assign(new Error("Invalid runtime request."), { code: "invalid_request" });
    const bytes = JSON.stringify(request);
    if (Buffer.byteLength(bytes) > protocol.CORE_RUNTIME_OUTER_REQUEST_MAX_BYTES) throw Object.assign(new Error("Runtime request too large."), { code: "invalid_request" });
    if (ownerControl && !["health", "owner_read", "owner_memory_recall"].includes(operation) && !operation.endsWith("_read")) {
      invalidateEduPiRecallRoot(dataRoot.root, "source_changed", operation);
    }
    const answerRequest = recallAnswersActive && ownerControl && operation === "owner_memory_recall"
      && payload !== null && typeof payload === "object" && !Array.isArray(payload)
      && typeof (payload as Record<string, unknown>).query === "string";
    if (answerRequest && !signal?.aborted) hasRecallAnswerCompletion = true;
    if (ownerControl && ["material_schedule_read", "material_schedule_apply"].includes(operation) && !signal?.aborted) {
      hasMaterialCompletion = true;
    }
    const controller = new AbortController(); requests.add(controller);
    const cancel = () => controller.abort(); signal?.addEventListener("abort", cancel, { once: true });
    if (signal?.aborted) controller.abort();
    const timer = setTimeout(cancel, answerRequest ? 46_000 : timeoutMs);
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
      if (ownerControlToken && ownerControl) headers["x-edupi-owner-control"] = ownerControlToken;
      const response = await fetch(endpoint, { method: "POST", redirect: "error", headers, body: bytes, signal: controller.signal });
      if (!response.body) throw unavailable();
      const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
      while (true) { const next = await reader.read(); if (next.done) break; size += next.value.length; if (size > protocol.CORE_RUNTIME_OUTER_RESPONSE_MAX_BYTES) { await reader.cancel(); throw unavailable(); } chunks.push(next.value); }
      const result = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (!protocol.validateRuntimeResponse(result).ok || result.request_id !== request.request_id || result.operation !== operation) throw unavailable();
      return result;
    } catch { throw unavailable(); }
    finally { clearTimeout(timer); signal?.removeEventListener("abort", cancel); requests.delete(controller); }
  };
  if (probing) {
    let v3 = ownerHistoryV3;
    if (capacityProbe) {
      let health: Record<string, unknown>;
      try { health = await callRuntime("health", null); }
      catch (error) { await close(); throw error; }
      const result = health.result && typeof health.result === "object" && !Array.isArray(health.result)
        ? health.result as Record<string, unknown> : null;
      const capabilities = result?.capabilities && typeof result.capabilities === "object" && !Array.isArray(result.capabilities)
        ? result.capabilities as Record<string, unknown> : null;
      if (capabilities?.ambient_planning !== "active" || capabilities.owner_conversation !== "active"
        || capabilities.g3_processor === "active") { await close(); throw unavailable(); }
      const capacity = result?.owner_message_capacity && typeof result.owner_message_capacity === "object"
        && !Array.isArray(result.owner_message_capacity) ? result.owner_message_capacity as Record<string, unknown> : null;
      if (!capacity || capacity.status === "unavailable") { await close(); throw unavailable(); }
      v3 = capacity.record_limit === 512 || capacity.storage === "sqlite_stream_v1" && capacity.record_limit === null;
    }
    let verified = templateVerified;
    if (templateProbe) {
      verified = false;
      try {
        const host = { call: (op: string, payload: unknown, signal?: AbortSignal) => callRuntime(op, payload, signal),
          callOwnerControl: (op: string, payload: unknown, signal?: AbortSignal) => callRuntime(op, payload, signal, true) };
        await assertTeacherTemplateStorage({ runtime, dataRoot }, verifiedRootRef);
        verified = await ownerForSelectedTemplate(host, templateSelection!.templateIds[0],
          { dataRoot: dataRoot.root, rootRef: verifiedRootRef }) === templateSelection!.ownerId
          && readEduPiTeacherTemplateConfig({ dataRoot: dataRoot.root }).config?.updatedAt === templateConfig?.updatedAt;
      } catch { /* Expired/revoked grants retain history without starting template work. */ }
    }
    await close(true);
    return start(runtime, dataRoot, entry, activation, g1Scope, g2Scope, g3Bindings, executionAllowed,
      recallAnswersRequested, templateConfig, v3, capacityChecked || capacityProbe, verified);
  }
  return {
    recallAnswersActive,
    dataRootFingerprint: verifiedRootRef,
    close,
    async callBridge(this: EduPiRuntimeHandle, request: unknown, signal?: AbortSignal) {
      const kind = protocol.classifyCoreRuntimeBridgeRequest(request);
      if (kind !== "read" && kind !== "call") throw Object.assign(new Error("Invalid runtime bridge request."), { code: "invalid_request" });
      const frame = request as { operation?: string; action?: string; connector_id?: string };
      // Foreground recovery claims queue leases and starts the connector host.
      // These calls do not edit recall sources, goals or grants; later source
      // and artifact writes still use the normal invalidating Bridge paths.
      const recovery = frame.operation === "agent-computer" && frame.action === "claim"
        || frame.operation === "connector-setup" && frame.action === "start_runtime" && (frame.connector_id === "dingtalk" || frame.connector_id === "feishu");
      if (kind === "call" && !recovery) invalidateEduPiRecallRoot(dataRoot.root);
      const budget = eduPiBridgeRequestBudget(request);
      const sourceRead = frame.operation === "g1-excerpt" && ["source_preview", "review_source"].includes(frame.action || "");
      if ((budget.processingMs === 37_000 || sourceRead) && !signal?.aborted) hasMaterialCompletion = true;
      const owner = templateConfig?.binding ? await ownerForTeacherTemplateBridge(this, request,
        { dataRoot: dataRoot.root, rootRef: verifiedRootRef, signal }) : null;
      return callRuntime(kind === "read" ? "bridge_read" : "bridge_call", { bridge_frame: JSON.stringify(request) }, signal, owner !== null, budget.transportMs);
    },
    call: (operation, payload, signal, timeoutMs) => callRuntime(
      operation,
      payload,
      signal,
      false,
      timeoutMs ?? (operation === "web_intel_collect" || operation === "rsi_cycle_run" ? 45_000 : 15_000),
    ),
    callOwnerControl: (operation, payload, signal) => callRuntime(operation, payload, signal, true),
  };
}
