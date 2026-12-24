// EduPi Server-Side AES-256-GCM Envelope Encryption + Beta BYOK Quota & Owner Exemption Engine
// Protects all external beta user API keys at rest (zero plaintext in DB) and prevents bill leakage
// while guaranteeing ZERO restriction on the owner's account/workspace.

import { validateSafeExternalWssUrl } from "./security-guards.ts";

// deno-lint-ignore no-explicit-any
type AdminDb = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Row = Record<string, unknown>;

export const VOICE_REALTIME_PROFILE_KEY = "__voice_realtime__";

export type VoiceRealtimeProtocol =
  | "openai-ga"
  | "openai-beta"
  | "qwen-omni-native"
  | "qwen-text-tts";

export type VoiceRealtimeProviderId = "openai-mini" | "openai-pro" | "qwen" | "custom";

export interface VoiceRealtimeCustomStored {
  label?: string | null;
  protocol: VoiceRealtimeProtocol;
  ws_url: string;
  model_id: string;
  voice: string;
  api_key?: string | null;
  use_beta_header?: boolean;
  updated_at?: string | null;
}

export interface VoiceRealtimeConfigStored {
  active_provider: VoiceRealtimeProviderId;
  active_voice?: string | null;
  custom?: VoiceRealtimeCustomStored | null;
  updated_at?: string | null;
}

export interface VoiceRealtimeCustomSanitized {
  label: string | null;
  protocol: VoiceRealtimeProtocol;
  ws_url: string;
  model_id: string;
  voice: string;
  has_api_key: boolean;
  api_key_masked: string | null;
  use_beta_header: boolean;
  updated_at: string | null;
}

export interface VoiceRealtimeConfigSanitized {
  active_provider: VoiceRealtimeProviderId;
  active_voice: string | null;
  custom: VoiceRealtimeCustomSanitized | null;
  updated_at: string | null;
}

export function normalizeVoiceRealtimeProtocol(raw: unknown): VoiceRealtimeProtocol {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (s === "openai-beta" || s === "qwen-omni-native" || s === "qwen-text-tts") {
    return s;
  }
  return "openai-ga";
}

export function normalizeVoiceRealtimeProvider(raw: unknown): VoiceRealtimeProviderId {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (s === "openai-pro" || s === "qwen" || s === "custom") {
    return s;
  }
  return "openai-mini";
}

export function parseVoiceRealtimeConfigFromSavedProfiles(
  rawSavedProfiles: unknown,
): VoiceRealtimeConfigStored | null {
  if (!rawSavedProfiles || typeof rawSavedProfiles !== "object" || Array.isArray(rawSavedProfiles)) {
    return null;
  }
  const slot = (rawSavedProfiles as Record<string, unknown>)[VOICE_REALTIME_PROFILE_KEY];
  if (!slot || typeof slot !== "object" || Array.isArray(slot)) {
    return null;
  }
  const obj = slot as Record<string, unknown>;
  let custom: VoiceRealtimeCustomStored | null = null;
  if (obj.custom && typeof obj.custom === "object" && !Array.isArray(obj.custom)) {
    const c = obj.custom as Record<string, unknown>;
    const wsUrl = typeof c.ws_url === "string" ? c.ws_url.trim() : "";
    const modelId = typeof c.model_id === "string" ? c.model_id.trim() : "";
    const voice = typeof c.voice === "string" ? c.voice.trim() : "";
    if (wsUrl || modelId) {
      custom = {
        label: typeof c.label === "string" && c.label.trim() ? c.label.trim().slice(0, 60) : null,
        protocol: normalizeVoiceRealtimeProtocol(c.protocol),
        ws_url: wsUrl,
        model_id: modelId,
        voice,
        api_key: typeof c.api_key === "string" && c.api_key.trim() ? c.api_key.trim() : null,
        use_beta_header: c.use_beta_header === true,
        updated_at: typeof c.updated_at === "string" ? c.updated_at : null,
      };
    }
  }
  return {
    active_provider: normalizeVoiceRealtimeProvider(obj.active_provider),
    active_voice: typeof obj.active_voice === "string" && obj.active_voice.trim() ? obj.active_voice.trim().slice(0, 80) : null,
    custom,
    updated_at: typeof obj.updated_at === "string" ? obj.updated_at : null,
  };
}

export async function sanitizeVoiceRealtimeConfigForClient(
  stored: VoiceRealtimeConfigStored | null,
): Promise<VoiceRealtimeConfigSanitized> {
  if (!stored) {
    return {
      active_provider: "openai-mini",
      active_voice: null,
      custom: null,
      updated_at: null,
    };
  }
  let custom: VoiceRealtimeCustomSanitized | null = null;
  if (stored.custom) {
    const plain = await decryptSecret(stored.custom.api_key);
    custom = {
      label: stored.custom.label || null,
      protocol: stored.custom.protocol,
      ws_url: stored.custom.ws_url,
      model_id: stored.custom.model_id,
      voice: stored.custom.voice || "",
      has_api_key: Boolean(plain),
      api_key_masked: maskPlainSecret(plain),
      use_beta_header: Boolean(stored.custom.use_beta_header),
      updated_at: stored.custom.updated_at || null,
    };
  }
  return {
    active_provider: stored.active_provider,
    active_voice: stored.active_voice || null,
    custom,
    updated_at: stored.updated_at || null,
  };
}

const ENC_PREFIX = "enc:v1:";
const OWNER_WORKSPACE_IDS = new Set([
  "03993cf6-eb11-4039-a161-09060a5a2d85",
]);
const DEFAULT_OWNER_EMAILS = new Set([
  "pigou@edupi.local",
]);

let cachedAesKeyPromise: Promise<CryptoKey> | null = null;

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function readRuntimeEnv(key: string): string {
  const denoEnv = (globalThis as { Deno?: { env?: { get?: (k: string) => string | undefined } } })
    .Deno?.env;
  if (denoEnv && typeof denoEnv.get === "function") {
    return (denoEnv.get(key) || "").trim();
  }
  const procEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } })
    .process?.env;
  return (procEnv?.[key] || "").trim();
}

async function getAesKey(): Promise<CryptoKey> {
  if (!cachedAesKeyPromise) {
    cachedAesKeyPromise = (async () => {
      const explicit = readRuntimeEnv("EDUPI_KEY_ENCRYPTION_SECRET");
      const fallback = readRuntimeEnv("SUPABASE_SERVICE_ROLE_KEY");
      const isCloudRuntime = Boolean(readRuntimeEnv("SUPABASE_URL"));
      if (!explicit && !fallback && isCloudRuntime) {
        throw new Error("Missing EDUPI_KEY_ENCRYPTION_SECRET / SUPABASE_SERVICE_ROLE_KEY");
      }
      const material = explicit || `${fallback || "edupi-local-unit-test-only"}::edupi-aes256gcm-v1`;
      const hashBuf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(material));
      return await crypto.subtle.importKey(
        "raw",
        hashBuf,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"],
      );
    })();
  }
  return cachedAesKeyPromise;
}

export function isEncryptedSecret(value: string | null | undefined): boolean {
  return typeof value === "string" && value.startsWith(ENC_PREFIX);
}

const NON_SENSITIVE_CREDENTIAL_KEYS = new Set([
  "authmode",
  "auth_mode",
  "expiresat",
  "expires_at",
  "connectedat",
  "connected_at",
  "updatedat",
  "updated_at",
  "createdat",
  "created_at",
  "clientid",
  "client_id",
  "redirecturi",
  "redirect_uri",
  "tokenendpoint",
  "token_endpoint",
  "scope",
  "classid",
  "class_id",
  "classname",
  "class_name",
  "schoolid",
  "school_id",
  "gradecode",
  "grade_code",
  "phasecode",
  "phase_code",
  "subjectcode",
  "subject_code",
  "corpid",
  "corp_id",
  "agentid",
  "agent_id",
  "appid",
  "app_id",
  "provider",
  "mode",
  "region",
  "baseurl",
  "base_url",
  "endpoint",
  "username",
  "user_name",
  "account",
  "email",
  "label",
  "type",
  "host",
  "port",
  "repo",
  "owner",
  "space_id",
  "database_id",
  "chat_id",
  "channel_id",
]);

const SAFE_PLAIN_HEADER_KEYS = new Set([
  "content-type",
  "accept",
  "accept-language",
  "accept-encoding",
  "user-agent",
  "origin",
  "referer",
  "cache-control",
  "x-request-id",
]);

const SENSITIVE_CREDENTIAL_KEY_RE =
  /(?:token|secret|cookie|password|passwd|pwd|apikey|api_key|key|auth|sign|webhook|bearer|credential|session|private|pat|jwt|ticket|mcpurl|mcp_url)/iu;

export function isSensitiveCredentialKey(
  key: string,
  mode: "credentials" | "headers" = "credentials",
): boolean {
  const clean = String(key || "").trim().toLowerCase();
  if (!clean) return false;
  if (mode === "headers") {
    return !SAFE_PLAIN_HEADER_KEYS.has(clean);
  }
  if (NON_SENSITIVE_CREDENTIAL_KEYS.has(clean)) return false;
  return SENSITIVE_CREDENTIAL_KEY_RE.test(clean);
}

/**
 * M83-B: Field-level AES-256-GCM encryption for workspace_connectors.credentials_json
 * and workspace_mcp_servers.headers_json. Preserves non-secret metadata in plaintext
 * and leaves already-encrypted `enc:v1:` strings untouched (idempotent).
 */
export async function encryptCredentialRecord<T extends object>(
  raw: T | null | undefined,
  mode: "credentials" | "headers" = "credentials",
): Promise<T> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {} as T;
  }
  const out: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v !== "string") continue;
    const trimmed = v.trim();
    if (!trimmed) continue;
    if (!isSensitiveCredentialKey(k, mode)) continue;
    if (isEncryptedSecret(trimmed)) {
      out[k] = trimmed;
    } else {
      out[k] = (await encryptSecret(trimmed)) ?? trimmed;
    }
  }
  return out as T;
}

/**
 * M83-B: Transparent field-level AES-256-GCM decryption for credentials_json / headers_json.
 * Seamlessly supports legacy plaintext values alongside `enc:v1:` ciphertexts.
 */
export async function decryptCredentialRecord<T extends object>(
  raw: T | null | undefined,
): Promise<T> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {} as T;
  }
  const out: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v !== "string") continue;
    if (!isEncryptedSecret(v)) continue;
    const plain = await decryptSecret(v);
    out[k] = plain ?? "";
  }
  return out as T;
}

export function hasPlaintextCredentialValues(
  raw: object | null | undefined,
  mode: "credentials" | "headers" = "credentials",
): boolean {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v !== "string") continue;
    const trimmed = v.trim();
    if (!trimmed) continue;
    if (isSensitiveCredentialKey(k, mode) && !isEncryptedSecret(trimmed)) {
      return true;
    }
  }
  return false;
}

export async function encryptSecret(plain: string | null | undefined): Promise<string | null> {
  const clean = typeof plain === "string" ? plain.trim() : "";
  if (!clean) return null;
  if (clean.startsWith(ENC_PREFIX)) return clean;
  const key = await getAesKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(clean);
  const cipherBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
  return `${ENC_PREFIX}${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(cipherBuf))}`;
}

export async function decryptSecret(stored: string | null | undefined): Promise<string | null> {
  const clean = typeof stored === "string" ? stored.trim() : "";
  if (!clean) return null;
  if (!clean.startsWith(ENC_PREFIX)) {
    // Legacy plaintext backward compatibility (will be upgraded to AES-256-GCM on save/migrate)
    return clean;
  }
  const rest = clean.slice(ENC_PREFIX.length);
  const colonIdx = rest.indexOf(":");
  if (colonIdx <= 0) return null;
  const ivB64 = rest.slice(0, colonIdx);
  const ctB64 = rest.slice(colonIdx + 1);
  try {
    const key = await getAesKey();
    const iv = base64ToBytes(ivB64);
    const ct = base64ToBytes(ctB64);
    const plainBuf = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      ct as BufferSource,
    );
    const decoded = new TextDecoder().decode(plainBuf).trim();
    return decoded || null;
  } catch {
    return null;
  }
}

export function maskPlainSecret(plain: string | null | undefined): string | null {
  const clean = typeof plain === "string" ? plain.trim() : "";
  if (!clean) return null;
  if (clean.length <= 8) return `${clean.slice(0, 2)}••••`;
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

// ============================================================================
// OWNER EXEMPTION + BETA BYOK / VOICE QUOTA POLICY
// ============================================================================
export interface WorkspaceQuotaPolicy {
  workspace_id: string;
  is_owner: boolean;
  billing_tier: "owner" | "beta_byok" | "beta_sponsored";
  require_byok: boolean;
  allow_server_default_llm: boolean;
  allow_server_default_image: boolean;
  voice_trial_limit: number;
  voice_calls_used: number;
  voice_daily_limit: number;
  voice_calls_today: number;
  voice_trial_remaining: number;
  invite_label: string | null;
}

function getOwnerEmailSet(): Set<string> {
  const set = new Set<string>(DEFAULT_OWNER_EMAILS);
  const envRaw = Deno.env.get("EDUPI_OWNER_EMAILS")?.trim() || "";
  for (const part of envRaw.split(/[,;\s]+/)) {
    const clean = part.trim().toLowerCase();
    if (clean) set.add(clean);
  }
  return set;
}

export function isReservedOwnerEmail(userEmail?: string | null): boolean {
  const em = (userEmail || "").trim().toLowerCase();
  return Boolean(em && getOwnerEmailSet().has(em));
}

export function isOwnerIdentity(workspaceId: string, userEmail?: string | null): boolean {
  if (OWNER_WORKSPACE_IDS.has(workspaceId)) return true;
  return isReservedOwnerEmail(userEmail);
}

function getBeijingDateIso(): string {
  const bj = new Date(Date.now() + 8 * 3600_000);
  return bj.toISOString().slice(0, 10);
}

export async function resolveWorkspaceQuotaPolicy(
  adminDb: AdminDb,
  workspaceId: string,
  userEmail?: string | null,
): Promise<WorkspaceQuotaPolicy> {
  const ownerByIdentity = isOwnerIdentity(workspaceId, userEmail);
  const { data } = await adminDb
    .from("workspace_beta_quotas")
    .select("*")
    .eq("workspace_id", workspaceId)
    .maybeSingle();

  const today = getBeijingDateIso();

  if (ownerByIdentity || data?.billing_tier === "owner") {
    return {
      workspace_id: workspaceId,
      is_owner: true,
      billing_tier: "owner",
      require_byok: false,
      allow_server_default_llm: true,
      allow_server_default_image: true,
      voice_trial_limit: 999999,
      voice_calls_used: Number(data?.voice_calls_used || 0),
      voice_daily_limit: 999999,
      voice_calls_today: data?.voice_today_date === today ? Number(data?.voice_calls_today || 0) : 0,
      voice_trial_remaining: 999999,
      invite_label: (data?.invite_label as string | null) || "Owner（不限流）",
    };
  }

  // Non-owner defaults strictly to beta_byok (must supply own LLM/Image API key, capped voice trial calls)
  const tier: "beta_byok" | "beta_sponsored" =
    data?.billing_tier === "beta_sponsored" ? "beta_sponsored" : "beta_byok";
  const requireByok = data ? Boolean(data.require_byok) : true;
  const trialLimit = data ? Math.max(0, Number(data.voice_trial_limit ?? 3)) : 3;
  const used = data ? Math.max(0, Number(data.voice_calls_used ?? 0)) : 0;
  const dailyLimit = data ? Math.max(0, Number(data.voice_daily_limit ?? 3)) : 3;
  const todayUsed = data && data.voice_today_date === today ? Math.max(0, Number(data.voice_calls_today ?? 0)) : 0;
  const remainingTotal = Math.max(0, trialLimit - used);
  const remainingToday = Math.max(0, dailyLimit - todayUsed);

  return {
    workspace_id: workspaceId,
    is_owner: false,
    billing_tier: tier,
    require_byok: requireByok,
    allow_server_default_llm: !requireByok && tier === "beta_sponsored",
    allow_server_default_image: !requireByok && tier === "beta_sponsored",
    voice_trial_limit: trialLimit,
    voice_calls_used: used,
    voice_daily_limit: dailyLimit,
    voice_calls_today: todayUsed,
    voice_trial_remaining: Math.min(remainingTotal, remainingToday),
    invite_label: (data?.invite_label as string | null) || "内测用户（自带 Key）",
  };
}

export async function authorizeAndConsumeVoiceCall(params: {
  adminDb: AdminDb;
  workspaceId: string;
  userEmail?: string | null;
  requestedProvider?: string | null;
  requestedKind?: string | null;
  consumeQuota?: boolean;
}): Promise<{
  allowed: boolean;
  code?: string;
  error?: string;
  billing_tier: string;
  is_owner: boolean;
  using_custom_key: boolean;
  allow_server_fallback: boolean;
  custom_api_key: string | null;
  effective_kind: "openai" | "qwen" | "custom";
  custom_realtime?: {
    label: string | null;
    protocol: VoiceRealtimeProtocol;
    ws_url: string;
    model_id: string;
    voice: string;
    use_beta_header: boolean;
  } | null;
  trial_remaining: number;
  voice_calls_used: number;
  voice_trial_limit: number;
  reason?: string;
}> {
  const { adminDb, workspaceId, userEmail } = params;
  const policy = await resolveWorkspaceQuotaPolicy(adminDb, workspaceId, userEmail);

  // Load workspace's decrypted custom voice keys
  const { data: aiRow } = await adminDb
    .from("workspace_ai_settings")
    .select("provider,api_key,saved_profiles,voice_openai_api_key,voice_qwen_api_key")
    .eq("workspace_id", workspaceId)
    .maybeSingle();

  const customOpenAiVoiceKey = await decryptSecret(aiRow?.voice_openai_api_key);
  const customQwenVoiceKey = await decryptSecret(aiRow?.voice_qwen_api_key);
  const wantCustom =
    params.requestedKind === "custom" ||
    String(params.requestedProvider || "").trim().toLowerCase() === "custom";

  if (wantCustom) {
    const voiceCfg = parseVoiceRealtimeConfigFromSavedProfiles(aiRow?.saved_profiles);
    const customSpec = voiceCfg?.custom;
    if (!customSpec || !customSpec.ws_url || !customSpec.model_id) {
      const msg = "尚未完成自定义实时语音双工配置，请在设置「实时语音双工模型」中填写 WSS 地址与模型 ID。";
      return {
        allowed: false,
        code: "custom_voice_unconfigured",
        error: msg,
        reason: msg,
        billing_tier: policy.billing_tier,
        is_owner: policy.is_owner,
        using_custom_key: false,
        allow_server_fallback: false,
        custom_api_key: null,
        effective_kind: "custom",
        custom_realtime: null,
        trial_remaining: policy.voice_trial_remaining,
        voice_calls_used: policy.voice_calls_used,
        voice_trial_limit: policy.voice_trial_limit,
      };
    }
    let validatedWsUrl: string;
    let hostLower = "";
    try {
      validatedWsUrl = validateSafeExternalWssUrl(customSpec.ws_url, "自定义语音 WSS 地址");
      hostLower = new URL(validatedWsUrl).hostname.toLowerCase();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "自定义语音 WSS 地址无效或不安全";
      return {
        allowed: false,
        code: "custom_voice_invalid_url",
        error: msg,
        reason: msg,
        billing_tier: policy.billing_tier,
        is_owner: policy.is_owner,
        using_custom_key: false,
        allow_server_fallback: false,
        custom_api_key: null,
        effective_kind: "custom",
        custom_realtime: null,
        trial_remaining: policy.voice_trial_remaining,
        voice_calls_used: policy.voice_calls_used,
        voice_trial_limit: policy.voice_trial_limit,
      };
    }

    let decryptedCustomKey = await decryptSecret(customSpec.api_key);
    // Strict official-host convenience only: NEVER reuse OpenAI/Qwen keys on third-party proxy domains!
    if (!decryptedCustomKey && hostLower === "api.openai.com" && customOpenAiVoiceKey) {
      decryptedCustomKey = customOpenAiVoiceKey;
    } else if (
      !decryptedCustomKey &&
      (hostLower === "dashscope.aliyuncs.com" || hostLower === "dashscope-intl.aliyuncs.com") &&
      customQwenVoiceKey
    ) {
      decryptedCustomKey = customQwenVoiceKey;
    }

    if (!decryptedCustomKey) {
      const msg = "自定义实时语音模型缺少 API Key，请在「实时语音双工模型」中填写后重试。";
      return {
        allowed: false,
        code: "custom_voice_key_required",
        error: msg,
        reason: msg,
        billing_tier: policy.billing_tier,
        is_owner: policy.is_owner,
        using_custom_key: false,
        allow_server_fallback: false,
        custom_api_key: null,
        effective_kind: "custom",
        custom_realtime: null,
        trial_remaining: policy.voice_trial_remaining,
        voice_calls_used: policy.voice_calls_used,
        voice_trial_limit: policy.voice_trial_limit,
      };
    }

    return {
      allowed: true,
      billing_tier: policy.billing_tier,
      is_owner: policy.is_owner,
      using_custom_key: true,
      allow_server_fallback: false,
      custom_api_key: decryptedCustomKey,
      effective_kind: "custom",
      custom_realtime: {
        label: customSpec.label || null,
        protocol: customSpec.protocol,
        ws_url: validatedWsUrl,
        model_id: customSpec.model_id,
        voice: customSpec.voice || "",
        use_beta_header: Boolean(customSpec.use_beta_header),
      },
      trial_remaining: policy.voice_trial_remaining,
      voice_calls_used: policy.voice_calls_used,
      voice_trial_limit: policy.voice_trial_limit,
    };
  }

  const wantKind: "openai" | "qwen" = params.requestedKind === "qwen" || String(params.requestedProvider || "").includes("qwen")
    ? "qwen"
    : "openai";

  // 1. If user provided their OWN voice key matching requested provider -> UNLIMITED, ZERO server fallback!
  if (wantKind === "openai" && customOpenAiVoiceKey) {
    return {
      allowed: true,
      billing_tier: policy.billing_tier,
      is_owner: policy.is_owner,
      using_custom_key: true,
      allow_server_fallback: policy.is_owner,
      custom_api_key: customOpenAiVoiceKey,
      effective_kind: "openai",
      trial_remaining: policy.voice_trial_remaining,
      voice_calls_used: policy.voice_calls_used,
      voice_trial_limit: policy.voice_trial_limit,
    };
  }
  if (wantKind === "qwen" && customQwenVoiceKey) {
    return {
      allowed: true,
      billing_tier: policy.billing_tier,
      is_owner: policy.is_owner,
      using_custom_key: true,
      allow_server_fallback: policy.is_owner,
      custom_api_key: customQwenVoiceKey,
      effective_kind: "qwen",
      trial_remaining: policy.voice_trial_remaining,
      voice_calls_used: policy.voice_calls_used,
      voice_trial_limit: policy.voice_trial_limit,
    };
  }
  // Cross-provider fallback ONLY when user supplied their own alternate voice key — NEVER fall back to server keys!
  if (!policy.is_owner && (customOpenAiVoiceKey || customQwenVoiceKey)) {
    const effKind = customOpenAiVoiceKey ? "openai" : "qwen";
    return {
      allowed: true,
      billing_tier: policy.billing_tier,
      is_owner: false,
      using_custom_key: true,
      allow_server_fallback: false,
      custom_api_key: customOpenAiVoiceKey || customQwenVoiceKey,
      effective_kind: effKind,
      trial_remaining: policy.voice_trial_remaining,
      voice_calls_used: policy.voice_calls_used,
      voice_trial_limit: policy.voice_trial_limit,
    };
  }

  // 2. Owner exemption: NEVER limited!
  if (policy.is_owner) {
    return {
      allowed: true,
      billing_tier: "owner",
      is_owner: true,
      using_custom_key: false,
      allow_server_fallback: true,
      custom_api_key: null,
      effective_kind: wantKind,
      trial_remaining: 999999,
      voice_calls_used: policy.voice_calls_used,
      voice_trial_limit: 999999,
    };
  }

  // 3. Beta user without own voice key: enforce strict atomic trial cap!
  const quotaExceededMsg = policy.voice_trial_limit === 0
    ? "内测版实时语音需自备 API Key。请在「AI 模型与密钥」中填入您的 OpenAI 或阿里云通义 API Key 后即可不限次通话。"
    : `您的内测免费实时语音体验（共 ${policy.voice_trial_limit} 次）已用完。填入您自己的 OpenAI 或阿里云通义 API Key 后即可继续不限次通话。`;

  if (policy.voice_trial_remaining <= 0) {
    return {
      allowed: false,
      code: "voice_quota_exceeded",
      error: quotaExceededMsg,
      reason: quotaExceededMsg,
      billing_tier: policy.billing_tier,
      is_owner: false,
      using_custom_key: false,
      allow_server_fallback: false,
      custom_api_key: null,
      effective_kind: wantKind,
      trial_remaining: 0,
      voice_calls_used: policy.voice_calls_used,
      voice_trial_limit: policy.voice_trial_limit,
    };
  }

  const today = getBeijingDateIso();
  let nextUsed = policy.voice_calls_used;
  let nextRemaining = policy.voice_trial_remaining;
  let effectiveLimit = policy.voice_trial_limit;

  if (params.consumeQuota !== false) {
    const { data: rpcRows, error: rpcErr } = await adminDb.rpc("consume_voice_trial_call", {
      p_workspace_id: workspaceId,
      p_today: today,
      p_default_trial_limit: policy.voice_trial_limit,
      p_default_daily_limit: policy.voice_daily_limit,
      p_billing_tier: policy.billing_tier,
      p_require_byok: policy.require_byok,
    });
    const row = Array.isArray(rpcRows) && rpcRows.length > 0 ? (rpcRows[0] as Row) : null;
    if (rpcErr || !row) {
      const failMsg = "语音配额核验暂不可用，请稍后重试或配置您自己的语音 API Key";
      return {
        allowed: false,
        code: "voice_quota_unavailable",
        error: failMsg,
        reason: failMsg,
        billing_tier: policy.billing_tier,
        is_owner: false,
        using_custom_key: false,
        allow_server_fallback: false,
        custom_api_key: null,
        effective_kind: wantKind,
        trial_remaining: 0,
        voice_calls_used: policy.voice_calls_used,
        voice_trial_limit: policy.voice_trial_limit,
      };
    }
    if (row.allowed !== true) {
      return {
        allowed: false,
        code: "voice_quota_exceeded",
        error: quotaExceededMsg,
        reason: quotaExceededMsg,
        billing_tier: policy.billing_tier,
        is_owner: false,
        using_custom_key: false,
        allow_server_fallback: false,
        custom_api_key: null,
        effective_kind: wantKind,
        trial_remaining: 0,
        voice_calls_used: Number(row.voice_calls_used ?? policy.voice_calls_used),
        voice_trial_limit: Number(row.voice_trial_limit ?? policy.voice_trial_limit),
      };
    }
    nextUsed = Number(row.voice_calls_used ?? policy.voice_calls_used + 1);
    effectiveLimit = Number(row.voice_trial_limit ?? policy.voice_trial_limit);
    nextRemaining = Math.max(0, Number(row.trial_remaining ?? 0));
  }

  return {
    allowed: true,
    billing_tier: policy.billing_tier,
    is_owner: false,
    using_custom_key: false,
    allow_server_fallback: true,
    custom_api_key: null,
    effective_kind: wantKind,
    trial_remaining: nextRemaining,
    voice_calls_used: nextUsed,
    voice_trial_limit: effectiveLimit,
  };
}

// ============================================================================
// ONE-SHOT MIGRATION: ENCRYPT ALL EXISTING PLAINTEXT KEYS IN DB
// ============================================================================
export async function migratePlaintextWorkspaceKeys(adminDb: AdminDb): Promise<{
  scanned: number;
  encrypted_rows: number;
  connectors_scanned: number;
  connectors_encrypted: number;
  mcp_scanned: number;
  mcp_encrypted: number;
}> {
  const { data } = await adminDb
    .from("workspace_ai_settings")
    .select("workspace_id,api_key,saved_profiles,voice_openai_api_key,voice_qwen_api_key,image_api_key");
  const rows = Array.isArray(data) ? (data as Row[]) : [];
  let encryptedRows = 0;

  for (const r of rows) {
    let changed = false;
    let nextApiKey = typeof r.api_key === "string" ? r.api_key.trim() : null;
    if (nextApiKey && !isEncryptedSecret(nextApiKey)) {
      nextApiKey = await encryptSecret(nextApiKey);
      changed = true;
    }

    let nextVoiceOpenAi = typeof r.voice_openai_api_key === "string" ? r.voice_openai_api_key.trim() : null;
    if (nextVoiceOpenAi && !isEncryptedSecret(nextVoiceOpenAi)) {
      nextVoiceOpenAi = await encryptSecret(nextVoiceOpenAi);
      changed = true;
    }

    let nextVoiceQwen = typeof r.voice_qwen_api_key === "string" ? r.voice_qwen_api_key.trim() : null;
    if (nextVoiceQwen && !isEncryptedSecret(nextVoiceQwen)) {
      nextVoiceQwen = await encryptSecret(nextVoiceQwen);
      changed = true;
    }

    let nextImageKey = typeof r.image_api_key === "string" ? r.image_api_key.trim() : null;
    if (nextImageKey && !isEncryptedSecret(nextImageKey)) {
      nextImageKey = await encryptSecret(nextImageKey);
      changed = true;
    }

    const rawProfiles = r.saved_profiles && typeof r.saved_profiles === "object" && !Array.isArray(r.saved_profiles)
      ? (r.saved_profiles as Record<string, Row>)
      : {};
    const nextProfiles: Record<string, Row> = {};
    for (const [k, v] of Object.entries(rawProfiles)) {
      if (!v || typeof v !== "object") continue;
      const copy = { ...v };
      if (typeof copy.api_key === "string" && copy.api_key.trim() && !isEncryptedSecret(copy.api_key)) {
        copy.api_key = await encryptSecret(copy.api_key);
        changed = true;
      }
      if (k === VOICE_REALTIME_PROFILE_KEY && copy.custom && typeof copy.custom === "object" && !Array.isArray(copy.custom)) {
        const customCopy = { ...(copy.custom as Row) };
        if (typeof customCopy.api_key === "string" && customCopy.api_key.trim() && !isEncryptedSecret(customCopy.api_key)) {
          customCopy.api_key = await encryptSecret(customCopy.api_key);
          copy.custom = customCopy;
          changed = true;
        }
      }
      nextProfiles[k] = copy;
    }

    if (changed) {
      await adminDb
        .from("workspace_ai_settings")
        .update({
          api_key: nextApiKey,
          saved_profiles: nextProfiles,
          voice_openai_api_key: nextVoiceOpenAi,
          voice_qwen_api_key: nextVoiceQwen,
          image_api_key: nextImageKey,
          encryption_version: 2,
          updated_at: new Date().toISOString(),
        })
        .eq("workspace_id", r.workspace_id);
      encryptedRows += 1;
    }
  }
  const { data: connData } = await adminDb
    .from("workspace_connectors")
    .select("workspace_id,connector_id,credentials_json");
  const connRows = Array.isArray(connData) ? (connData as Row[]) : [];
  let connectorsEncrypted = 0;

  for (const c of connRows) {
    const rawCreds = c.credentials_json && typeof c.credentials_json === "object" && !Array.isArray(c.credentials_json)
      ? (c.credentials_json as Record<string, unknown>)
      : null;
    if (!rawCreds || !hasPlaintextCredentialValues(rawCreds, "credentials")) continue;
    const encryptedCreds = await encryptCredentialRecord(rawCreds, "credentials");
    await adminDb
      .from("workspace_connectors")
      .update({
        credentials_json: encryptedCreds,
        updated_at: new Date().toISOString(),
      })
      .eq("workspace_id", c.workspace_id)
      .eq("connector_id", c.connector_id);
    connectorsEncrypted += 1;
  }

  const { data: mcpData } = await adminDb
    .from("workspace_mcp_servers")
    .select("workspace_id,server_id,headers_json");
  const mcpRows = Array.isArray(mcpData) ? (mcpData as Row[]) : [];
  let mcpEncrypted = 0;

  for (const m of mcpRows) {
    const rawHeaders = m.headers_json && typeof m.headers_json === "object" && !Array.isArray(m.headers_json)
      ? (m.headers_json as Record<string, unknown>)
      : null;
    if (!rawHeaders || !hasPlaintextCredentialValues(rawHeaders, "headers")) continue;
    const encryptedHeaders = await encryptCredentialRecord(rawHeaders, "headers");
    await adminDb
      .from("workspace_mcp_servers")
      .update({
        headers_json: encryptedHeaders,
        updated_at: new Date().toISOString(),
      })
      .eq("workspace_id", m.workspace_id)
      .eq("server_id", m.server_id);
    mcpEncrypted += 1;
  }

  return {
    scanned: rows.length,
    encrypted_rows: encryptedRows,
    connectors_scanned: connRows.length,
    connectors_encrypted: connectorsEncrypted,
    mcp_scanned: mcpRows.length,
    mcp_encrypted: mcpEncrypted,
  };
}

// ============================================================================
// OWNER-ONLY BETA SEAT MANAGEMENT (UP TO 10+ TESTERS)
// ============================================================================
export async function listBetaWorkspacesForOwner(adminDb: AdminDb, adminClient: AdminDb) {
  const [wsRes, memRes, quotaRes, aiRes, usersRes] = await Promise.all([
    adminDb.from("workspaces").select("id,created_at").order("created_at", { ascending: false }).limit(50),
    adminDb.from("workspace_members").select("workspace_id,account_id,role").is("revoked_at", null).limit(100),
    adminDb.from("workspace_beta_quotas").select("*").limit(100),
    adminDb
      .from("workspace_ai_settings")
      .select("workspace_id,provider,model_id,api_key,saved_profiles,voice_openai_api_key,voice_qwen_api_key,image_api_key,encryption_version")
      .limit(100),
    adminClient.auth.admin.listUsers({ page: 1, perPage: 100 }),
  ]);

  const userById = new Map<string, { email: string; created_at: string }>();
  for (const u of (usersRes?.data?.users || []) as Row[]) {
    userById.set(String(u.id || ""), {
      email: String(u.email || ""),
      created_at: String(u.created_at || ""),
    });
  }
  const quotaByWs = new Map<string, Row>();
  for (const q of (quotaRes.data || []) as Row[]) quotaByWs.set(String(q.workspace_id || ""), q);
  const aiByWs = new Map<string, Row>();
  for (const a of (aiRes.data || []) as Row[]) aiByWs.set(String(a.workspace_id || ""), a);
  const membersByWs = new Map<string, string[]>();
  for (const m of (memRes.data || []) as Row[]) {
    const wid = String(m.workspace_id || "");
    const u = userById.get(String(m.account_id || ""));
    if (u?.email) membersByWs.set(wid, [...(membersByWs.get(wid) || []), u.email]);
  }

  const seats = ((wsRes.data || []) as Row[]).map((ws) => {
    const wid = String(ws.id || "");
    const emails = membersByWs.get(wid) || [];
    const primaryEmail = emails[0] || "";
    const q = quotaByWs.get(wid);
    const ai = aiByWs.get(wid);
    const isOwner = isOwnerIdentity(wid, primaryEmail) || q?.billing_tier === "owner";
    const hasLlmKey = Boolean(
      (typeof ai?.api_key === "string" && ai.api_key.trim()) ||
      (ai?.saved_profiles && Object.values(ai.saved_profiles as Record<string, Row>).some((p) => Boolean(p?.api_key))),
    );
    const hasVoiceKey = Boolean(
      (typeof ai?.voice_openai_api_key === "string" && ai.voice_openai_api_key.trim()) ||
      (typeof ai?.voice_qwen_api_key === "string" && ai.voice_qwen_api_key.trim()),
    );
    const hasImageKey = Boolean(typeof ai?.image_api_key === "string" && ai.image_api_key.trim());
    const encryptedAtRest =
      (!ai?.api_key || isEncryptedSecret(String(ai.api_key))) &&
      (!ai?.voice_openai_api_key || isEncryptedSecret(String(ai.voice_openai_api_key))) &&
      (!ai?.voice_qwen_api_key || isEncryptedSecret(String(ai.voice_qwen_api_key))) &&
      (!ai?.image_api_key || isEncryptedSecret(String(ai.image_api_key)));

    return {
      workspace_id: wid,
      emails,
      is_owner: isOwner,
      billing_tier: isOwner ? "owner" : String(q?.billing_tier || "beta_byok"),
      require_byok: isOwner ? false : (q ? Boolean(q.require_byok) : true),
      voice_trial_limit: isOwner ? 999999 : Number(q?.voice_trial_limit ?? 3),
      voice_calls_used: Number(q?.voice_calls_used ?? 0),
      voice_daily_limit: isOwner ? 999999 : Number(q?.voice_daily_limit ?? 3),
      invite_label: (q?.invite_label as string | null) || (isOwner ? "Owner 主账号" : "内测用户"),
      provider: (ai?.provider as string | null) || null,
      model_id: (ai?.model_id as string | null) || null,
      has_llm_key: hasLlmKey,
      has_voice_key: hasVoiceKey,
      has_image_key: hasImageKey,
      encrypted_at_rest: encryptedAtRest,
      created_at: ws.created_at,
    };
  });

  return {
    ok: true,
    total_seats: seats.length,
    beta_seats: seats.filter((s) => !s.is_owner).length,
    seats,
    external_send: false,
  };
}

export async function createBetaAccountForOwner(params: {
  adminDb: AdminDb;
  adminClient: AdminDb;
  ownerUserId: string;
  email: string;
  password: string;
  inviteLabel?: string;
  voiceTrialLimit?: number;
  requireByok?: boolean;
}) {
  const email = params.email.trim().toLowerCase();
  const password = params.password.trim();
  if (!email.includes("@") || email.length < 5 || email.length > 120) {
    return { ok: false, error: "请输入有效的内测账号邮箱（例如 beta01@edupi.local）" };
  }
  if (password.length < 6 || password.length > 64) {
    return { ok: false, error: "内测账号密码需为 6-64 位" };
  }
  const { data: created, error: createErr } = await params.adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (createErr || !created?.user?.id) {
    return { ok: false, error: createErr?.message || "创建内测账号失败（可能邮箱已存在）" };
  }
  const newUserId = String(created.user.id);
  const supabaseUrl = (Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
  const anonKey = (Deno.env.get("SUPABASE_ANON_KEY") || "").trim();
  if (!supabaseUrl || !anonKey) {
    return { ok: false, error: "云端认证环境缺失" };
  }
  const tokenResp = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const tokenJson = (await tokenResp.json().catch(() => ({}))) as Row;
  const userJwt = typeof tokenJson.access_token === "string" ? tokenJson.access_token : "";
  if (!tokenResp.ok || !userJwt) {
    return { ok: false, error: "内测账号初始化登录态失败" };
  }
  const reqId = `beta-ws-${crypto.randomUUID().slice(0, 12)}`;
  const wsResp = await fetch(`${supabaseUrl}/rest/v1/rpc/create_workspace`, {
    method: "POST",
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${userJwt}`,
      "Content-Type": "application/json",
      "Content-Profile": "edupi",
      "Accept-Profile": "edupi",
    },
    body: JSON.stringify({ p_request_id: reqId, p_mode: "cloud" }),
  });
  const wsData = (await wsResp.json().catch(() => ({}))) as Row;
  const wsObj = wsData && typeof wsData.workspace === "object" && wsData.workspace ? (wsData.workspace as Row) : wsData;
  const wsId = String(wsObj?.id || wsData?.workspace_id || wsData?.id || "");
  if (!wsResp.ok || !wsId) {
    return { ok: false, error: String(wsData?.message || wsData?.error || "初始化内测工作区失败") };
  }
  const trialLimit = Number.isFinite(params.voiceTrialLimit)
    ? Math.max(0, Math.min(50, Math.round(Number(params.voiceTrialLimit))))
    : 3;
  const requireByok = params.requireByok !== false;
  await params.adminDb.from("workspace_beta_quotas").upsert(
    {
      workspace_id: wsId,
      billing_tier: "beta_byok",
      require_byok: requireByok,
      voice_trial_limit: trialLimit,
      voice_daily_limit: trialLimit,
      voice_calls_used: 0,
      voice_calls_today: 0,
      invite_label: (params.inviteLabel || "").trim().slice(0, 60) || email.split("@")[0],
      invited_by: params.ownerUserId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "workspace_id" },
  );
  return {
    ok: true,
    user_id: newUserId,
    email,
    workspace_id: wsId,
    require_byok: requireByok,
    voice_trial_limit: trialLimit,
    external_send: false,
  };
}

export async function getLatestAppRelease(adminDb: AdminDb) {
  const { data } = await adminDb
    .from("app_releases")
    .select("*")
    .order("build_number", { ascending: false })
    .limit(8);
  const list = Array.isArray(data) ? (data as Row[]) : [];
  return {
    ok: true,
    latest: list[0] || null,
    history: list,
    external_send: false,
  };
}

// ============================================================================
// M47 APPLE TESTFLIGHT INVITE CODES (OWNER MANAGEMENT + SELF-SERVICE REDEEM)
// ============================================================================
const INVITE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

function randomInviteSegment(len = 4): string {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  let out = "";
  for (let i = 0; i < len; i += 1) {
    out += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
  }
  return out;
}

export function normalizeBetaAccountInput(rawAccount: string):
  | { ok: true; loginAccount: string; email: string }
  | { ok: false; error: string } {
  const trimmed = rawAccount.trim().toLowerCase();
  if (!trimmed) {
    return { ok: false, error: "请输入您想使用的账号名或邮箱" };
  }
  if (trimmed.includes("@")) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/u.test(trimmed) || trimmed.length > 120) {
      return { ok: false, error: "邮箱格式不正确，请检查后重试（或直接填 3-32 位英文字母/数字账号名）" };
    }
    const loginAccount = trimmed.endsWith("@edupi.local")
      ? trimmed.slice(0, -"@edupi.local".length)
      : trimmed;
    return { ok: true, loginAccount, email: trimmed };
  }
  if (!/^[a-z0-9][a-z0-9._-]{2,31}$/u.test(trimmed)) {
    return {
      ok: false,
      error: "自建账号名请用 3-32 位英文字母或数字开头（如 zhang01），也可直接填常用邮箱；中文姓名可填在「称呼」栏",
    };
  }
  return {
    ok: true,
    loginAccount: trimmed,
    email: `${trimmed}@edupi.local`,
  };
}

export async function listBetaInviteCodesForOwner(adminDb: AdminDb) {
  const [codesRes, redemptionsRes] = await Promise.all([
    adminDb
      .from("beta_invite_codes")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100),
    adminDb
      .from("beta_invite_redemptions")
      .select("id,code,workspace_id,account_id,account_name,email,display_name,redeemed_at")
      .order("redeemed_at", { ascending: false })
      .limit(500),
  ]);

  const redemptionsByCode = new Map<string, Row[]>();
  for (const r of (redemptionsRes.data || []) as Row[]) {
    const code = String(r.code || "");
    if (!code) continue;
    redemptionsByCode.set(code, [...(redemptionsByCode.get(code) || []), r]);
  }

  const nowMs = Date.now();
  const codes = ((codesRes.data || []) as Row[]).map((c) => {
    const codeStr = String(c.code || "");
    const usedCount = Number(c.used_count || 0);
    const maxUses = Number(c.max_uses || 1);
    const expiresAt = typeof c.expires_at === "string" ? c.expires_at : null;
    const isExpired = Boolean(expiresAt && Date.parse(expiresAt) <= nowMs);
    const isExhausted = usedCount >= maxUses;
    const isActive = Boolean(c.is_active);
    const status = !isActive
      ? "disabled"
      : isExpired
        ? "expired"
        : isExhausted
          ? "exhausted"
          : "active";
    return {
      code: codeStr,
      label: (c.label as string | null) || null,
      max_uses: maxUses,
      used_count: usedCount,
      voice_trial_limit: Number(c.voice_trial_limit ?? 3),
      require_byok: c.require_byok !== false,
      is_active: isActive,
      status,
      expires_at: expiresAt,
      created_at: c.created_at,
      updated_at: c.updated_at,
      redemptions: redemptionsByCode.get(codeStr) || [],
    };
  });

  return {
    ok: true,
    total_codes: codes.length,
    active_codes: codes.filter((c) => c.status === "active").length,
    total_redemptions: ((redemptionsRes.data || []) as Row[]).length,
    codes,
    external_send: false,
  };
}

export async function createBetaInviteCodeForOwner(params: {
  adminDb: AdminDb;
  ownerUserId: string;
  customPrefix?: string;
  label?: string;
  maxUses?: number;
  expiresDays?: number | null;
  voiceTrialLimit?: number;
}) {
  const maxUses = Number.isFinite(params.maxUses)
    ? Math.max(1, Math.min(200, Math.round(Number(params.maxUses))))
    : 1;
  const voiceTrialLimit = Number.isFinite(params.voiceTrialLimit)
    ? Math.max(0, Math.min(50, Math.round(Number(params.voiceTrialLimit))))
    : 3;
  const label = (params.label || "").trim().slice(0, 60) || null;
  const expiresDays =
    typeof params.expiresDays === "number" && Number.isFinite(params.expiresDays) && params.expiresDays > 0
      ? Math.min(365, Math.round(params.expiresDays))
      : null;
  const expiresAt = expiresDays ? new Date(Date.now() + expiresDays * 86400_000).toISOString() : null;

  const rawPrefix = (params.customPrefix || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 10);
  const prefix = rawPrefix || "EDUPI";

  let inserted: Row | null = null;
  let lastErr: string | null = null;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidateCode = `${prefix}-${randomInviteSegment(4)}${randomInviteSegment(4)}`;
    const { data, error } = await params.adminDb
      .from("beta_invite_codes")
      .insert({
        code: candidateCode,
        label,
        max_uses: maxUses,
        used_count: 0,
        voice_trial_limit: voiceTrialLimit,
        require_byok: true,
        is_active: true,
        expires_at: expiresAt,
        created_by: params.ownerUserId,
        updated_at: new Date().toISOString(),
      })
      .select("*")
      .single();
    if (!error && data) {
      inserted = data as Row;
      break;
    }
    lastErr = error?.message || "生成邀请码失败";
  }

  if (!inserted) {
    return { ok: false, error: lastErr || "生成邀请码失败，请重试" };
  }
  return {
    ok: true,
    invite: {
      ...inserted,
      status: "active",
      redemptions: [],
    },
    external_send: false,
  };
}

export async function toggleBetaInviteCodeForOwner(params: {
  adminDb: AdminDb;
  code: string;
  isActive: boolean;
}) {
  const cleanCode = params.code.trim().toUpperCase().slice(0, 32);
  if (!cleanCode) return { ok: false, error: "缺少邀请码" };
  const { data, error } = await params.adminDb
    .from("beta_invite_codes")
    .update({
      is_active: params.isActive,
      updated_at: new Date().toISOString(),
    })
    .eq("code", cleanCode)
    .select("*")
    .maybeSingle();
  if (error || !data) {
    return { ok: false, error: error?.message || "未找到该邀请码" };
  }
  return { ok: true, invite: data, external_send: false };
}

export async function redeemBetaInviteCode(params: {
  adminDb: AdminDb;
  adminClient: AdminDb;
  code: string;
  account: string;
  password: string;
  displayName?: string;
}) {
  const cleanCode = params.code.trim().toUpperCase().replace(/\s+/g, "").slice(0, 32);
  if (!cleanCode || cleanCode.length < 4) {
    return { ok: false, error: "请输入有效的内测邀请码" };
  }
  const normalized = normalizeBetaAccountInput(params.account || "");
  if (!normalized.ok) {
    return { ok: false, error: normalized.error };
  }
  if (isReservedOwnerEmail(normalized.email)) {
    return { ok: false, error: "该账号名或邮箱不可用于自助注册，请更换后重试" };
  }
  const password = (params.password || "").trim();
  if (password.length < 6 || password.length > 64) {
    return { ok: false, error: "请设置 6-64 位登录密码" };
  }
  const displayName = (params.displayName || "").trim().slice(0, 40) || null;

  // Atomically claim a seat in Postgres with a uniform non-enumerating error message
  const { data: claimedRows, error: claimErr } = await params.adminDb.rpc("claim_beta_invite_code", {
    target_code: cleanCode,
  });
  const claimed = Array.isArray(claimedRows) && claimedRows.length > 0 ? (claimedRows[0] as Row) : null;
  if (claimErr || !claimed) {
    return { ok: false, error: "邀请码无效、已过期或名额已用完，请核对后联系管理员" };
  }

  const releaseSlot = async () => {
    try {
      await params.adminDb.rpc("release_beta_invite_code", { target_code: cleanCode });
    } catch {
      // best effort
    }
  };

  // 1. Create Supabase Auth user with self-chosen account & password
  const { data: created, error: createErr } = await params.adminClient.auth.admin.createUser({
    email: normalized.email,
    password,
    email_confirm: true,
    user_metadata: {
      display_name: displayName || normalized.loginAccount,
      invite_code: cleanCode,
    },
  });
  if (createErr || !created?.user?.id) {
    await releaseSlot();
    const rawMsg = String(createErr?.message || "");
    const dup = /already|registered|exists|duplicate/iu.test(rawMsg);
    return {
      ok: false,
      error: dup
        ? "该账号名或邮箱已被注册，请换一个账号名，或直接切回「已有账号登录」"
        : rawMsg || "创建账号失败，请稍后重试",
    };
  }
  const newUserId = String(created.user.id);

  // 2. Provision isolated personal cloud workspace via create_workspace RPC
  const supabaseUrl = (Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
  const anonKey = (Deno.env.get("SUPABASE_ANON_KEY") || "").trim();
  if (!supabaseUrl || !anonKey) {
    await params.adminClient.auth.admin.deleteUser(newUserId).catch(() => {});
    await releaseSlot();
    return { ok: false, error: "云端认证环境缺失" };
  }

  let wsId = "";
  try {
    const tokenResp = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: anonKey, "Content-Type": "application/json" },
      body: JSON.stringify({ email: normalized.email, password }),
    });
    const tokenJson = (await tokenResp.json().catch(() => ({}))) as Row;
    const userJwt = typeof tokenJson.access_token === "string" ? tokenJson.access_token : "";
    if (!tokenResp.ok || !userJwt) {
      throw new Error("初始化登录态失败");
    }
    const reqId = `invite-ws-${crypto.randomUUID().slice(0, 12)}`;
    const wsResp = await fetch(`${supabaseUrl}/rest/v1/rpc/create_workspace`, {
      method: "POST",
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${userJwt}`,
        "Content-Type": "application/json",
        "Content-Profile": "edupi",
        "Accept-Profile": "edupi",
      },
      body: JSON.stringify({ p_request_id: reqId, p_mode: "cloud" }),
    });
    const wsData = (await wsResp.json().catch(() => ({}))) as Row;
    const wsObj = wsData && typeof wsData.workspace === "object" && wsData.workspace ? (wsData.workspace as Row) : wsData;
    wsId = String(wsObj?.id || wsData?.workspace_id || wsData?.id || "");
    if (!wsResp.ok || !wsId) {
      throw new Error(String(wsData?.message || wsData?.error || "初始化个人工作区失败"));
    }
  } catch (err) {
    await params.adminClient.auth.admin.deleteUser(newUserId).catch(() => {});
    await releaseSlot();
    return {
      ok: false,
      error: err instanceof Error ? err.message : "初始化个人工作区失败，请重试",
    };
  }

  // 3. Enforce strictly beta_byok quota (zero owner bill leakage, tester cannot invite others)
  const trialLimit = Math.max(0, Math.min(50, Number(claimed.voice_trial_limit ?? 3)));
  const requireByok = claimed.require_byok !== false;
  const inviteLabel = displayName || (claimed.label ? `${String(claimed.label)} · ${normalized.loginAccount}` : normalized.loginAccount);
  const nowIso = new Date().toISOString();

  await params.adminDb.from("workspace_beta_quotas").upsert(
    {
      workspace_id: wsId,
      billing_tier: "beta_byok",
      require_byok: requireByok,
      voice_trial_limit: trialLimit,
      voice_daily_limit: trialLimit,
      voice_calls_used: 0,
      voice_calls_today: 0,
      invite_label: inviteLabel.slice(0, 60),
      invited_by: (claimed.created_by as string | null) || null,
      note: `invite:${cleanCode}`,
      updated_at: nowIso,
    },
    { onConflict: "workspace_id" },
  );

  // 4. Record redemption audit so Owner sees exactly who each invite code invited
  await params.adminDb.from("beta_invite_redemptions").insert({
    code: cleanCode,
    workspace_id: wsId,
    account_id: newUserId,
    account_name: normalized.loginAccount,
    email: normalized.email,
    display_name: displayName,
    redeemed_at: nowIso,
  });

  return {
    ok: true,
    code: cleanCode,
    user_id: newUserId,
    login_account: normalized.loginAccount,
    email: normalized.email,
    display_name: displayName,
    workspace_id: wsId,
    require_byok: requireByok,
    voice_trial_limit: trialLimit,
    external_send: false,
  };
}
