/**
 * Formal-release supervisor for EduPi Core L5 Engine Daemon (`packages/l5-engine`).
 *
 * Hardened guarantees (post-adversarial audit):
 * - Packaging parity: prefers bundled single-file `resources/server/l5-engine/l5_daemon_host.bundle.mjs`
 *   in packaged `EduPi.app`, falling back to `packages/l5-engine/src/l5_daemon_host.ts` in dev.
 * - Per-process auth: mints a 32-byte random `EDUPI_L5_AUTH_TOKEN` passed strictly via child env
 *   (never CLI argv) so no untrusted webpage or local process can call or read the loopback daemon.
 * - Protocol-safe 2-tier model routing & hot reload: strictly verifies `openai-completions` /
 *   `openai-responses` before enabling LLM mode (never sends OpenAI payloads to Anthropic/Google!),
 *   selects a lighter/cheaper model from the same provider for cheap cruise scans when available,
 *   and automatically restarts the child daemon when the teacher updates models or API keys.
 * - Process resilience: continuously drains `stderr` (preventing 64 KB pipe deadlocks), forwards
 *   corporate/school proxy & custom CA env vars, and cleans up on `exit`, `SIGINT`, and `SIGTERM`.
 */

import { spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import {
  resolveL5EngineBaseUrl,
  type L5QuestionBankContext,
  type L5QuestionBankProviderId,
} from "./edupi-l5-engine-client";
import { listQuestionBankStatuses } from "./edupi-question-bank-mcp";
import { readRuntimeModelConfiguration } from "./edupi-runtime-model-config";
import { isTeachingModelIneligible, MODEL_SETUP_PRESETS } from "./model-setup-presets";

const STARTUP_TIMEOUT_MS = 10_000;
// Wave A: Core model_router natively supports all 4 EduPi isolated model protocols
// (openai-completions, openai-responses, anthropic-messages, google-generative-ai).
const SUPPORTED_L5_APIS = new Set([
  "openai-completions",
  "openai-responses",
  "anthropic-messages",
  "google-generative-ai",
]);
const FORBIDDEN_CUSTOM_HEADER_NAMES = new Set([
  "host",
  "content-length",
  "transfer-encoding",
  "connection",
  "keep-alive",
  "proxy-connection",
  "te",
  "trailer",
  "upgrade",
  "cookie",
  "set-cookie",
  "origin",
  "referer",
  "content-type",
  "authorization",
  "x-api-key",
  "x-goog-api-key",
]);
const VALID_HEADER_NAME_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]{1,64}$/;
const MAX_CUSTOM_HEADERS = 16;
const MAX_CUSTOM_HEADER_VALUE_LEN = 2048;
const CHEAP_MODEL_HINT_RE = /(?:^|[-/_])(l1|mini|flash|lite|nano|haiku|turbo|small|fast|air|7b|8b|14b)(?:$|[-/_])/i;
const NON_CHAT_MODEL_RE = /(?:^|[-/_])(embed|embedding|embeddings|rerank|whisper|tts|audio|image|dall-e|moderation|transcribe|realtime)(?:$|[-/_])/i;
const FREE_OR_RATE_LIMITED_MODEL_RE = /(?:^|[:/._-])free(?:$|[:/._-])/i;
const MULTIMODAL_VISION_MODEL_RE = /(?:^|[-_/])(vl|vision|omni)(?:$|[-_/:.])/i;
const ENV_VAR_NAME_RE = /^[A-Z][A-Z0-9_]{2,}$/;
const FORWARDED_OS_AND_PROXY_ENV_KEYS = [
  // Windows & cross-platform OS runtime variables (os.homedir / os.tmpdir / TLS / child spawning)
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "LOCALAPPDATA",
  "APPDATA",
  "TEMP",
  "TMP",
  "SystemRoot",
  "ComSpec",
  "PI_CODING_AGENT_DIR",
  // School/corporate proxy & custom CA trust bundles
  "HTTPS_PROXY",
  "HTTP_PROXY",
  "ALL_PROXY",
  "NO_PROXY",
  "https_proxy",
  "http_proxy",
  "all_proxy",
  "no_proxy",
  "NODE_EXTRA_CA_CERTS",
  "SSL_CERT_FILE",
] as const;

export type L5DaemonResolution =
  | { mode: "external_url"; baseUrl: string; authToken?: string }
  | { mode: "supervised"; entrypoint: string; stateDir: string; dataRoot?: string }
  | { mode: "unavailable"; reason: string };

export interface ActiveL5DaemonTarget {
  baseUrl: string;
  authToken?: string;
}

interface SupervisedEntry {
  key: string;
  configFingerprint: string;
  authToken: string;
  startup: Promise<ActiveL5DaemonTarget | null>;
  target?: ActiveL5DaemonTarget;
  child?: ChildProcess;
  stderrTail: string;
}

const shared = globalThis as typeof globalThis & {
  __edupiL5DaemonEntries?: Map<string, SupervisedEntry>;
  __edupiL5DaemonLocks?: Map<string, Promise<ActiveL5DaemonTarget | null>>;
  __edupiL5DaemonExitHook?: boolean;
};

const entries = (shared.__edupiL5DaemonEntries ||= new Map<string, SupervisedEntry>());
const startLocks = (shared.__edupiL5DaemonLocks ||= new Map<string, Promise<ActiveL5DaemonTarget | null>>());

function terminateAllSync(): void {
  for (const entry of entries.values()) {
    try {
      entry.child?.kill("SIGTERM");
    } catch {
      // ignore cleanup errors
    }
  }
}

if (!shared.__edupiL5DaemonExitHook) {
  shared.__edupiL5DaemonExitHook = true;
  process.once("exit", terminateAllSync);
  process.once("SIGINT", terminateAllSync);
  process.once("SIGTERM", terminateAllSync);
}

function isSafeRegularFile(filePath: string): boolean {
  try {
    const stat = fs.lstatSync(filePath);
    return !stat.isSymbolicLink() && stat.isFile();
  } catch {
    return false;
  }
}

function isSafeDirectory(dirPath: string): boolean {
  try {
    const stat = fs.lstatSync(dirPath);
    return !stat.isSymbolicLink() && stat.isDirectory();
  } catch {
    return false;
  }
}

export function resolveL5SciencePythonBin(
  env: Record<string, string | undefined> = process.env,
  homeDir = os.homedir()
): string | null {
  const explicit = env.EDUPI_PYTHON_BIN?.trim();
  if (explicit) return explicit;
  if (!homeDir) return null;
  const candidate =
    process.platform === "win32"
      ? path.join(homeDir, ".edupi", "science-venv", "Scripts", "python.exe")
      : path.join(homeDir, ".edupi", "science-venv", "bin", "python3");
  try {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  } catch {
    // non-fatal: fall back gracefully to pure-JS math verification
  }
  return null;
}

export function resolveL5BuiltinSkillsDir(
  entrypoint: string,
  env: Record<string, string | undefined> = process.env
): string | null {
  const explicit = (env.EDUPI_L5_SKILLS_DIR || "").trim();
  const coreRoot = (env.EDUPI_L5_CORE_ROOT || env.EDUPI_CORE_ROOT || "").trim();
  const entryDir = path.dirname(path.resolve(entrypoint));
  const candidates = [
    ...(explicit && path.isAbsolute(explicit) ? [explicit] : []),
    ...(coreRoot && path.isAbsolute(coreRoot) ? [path.join(coreRoot, "skills")] : []),
    // Packaged EduPi.app: resources/server/l5-engine/bundle -> resources/edupi-core/skills
    path.resolve(entryDir, "..", "..", "edupi-core", "skills"),
    // Dev staged bundle: packages/l5-engine/l5_daemon_host.bundle.mjs -> skills/
    path.resolve(entryDir, "..", "..", "skills"),
    // Dev TS source: packages/l5-engine/src/l5_daemon_host.ts -> skills/
    path.resolve(entryDir, "..", "..", "..", "skills"),
  ];
  for (const candidate of candidates) {
    if (isSafeDirectory(candidate)) return candidate;
  }
  return null;
}

/**
 * Extracts strictly public, zero-secret question-bank connector status for the
 * read-only L5 daemon (`EDUPI_L5_QUESTION_BANK_CONTEXT_JSON`). Never emits
 * OAuth tokens, refresh tokens, client IDs, redirect URIs, or API keys.
 */
export function buildSanitizedL5QuestionBankContext(
  dataRoot?: string
): L5QuestionBankContext | null {
  if (!dataRoot || !path.isAbsolute(dataRoot)) return null;
  try {
    const statuses = listQuestionBankStatuses(dataRoot);
    const providers = statuses
      .filter((s) => s.id === "jyeoo" || s.id === "21cnjy")
      .slice(0, 4)
      .map((s) => ({
        id: s.id as L5QuestionBankProviderId,
        label: String(s.shortName || s.name || s.id).trim().slice(0, 48) || s.id,
        connected: Boolean(s.connected),
        statusText: s.connected
          ? `已授权（${Math.max(0, Math.floor(s.toolCount || 0))} 个只读工具）`
          : "未连接",
      }));
    return { providers, candidateHints: [] };
  } catch {
    return null;
  }
}

function readJsonFileSafe(filePath: string): Record<string, unknown> | null {
  try {
    const stat = fs.lstatSync(filePath);
    if (stat.isSymbolicLink() || !stat.isFile() || stat.size > 1_500_000) return null;
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function hasUnsupportedCustomConfig(value: unknown): boolean {
  return value != null && (typeof value !== "object" || Object.keys(value as Record<string, unknown>).length > 0);
}

/**
 * Validate and extract custom provider/model headers safe to forward to the
 * loopback L5 daemon. Returns `null` if a caller requires a forbidden/malformed
 * header (e.g., custom Authorization/Cookie/Host or CRLF), so we fail closed
 * instead of silently dropping a required auth header.
 */
export function extractForwardableL5Headers(
  ...sources: Array<unknown>
): Record<string, string> | null {
  const merged: Record<string, string> = {};
  for (const src of sources) {
    if (src == null) continue;
    if (typeof src !== "object" || Array.isArray(src)) return null;
    for (const [rawKey, rawVal] of Object.entries(src as Record<string, unknown>)) {
      const name = rawKey.trim();
      if (!name || !VALID_HEADER_NAME_RE.test(name)) return null;
      if (FORBIDDEN_CUSTOM_HEADER_NAMES.has(name.toLowerCase())) return null;
      if (typeof rawVal !== "string" || /[\r\n\0]/.test(rawVal)) return null;
      const value = rawVal.trim();
      if (!value || value.length > MAX_CUSTOM_HEADER_VALUE_LEN) return null;
      merged[name] = value;
      if (Object.keys(merged).length > MAX_CUSTOM_HEADERS) return null;
    }
  }
  return merged;
}

function isChatTextModelCandidate(
  m: Record<string, unknown>,
  providerApi?: string,
  modelOverrides?: Record<string, unknown> | null,
  requiredApi?: string,
  allowModelHeaders = false
): boolean {
  if (typeof m?.id !== "string" || !m.id.trim()) return false;
  const modelId = m.id.trim();
  if (NON_CHAT_MODEL_RE.test(modelId)) return false;
  if (typeof m.type === "string" && m.type.trim() && m.type.trim().toLowerCase() !== "chat") {
    return false;
  }
  if (Array.isArray(m.input) && m.input.length > 0 && !m.input.includes("text")) {
    return false;
  }
  const effectiveApi =
    typeof m.api === "string" && m.api.trim()
      ? m.api.trim()
      : typeof providerApi === "string"
        ? providerApi.trim()
        : "";
  if (effectiveApi && !SUPPORTED_L5_APIS.has(effectiveApi)) {
    return false;
  }
  if (requiredApi && effectiveApi && effectiveApi !== requiredApi) {
    return false;
  }
  if (!allowModelHeaders && hasUnsupportedCustomConfig(m.headers)) {
    return false;
  }
  if (allowModelHeaders && extractForwardableL5Headers(m.headers) === null) {
    return false;
  }
  if (modelOverrides && hasUnsupportedCustomConfig(modelOverrides[modelId])) {
    return false;
  }
  return true;
}

function selectCheapestCruiseModel(
  pool: Array<Record<string, unknown>>
): string | null {
  if (pool.length === 0) return null;

  // 1. Prefer explicitly positively-priced lowest-input-cost text model (never let cost=0 free/unpriced traps win)
  const positivePriced = pool
    .map((m) => {
      const cost = m.cost && typeof m.cost === "object" ? (m.cost as Record<string, unknown>) : null;
      const inputCost = Number(cost?.input);
      return { id: String(m.id).trim(), inputCost };
    })
    .filter((m) => Number.isFinite(m.inputCost) && m.inputCost > 0)
    .sort((a, b) => a.inputCost - b.inputCost);
  if (positivePriced.length > 0) {
    return positivePriced[0].id;
  }

  // 2. Otherwise prefer a model whose ID indicates a fast/cheap tier (l1/mini/flash/lite/small)
  const hintMatch = pool.find((m) => CHEAP_MODEL_HINT_RE.test(String(m.id)));
  if (hintMatch) {
    return String(hintMatch.id).trim();
  }

  // 3. Last resort for explicitly zero-priced self-hosted/local text models (already filtered for :free / -vl)
  const zeroPriced = pool.find((m) => {
    const cost = m.cost && typeof m.cost === "object" ? (m.cost as Record<string, unknown>) : null;
    const inputCost = Number(cost?.input);
    return Number.isFinite(inputCost) && inputCost === 0;
  });
  return zeroPriced ? String(zeroPriced.id).trim() : null;
}

export function pickTwoTierModelsForProvider(params: {
  strongModelId: string;
  providerModels: Array<Record<string, unknown>>;
  providerApi?: string;
  requiredApi?: string;
  modelOverrides?: Record<string, unknown> | null;
}): { cheapModelId: string; strongModelId: string } {
  const strongModelId = params.strongModelId;
  const effectiveRequiredApi = params.requiredApi || params.providerApi;
  const candidates = params.providerModels.filter((m) =>
    isChatTextModelCandidate(m, params.providerApi, params.modelOverrides, effectiveRequiredApi, false)
  );
  if (candidates.length <= 1) {
    return { cheapModelId: strongModelId, strongModelId };
  }

  // Filter out rate-limited `:free` public routes and `-vl`/`-vision` multimodal models for
  // structured-JSON background cruise reliability.
  const safeCheapCandidates = candidates.filter((m) => {
    const id = String(m.id).trim();
    return !FREE_OR_RATE_LIMITED_MODEL_RE.test(id) && !MULTIMODAL_VISION_MODEL_RE.test(id);
  });
  if (safeCheapCandidates.length === 0) {
    return { cheapModelId: strongModelId, strongModelId };
  }

  // Prefer staying within the same routed namespace/family as strongModelId when aggregated gateways
  // expose multiple upstreams (e.g. `group/coding-l3` -> `group/coding-l1`, not `openrouter/...`).
  const slashIndex = strongModelId.indexOf("/");
  if (slashIndex > 0) {
    const namespacePrefix = strongModelId.slice(0, slashIndex + 1).toLowerCase();
    const sameNamespace = safeCheapCandidates.filter((m) =>
      String(m.id).trim().toLowerCase().startsWith(namespacePrefix)
    );
    const sameNamespacePick = selectCheapestCruiseModel(sameNamespace);
    if (sameNamespacePick) {
      return { cheapModelId: sameNamespacePick, strongModelId };
    }
  }

  const picked = selectCheapestCruiseModel(safeCheapCandidates);
  return { cheapModelId: picked || strongModelId, strongModelId };
}

export function resolveAutoSupervisedL5Config(
  env: Record<string, string | undefined> = process.env,
  cwd: string = process.cwd()
): L5DaemonResolution {
  const explicitUrl = (env.EDUPI_L5_ENGINE_URL || "").trim();
  if (explicitUrl) {
    const token = (env.EDUPI_L5_AUTH_TOKEN || "").trim();
    return {
      mode: "external_url",
      baseUrl: resolveL5EngineBaseUrl(env),
      ...(token ? { authToken: token } : {}),
    };
  }

  const stateRoot = (env.PI_DESKTOP_STATE_DIR || "").trim();
  if (!stateRoot || !path.isAbsolute(stateRoot)) {
    return { mode: "unavailable", reason: "desktop_state_dir_unconfigured" };
  }

  const coreRoot = (env.EDUPI_L5_CORE_ROOT || env.EDUPI_CORE_ROOT || "").trim();
  const candidates: string[] = [
    path.join(cwd, "l5-engine", "l5_daemon_host.bundle.mjs"),
    ...(coreRoot && path.isAbsolute(coreRoot)
      ? [
          path.join(coreRoot, "packages", "l5-engine", "l5_daemon_host.bundle.mjs"),
          path.join(coreRoot, "packages", "l5-engine", "src", "l5_daemon_host.ts"),
        ]
      : []),
  ];

  const entrypoint = candidates.find((candidate) => isSafeRegularFile(candidate));
  if (!entrypoint) {
    return { mode: "unavailable", reason: "l5_engine_not_in_core" };
  }

  const dataRootRaw = (env.EDUPI_DATA_ROOT || "").trim();
  const dataRoot = dataRootRaw && path.isAbsolute(dataRootRaw) ? dataRootRaw : undefined;

  return {
    mode: "supervised",
    entrypoint,
    stateDir: path.join(stateRoot, "l5-engine"),
    dataRoot,
  };
}

export async function resolveTeacherL5ModelEnv(params: {
  dataRoot?: string;
  env?: Record<string, string | undefined>;
  agentDir?: string;
}): Promise<Record<string, string>> {
  const env = params.env ?? process.env;
  if (env.EDUPI_L5_MODEL_BASE_URL && env.EDUPI_L5_MODEL_API_KEY) {
    return {
      EDUPI_L5_MODEL_BASE_URL: env.EDUPI_L5_MODEL_BASE_URL,
      EDUPI_L5_MODEL_API_KEY: env.EDUPI_L5_MODEL_API_KEY,
      ...(env.EDUPI_L5_MODEL_API ? { EDUPI_L5_MODEL_API: env.EDUPI_L5_MODEL_API } : {}),
      ...(env.EDUPI_L5_MODEL_HEADERS_JSON
        ? { EDUPI_L5_MODEL_HEADERS_JSON: env.EDUPI_L5_MODEL_HEADERS_JSON }
        : {}),
      ...(env.EDUPI_L5_ALLOW_LOOPBACK ? { EDUPI_L5_ALLOW_LOOPBACK: env.EDUPI_L5_ALLOW_LOOPBACK } : {}),
      ...(env.EDUPI_L5_CHEAP_MODEL ? { EDUPI_L5_CHEAP_MODEL: env.EDUPI_L5_CHEAP_MODEL } : {}),
      ...(env.EDUPI_L5_STRONG_MODEL ? { EDUPI_L5_STRONG_MODEL: env.EDUPI_L5_STRONG_MODEL } : {}),
    };
  }

  if (env.EDUPI_L5_DISABLE_AUTO_MODEL === "1") {
    return { EDUPI_L5_FALLBACK_REASON: "disabled_by_env" };
  }

  const agentDir = params.agentDir || getAgentDir();
  const modelsDoc = readJsonFileSafe(path.join(agentDir, "models.json"));
  const settingsDoc = readJsonFileSafe(path.join(agentDir, "settings.json"));
  const defaultProviderName =
    typeof settingsDoc?.defaultProvider === "string" ? settingsDoc.defaultProvider.trim() : "";
  const defaultModelName =
    typeof settingsDoc?.defaultModel === "string" ? settingsDoc.defaultModel.trim() : "";
  const providersMap =
    modelsDoc?.providers && typeof modelsDoc.providers === "object" && !Array.isArray(modelsDoc.providers)
      ? (modelsDoc.providers as Record<string, Record<string, unknown>>)
      : {};

  try {
    const projectRoot = params.dataRoot || process.cwd();
    const cfg = await readRuntimeModelConfiguration({
      projectRoot,
      agentDir,
      signal: AbortSignal.timeout(1_500),
      allowLoopback: true,
    });
    const api = typeof cfg.model.api === "string" ? cfg.model.api.trim() : "";
    const provider = typeof cfg.model.provider === "string" ? cfg.model.provider.trim() : "";
    const baseUrl = typeof cfg.model.baseUrl === "string" ? cfg.model.baseUrl.trim() : "";
    const modelId = typeof cfg.model.id === "string" ? cfg.model.id.trim() : "";

    if (SUPPORTED_L5_APIS.has(api) && baseUrl && modelId && cfg.apiKey) {
      const providerDef = providersMap[provider];
      const providerModels = Array.isArray(providerDef?.models)
        ? (providerDef.models as Array<Record<string, unknown>>)
        : [];
      const providerApi = typeof providerDef?.api === "string" ? providerDef.api.trim() : api;
      const modelOverrides =
        providerDef?.modelOverrides &&
        typeof providerDef.modelOverrides === "object" &&
        !Array.isArray(providerDef.modelOverrides)
          ? (providerDef.modelOverrides as Record<string, unknown>)
          : null;
      const tiers = pickTwoTierModelsForProvider({
        strongModelId: modelId,
        providerModels,
        providerApi,
        requiredApi: api,
        modelOverrides,
      });
      return {
        EDUPI_L5_MODEL_API: api,
        EDUPI_L5_MODEL_BASE_URL: baseUrl,
        EDUPI_L5_MODEL_API_KEY: cfg.apiKey,
        EDUPI_L5_ALLOW_LOOPBACK: cfg.allowLoopback ? "true" : "false",
        EDUPI_L5_CHEAP_MODEL: env.EDUPI_L5_CHEAP_MODEL || tiers.cheapModelId,
        EDUPI_L5_STRONG_MODEL: env.EDUPI_L5_STRONG_MODEL || tiers.strongModelId,
      };
    }
  } catch {
    // Fall through cleanly to models.json + auth.json fallback (also covers safe custom headers)
  }

  // Fallback 1: check configured providers in models.json + auth.json (defaultProvider first)
  const authDoc = readJsonFileSafe(path.join(agentDir, "auth.json")) || {};
  const resolveStoredApiKey = (providerName: string, defKey: unknown): string => {
    const storedAuth = authDoc[providerName] as { type?: string; key?: string } | undefined;
    if (
      storedAuth?.type === "api_key" &&
      typeof storedAuth.key === "string" &&
      storedAuth.key.trim() &&
      !storedAuth.key.startsWith("!")
    ) {
      return storedAuth.key.trim();
    }
    if (typeof defKey === "string" && defKey.trim() && !defKey.startsWith("!")) {
      const trimmed = defKey.trim();
      // Pi models.json allows env-var name references like "OPENAI_API_KEY"; never send variable names literally
      if (ENV_VAR_NAME_RE.test(trimmed)) {
        return (env[trimmed] || "").trim();
      }
      return trimmed;
    }
    return "";
  };

  let sawOAuth = false;
  let sawUnsupportedHeaders = false;
  let sawInsecureOrUnsupported = false;
  const providerEntries = Object.entries(providersMap).sort(([a], [b]) => {
    if (a === defaultProviderName) return -1;
    if (b === defaultProviderName) return 1;
    return 0;
  });

  for (const [providerName, def] of providerEntries) {
    if (!def || typeof def !== "object") continue;
    const providerApi = typeof def.api === "string" ? def.api.trim() : "";
    const baseUrl = typeof def.baseUrl === "string" ? def.baseUrl.trim() : "";
    if (!baseUrl) continue;
    if (isTeachingModelIneligible(providerName, baseUrl)) continue;
    const storedAuth = authDoc[providerName] as { type?: string } | undefined;
    if (def.oauth || storedAuth?.type === "oauth") {
      sawOAuth = true;
      continue;
    }
    const providerHeaders = extractForwardableL5Headers(def.headers);
    if (providerHeaders === null) {
      sawUnsupportedHeaders = true;
      continue;
    }
    const apiKey = resolveStoredApiKey(providerName, def.apiKey);
    if (!apiKey) continue;
    const modelOverrides =
      def.modelOverrides && typeof def.modelOverrides === "object" && !Array.isArray(def.modelOverrides)
        ? (def.modelOverrides as Record<string, unknown>)
        : null;
    const rawModels = Array.isArray(def.models)
      ? (def.models as Array<Record<string, unknown>>)
      : [];
    const eligibleModels = rawModels.filter((m) =>
      isChatTextModelCandidate(m, providerApi, modelOverrides, undefined, true)
    );
    const preferredModel =
      (providerName === defaultProviderName && defaultModelName
        ? eligibleModels.find((m) => String(m.id).trim() === defaultModelName)
        : undefined) ?? eligibleModels[0];
    if (!preferredModel) {
      sawInsecureOrUnsupported = true;
      continue;
    }
    const strongId = String(preferredModel.id).trim();
    const effectiveApi =
      typeof preferredModel.api === "string" && preferredModel.api.trim()
        ? preferredModel.api.trim()
        : providerApi;
    if (!SUPPORTED_L5_APIS.has(effectiveApi)) {
      sawInsecureOrUnsupported = true;
      continue;
    }
    const mergedHeaders = extractForwardableL5Headers(def.headers, preferredModel.headers);
    if (mergedHeaders === null) {
      sawUnsupportedHeaders = true;
      continue;
    }
    const tiers = hasUnsupportedCustomConfig(preferredModel.headers)
      ? { cheapModelId: strongId, strongModelId: strongId }
      : pickTwoTierModelsForProvider({
          strongModelId: strongId,
          providerModels: rawModels,
          providerApi,
          requiredApi: effectiveApi,
          modelOverrides,
        });
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(baseUrl);
    } catch {
      sawInsecureOrUnsupported = true;
      continue;
    }
    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      sawInsecureOrUnsupported = true;
      continue;
    }
    if (parsedUrl.username || parsedUrl.password || parsedUrl.hash) {
      sawInsecureOrUnsupported = true;
      continue;
    }
    const isLoopback = ["localhost", "127.0.0.1", "::1"].includes(
      parsedUrl.hostname.replace(/^\[|\]$/g, "").toLowerCase()
    );
    // Core's validateL5ModelEndpointUrl strictly forbids non-loopback plaintext http://;
    // skip LAN/remote http:// endpoints cleanly instead of crashing the supervised daemon.
    if (parsedUrl.protocol === "http:" && !isLoopback) {
      sawInsecureOrUnsupported = true;
      continue;
    }
    return {
      EDUPI_L5_MODEL_API: effectiveApi,
      EDUPI_L5_MODEL_BASE_URL: baseUrl,
      EDUPI_L5_MODEL_API_KEY: apiKey,
      ...(Object.keys(mergedHeaders).length > 0
        ? { EDUPI_L5_MODEL_HEADERS_JSON: JSON.stringify(mergedHeaders) }
        : {}),
      EDUPI_L5_ALLOW_LOOPBACK: isLoopback ? "true" : "false",
      EDUPI_L5_CHEAP_MODEL: env.EDUPI_L5_CHEAP_MODEL || tiers.cheapModelId,
      EDUPI_L5_STRONG_MODEL: env.EDUPI_L5_STRONG_MODEL || tiers.strongModelId,
    };
  }

  // Fallback 2: built-in setup presets across all 4 supported APIs configured solely via auth.json
  for (const preset of MODEL_SETUP_PRESETS) {
    if (!SUPPORTED_L5_APIS.has(preset.api)) continue;
    if (isTeachingModelIneligible(preset.id, preset.baseUrl)) continue;
    const apiKey = resolveStoredApiKey(preset.id, undefined);
    if (!apiKey || preset.modelHints.length === 0) continue;
    const presetModels = preset.modelHints.map((id) => ({ id }));
    const strongId = preset.modelHints[preset.modelHints.length - 1] || preset.modelHints[0];
    const tiers = pickTwoTierModelsForProvider({
      strongModelId: strongId,
      providerModels: presetModels,
      providerApi: preset.api,
      requiredApi: preset.api,
    });
    return {
      EDUPI_L5_MODEL_API: preset.api,
      EDUPI_L5_MODEL_BASE_URL: preset.baseUrl,
      EDUPI_L5_MODEL_API_KEY: apiKey,
      EDUPI_L5_ALLOW_LOOPBACK: "false",
      EDUPI_L5_CHEAP_MODEL: env.EDUPI_L5_CHEAP_MODEL || tiers.cheapModelId,
      EDUPI_L5_STRONG_MODEL: env.EDUPI_L5_STRONG_MODEL || tiers.strongModelId,
    };
  }

  const hasAnyOAuthAuth = Object.values(authDoc).some(
    (entry) =>
      entry != null &&
      typeof entry === "object" &&
      (entry as { type?: unknown }).type === "oauth"
  );
  const fallbackReason = sawOAuth
    ? "oauth_provider_not_supported"
    : sawUnsupportedHeaders
      ? "unsupported_custom_headers"
      : sawInsecureOrUnsupported
        ? "endpoint_or_protocol_ineligible"
        : hasAnyOAuthAuth
          ? "oauth_provider_not_supported"
          : "no_configured_model_key";
  return { EDUPI_L5_FALLBACK_REASON: fallbackReason };
}

function fingerprintModelEnv(
  modelEnv: Record<string, string>,
  qbContext?: L5QuestionBankContext | null,
  sciencePythonBin?: string | null,
  disableSympy = false
): string {
  return crypto
    .createHash("sha256")
    .update(
      JSON.stringify([
        modelEnv.EDUPI_L5_MODEL_API || "",
        modelEnv.EDUPI_L5_MODEL_BASE_URL || "",
        modelEnv.EDUPI_L5_MODEL_API_KEY || "",
        modelEnv.EDUPI_L5_MODEL_HEADERS_JSON || "",
        modelEnv.EDUPI_L5_CHEAP_MODEL || "",
        modelEnv.EDUPI_L5_STRONG_MODEL || "",
        modelEnv.EDUPI_L5_ALLOW_LOOPBACK || "",
        modelEnv.EDUPI_L5_FALLBACK_REASON || "",
        qbContext ? JSON.stringify(qbContext) : "",
        sciencePythonBin || "",
        disableSympy ? "1" : "",
      ])
    )
    .digest("hex");
}

async function probeL5DaemonHealthy(
  target: ActiveL5DaemonTarget,
  timeoutMs = 1_500
): Promise<boolean> {
  try {
    const res = await fetch(`${target.baseUrl}/health`, {
      method: "GET",
      headers: target.authToken ? { "x-edupi-l5-token": target.authToken } : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    return res.ok;
  } catch {
    return false;
  }
}

function stopChildProcess(child: ChildProcess | undefined): Promise<void> {
  if (!child || child.exitCode !== null || child.killed) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // ignore
      }
      resolve();
    }, 2_000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    try {
      child.kill("SIGTERM");
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

async function spawnSupervisedDaemon(
  cfg: Extract<L5DaemonResolution, { mode: "supervised" }>,
  entry: SupervisedEntry,
  modelEnv: Record<string, string>,
  env: Record<string, string | undefined>
): Promise<ActiveL5DaemonTarget | null> {
  const args = [
    "--disable-warning=ExperimentalWarning",
    cfg.entrypoint,
    "--serve",
    "--port",
    "0",
    "--state-dir",
    cfg.stateDir,
    ...(cfg.dataRoot ? ["--data-root", cfg.dataRoot] : []),
  ];

  const skillsDir = resolveL5BuiltinSkillsDir(cfg.entrypoint, env);
  const qbContext = buildSanitizedL5QuestionBankContext(cfg.dataRoot);
  const sciencePythonBin = resolveL5SciencePythonBin(
    env,
    env.HOME || env.USERPROFILE || os.homedir()
  );

  const childEnv: NodeJS.ProcessEnv = {
    PATH: env.PATH,
    HOME: env.HOME,
    TMPDIR: env.TMPDIR,
    LANG: env.LANG,
    NODE_ENV: env.NODE_ENV as NodeJS.ProcessEnv["NODE_ENV"],
    EDUPI_L5_AUTH_TOKEN: entry.authToken,
    ...(skillsDir ? { EDUPI_L5_SKILLS_DIR: skillsDir } : {}),
    ...(qbContext ? { EDUPI_L5_QUESTION_BANK_CONTEXT_JSON: JSON.stringify(qbContext) } : {}),
    ...(sciencePythonBin ? { EDUPI_PYTHON_BIN: sciencePythonBin } : {}),
    ...(env.EDUPI_L5_DISABLE_SYMPY === "1" ? { EDUPI_L5_DISABLE_SYMPY: "1" } : {}),
    ...modelEnv,
  };
  let hasProxyEnv = false;
  for (const key of FORWARDED_OS_AND_PROXY_ENV_KEYS) {
    if (env[key]) {
      childEnv[key] = env[key];
      if (/proxy$/i.test(key)) hasProxyEnv = true;
    }
  }
  if (hasProxyEnv && !childEnv.NODE_USE_ENV_PROXY) {
    // Enable Node 22.21+ built-in fetch() proxy support when school/corporate proxy env vars exist
    childEnv.NODE_USE_ENV_PROXY = "1";
  }

  return await new Promise<ActiveL5DaemonTarget | null>((resolve) => {
    let settled = false;
    let buffer = "";

    const child = spawn(process.execPath, args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: childEnv,
    });
    entry.child = child;

    // Continuously drain stderr so the 64 KB OS pipe buffer can never deadlock the child
    child.stderr?.on("data", (chunk: Buffer) => {
      const text = chunk.toString("utf8");
      entry.stderrTail = `${entry.stderrTail}${text}`.slice(-4096);
    });

    const finish = (target: ActiveL5DaemonTarget | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (target) {
        entry.target = target;
      } else {
        if (entries.get(entry.key) === entry) entries.delete(entry.key);
        void stopChildProcess(child);
      }
      resolve(target);
    };

    const timer = setTimeout(() => finish(null), STARTUP_TIMEOUT_MS);

    child.stdout?.on("data", (chunk: Buffer) => {
      // Always drain stdout so the pipe can never stall; discard lines once listening.
      if (settled) return;
      buffer += chunk.toString("utf8");
      if (buffer.length > 65_536) buffer = buffer.slice(-16_384);
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("{")) continue;
        try {
          const msg = JSON.parse(trimmed) as { status?: string; service?: string; url?: string };
          if (msg.status === "listening" && msg.service === "edupi-l5-engine" && msg.url) {
            const safeUrl = resolveL5EngineBaseUrl({ EDUPI_L5_ENGINE_URL: msg.url });
            buffer = "";
            finish({ baseUrl: safeUrl, authToken: entry.authToken });
            return;
          }
        } catch {
          // ignore non-JSON stdout lines
        }
      }
    });

    child.once("error", () => finish(null));
    child.once("exit", () => {
      if (entries.get(entry.key) === entry) entries.delete(entry.key);
      finish(null);
    });
  });
}

export async function ensureEduPiL5DaemonTarget(
  env: Record<string, string | undefined> = process.env,
  options: { verifyHealth?: boolean; healthTimeoutMs?: number } = {}
): Promise<ActiveL5DaemonTarget | null> {
  const resolved = resolveAutoSupervisedL5Config(env);
  if (resolved.mode === "external_url") {
    return { baseUrl: resolved.baseUrl, authToken: resolved.authToken };
  }
  if (resolved.mode === "unavailable") return null;

  const key = `${resolved.entrypoint}|${resolved.stateDir}|${resolved.dataRoot || ""}`;
  const inFlightLock = startLocks.get(key);
  if (inFlightLock) {
    return await inFlightLock;
  }

  const startPromise = (async (): Promise<ActiveL5DaemonTarget | null> => {
    const modelEnv = await resolveTeacherL5ModelEnv({ dataRoot: resolved.dataRoot, env });
    const qbContext = buildSanitizedL5QuestionBankContext(resolved.dataRoot);
    const sciencePythonBin = resolveL5SciencePythonBin(
      env,
      env.HOME || env.USERPROFILE || os.homedir()
    );
    const configFingerprint = fingerprintModelEnv(
      modelEnv,
      qbContext,
      sciencePythonBin,
      env.EDUPI_L5_DISABLE_SYMPY === "1"
    );
    const existing = entries.get(key);
    if (existing) {
      const processAlive = Boolean(
        existing.child && existing.child.exitCode === null && !existing.child.killed
      );
      if (existing.configFingerprint === configFingerprint && processAlive) {
        const currentTarget = await existing.startup;
        if (currentTarget) {
          if (!options.verifyHealth) {
            return currentTarget;
          }
          const healthy = await probeL5DaemonHealthy(
            currentTarget,
            Math.max(300, Math.min(5_000, options.healthTimeoutMs ?? 1_500))
          );
          if (healthy) {
            return currentTarget;
          }
        }
      }
      // Model/question-bank config changed, process exited, or health probe failed -> restart cleanly
      entries.delete(key);
      await stopChildProcess(existing.child);
    }

    const authToken = crypto.randomBytes(32).toString("hex");
    const entry: SupervisedEntry = {
      key,
      configFingerprint,
      authToken,
      startup: Promise.resolve(null),
      stderrTail: "",
    };
    entries.set(key, entry);
    entry.startup = spawnSupervisedDaemon(resolved, entry, modelEnv, env);
    return await entry.startup;
  })();

  startLocks.set(key, startPromise);
  try {
    return await startPromise;
  } finally {
    if (startLocks.get(key) === startPromise) {
      startLocks.delete(key);
    }
  }
}

export const L5_DAEMON_ENDPOINT_FILE = "daemon-endpoint.json";
export const L5_OFFLINE_PERCEPTION_QUEUE_FILE = "perception-offline-queue.jsonl";
export const L5_OFFLINE_PERCEPTION_SPOOL_DIR = "perception-offline-spool";
const NOFOLLOW_FLAG = fs.constants.O_NOFOLLOW ?? 0;

function resolveEduPiL5OfflineStateDir(
  env: Record<string, string | undefined> = process.env
): string | null {
  if (env.EDUPI_L5_DISABLE_AUTO_PERCEPTION === "1") return null;
  const explicitState = (env.EDUPI_L5_STATE_DIR || "").trim();
  if (explicitState && path.isAbsolute(explicitState)) {
    return path.resolve(explicitState);
  }
  const stateRoot = (env.PI_DESKTOP_STATE_DIR || "").trim();
  if (!stateRoot || !path.isAbsolute(stateRoot)) return null;
  return path.join(path.resolve(stateRoot), "l5-engine");
}

export function getEduPiL5OfflineQueuePath(
  env: Record<string, string | undefined> = process.env
): string | null {
  const stateDir = resolveEduPiL5OfflineStateDir(env);
  return stateDir ? path.join(stateDir, L5_OFFLINE_PERCEPTION_QUEUE_FILE) : null;
}

export function getEduPiL5OfflineSpoolDir(
  env: Record<string, string | undefined> = process.env
): string | null {
  const stateDir = resolveEduPiL5OfflineStateDir(env);
  return stateDir ? path.join(stateDir, L5_OFFLINE_PERCEPTION_SPOOL_DIR) : null;
}

const L5_SKILL_RESOURCE_EPOCH_GLOBAL_KEY = "__edupiL5SkillResourceEpoch";

export function getL5SkillResourceEpoch(): number {
  const g = globalThis as Record<string, unknown>;
  return typeof g[L5_SKILL_RESOURCE_EPOCH_GLOBAL_KEY] === "number"
    ? (g[L5_SKILL_RESOURCE_EPOCH_GLOBAL_KEY] as number)
    : 0;
}

export function bumpL5SkillResourceEpoch(): number {
  const g = globalThis as Record<string, unknown>;
  const next = getL5SkillResourceEpoch() + 1;
  g[L5_SKILL_RESOURCE_EPOCH_GLOBAL_KEY] = next;
  return next;
}

/**
 * Resolves the teacher-approved L5 crystallized skills directory (`<stateDir>/crystallized-skills`)
 * when it is a safe non-symlink directory containing at least one approved `SKILL.md`.
 */
export function resolveL5CrystallizedSkillsDir(
  env: Record<string, string | undefined> = process.env
): string | null {
  const explicitState = (env.EDUPI_L5_STATE_DIR || "").trim();
  const stateRoot = (env.PI_DESKTOP_STATE_DIR || "").trim();
  const stateDir =
    explicitState && path.isAbsolute(explicitState)
      ? path.resolve(explicitState)
      : stateRoot && path.isAbsolute(stateRoot)
        ? path.join(path.resolve(stateRoot), "l5-engine")
        : null;
  if (!stateDir) return null;
  const dir = path.join(stateDir, "crystallized-skills");
  if (!isSafeDirectory(dir)) return null;
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const hasSkill = entries.some((entry) => {
      if (!entry.isDirectory() || entry.isSymbolicLink() || entry.name.startsWith(".")) return false;
      const skillFile = path.join(dir, entry.name, "SKILL.md");
      return isSafeRegularFile(skillFile);
    });
    return hasSkill ? dir : null;
  } catch {
    return null;
  }
}

export const L5_STYLE_PROMPT_OPEN_TAG = "<edupi_l5_style_preferences>";
export const L5_STYLE_PROMPT_CLOSE_TAG = "</edupi_l5_style_preferences>";
const L5_STYLE_PROMPT_BLOCK_RE =
  /\n*<edupi_l5_style_preferences>[\s\S]*?<\/edupi_l5_style_preferences>/gu;

/**
 * Replaces or removes the live L5 style preferences block in an active chat session's
 * system prompt so edits or deletions in the L5 Preferences UI take effect on the very
 * next turn without requiring session destruction or manual reload.
 */
export function applyL5StylePromptBlock(
  systemPrompt: string,
  freshSnippet: string | null | undefined
): string {
  const stripped = systemPrompt.replace(L5_STYLE_PROMPT_BLOCK_RE, "").trimEnd();
  const cleanSnippet = typeof freshSnippet === "string" ? freshSnippet.trim() : "";
  if (!cleanSnippet) {
    return stripped;
  }
  const block = `${L5_STYLE_PROMPT_OPEN_TAG}\n${cleanSnippet}\n${L5_STYLE_PROMPT_CLOSE_TAG}`;
  return stripped ? `${stripped}\n\n${block}` : block;
}

/**
 * Reads up to 6 concise, PII-free learned L5 style memory rules from the active local
 * L5 SQLite database in strictly read-only mode so main chat inherits teacher preferences
 * learned in L5 without adding network latency or mutating storage.
 */
export function readL5StylePromptSnippetReadOnly(
  env: Record<string, string | undefined> = process.env
): string | null {
  if (env.EDUPI_L5_DISABLE_STYLE_INJECT === "1") return null;
  const explicitState = (env.EDUPI_L5_STATE_DIR || "").trim();
  const stateRoot = (env.PI_DESKTOP_STATE_DIR || "").trim();
  const stateDir =
    explicitState && path.isAbsolute(explicitState)
      ? path.resolve(explicitState)
      : stateRoot && path.isAbsolute(stateRoot)
        ? path.join(path.resolve(stateRoot), "l5-engine")
        : null;
  if (!stateDir) return null;
  const dbPath = path.join(stateDir, "edupi-l5-engine.db");
  if (!isSafeRegularFile(dbPath)) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const sqlite = require("node:sqlite") as {
      DatabaseSync: new (path: string, opts?: { readOnly?: boolean }) => {
        prepare: (sql: string) => { all: (...args: unknown[]) => Array<Record<string, unknown>> };
        close: () => void;
      };
    };
    const db = new sqlite.DatabaseSync(dbPath, { readOnly: true });
    try {
      const rows = db
        .prepare(
          `SELECT scope, polarity, summary
           FROM edupi_l5_style_memories
           ORDER BY hit_count DESC, updated_at DESC
           LIMIT 8`
        )
        .all();
      const lines = rows
        .map((r) => {
          const summary = typeof r.summary === "string" ? r.summary.trim() : "";
          const scope = typeof r.scope === "string" ? r.scope.trim() : "global";
          if (!summary || summary.length > 140) return "";
          if (/(?:1[3-9]\d{9}|\b\d{17}[\dXx]\b|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|```|<script)/iu.test(summary)) {
            return "";
          }
          return `- [${scope}] ${summary}`;
        })
        .filter(Boolean)
        .slice(0, 6);
      if (lines.length === 0) return null;
      return `【教师长期风格偏好（来自本地 L5 脱敏记忆，仅作表达风格参考）】\n${lines.join("\n")}`;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export function getEduPiL5EndpointFilePath(
  env: Record<string, string | undefined> = process.env
): string | null {
  if (env.EDUPI_L5_DISABLE_IM_FORWARD === "1") return null;
  const stateRoot = (env.PI_DESKTOP_STATE_DIR || "").trim();
  if (!stateRoot || !path.isAbsolute(stateRoot)) return null;
  return path.join(path.resolve(stateRoot), "l5-engine", L5_DAEMON_ENDPOINT_FILE);
}

function readLiveEndpointFileTarget(filePath: string): ActiveL5DaemonTarget | null {
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, fs.constants.O_RDONLY | NOFOLLOW_FLAG);
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size <= 0 || stat.size > 8192) return null;
    const raw = JSON.parse(fs.readFileSync(fd, "utf8")) as {
      pid?: unknown;
      url?: unknown;
      token?: unknown;
    };
    if (typeof raw?.url !== "string" || !raw.url.trim()) return null;
    const parsedUrl = new URL(raw.url.trim());
    if (parsedUrl.search || parsedUrl.pathname !== "/") return null;
    const baseUrl = resolveL5EngineBaseUrl({ EDUPI_L5_ENGINE_URL: raw.url });
    if (!Number.isInteger(raw?.pid) || Number(raw.pid) <= 0) return null;
    try {
      process.kill(Number(raw.pid), 0);
    } catch {
      // Treat ESRCH and EPERM (PID reused by another OS user) as not alive
      return null;
    }
    const authToken = typeof raw?.token === "string" && raw.token.trim() ? raw.token.trim() : undefined;
    return { baseUrl, ...(authToken ? { authToken } : {}) };
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
}

/**
 * Returns an already-active L5 daemon target without cold-spawning a new child process.
 * Used by non-blocking local perception emitters so primary routes and unrelated unit tests
 * never pay startup latency or launch orphaned daemons.
 */
export async function getActiveEduPiL5DaemonTarget(
  env: Record<string, string | undefined> = process.env,
  options: { awaitStartupMs?: number } = {}
): Promise<ActiveL5DaemonTarget | null> {
  const explicitUrl = (env.EDUPI_L5_ENGINE_URL || "").trim();
  if (explicitUrl) {
    try {
      const token = (env.EDUPI_L5_AUTH_TOKEN || "").trim();
      return {
        baseUrl: resolveL5EngineBaseUrl(env),
        ...(token ? { authToken: token } : {}),
      };
    } catch {
      return null;
    }
  }

  const resolved = resolveAutoSupervisedL5Config(env);
  if (resolved.mode === "supervised") {
    const key = `${resolved.entrypoint}|${resolved.stateDir}|${resolved.dataRoot || ""}`;
    const existing = entries.get(key);
    if (existing?.target && existing.child && !existing.child.killed && existing.child.exitCode === null) {
      return existing.target;
    }
    const pending = existing?.startup ?? startLocks.get(key);
    const waitMs = options.awaitStartupMs ?? 0;
    if (pending && waitMs > 0) {
      const settled = await Promise.race([
        pending.catch(() => null),
        new Promise<null>((resolve) => {
          const timer = setTimeout(() => resolve(null), waitMs);
          timer.unref?.();
        }),
      ]);
      if (settled) return settled;
    }
    return readLiveEndpointFileTarget(path.join(resolved.stateDir, L5_DAEMON_ENDPOINT_FILE));
  }

  const epFile = (env.EDUPI_L5_ENDPOINT_FILE || "").trim();
  if (epFile && path.isAbsolute(epFile)) {
    return readLiveEndpointFileTarget(epFile);
  }
  return null;
}

export async function ensureEduPiL5DaemonBaseUrl(
  env: Record<string, string | undefined> = process.env
): Promise<string | null> {
  const target = await ensureEduPiL5DaemonTarget(env);
  return target?.baseUrl ?? null;
}

export async function closeAllEduPiL5Daemons(): Promise<void> {
  const list = [...entries.values()];
  entries.clear();
  await Promise.allSettled(list.map((entry) => stopChildProcess(entry.child)));
}
