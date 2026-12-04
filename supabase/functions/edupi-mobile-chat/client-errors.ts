/**
 * Pure sanitization, normalization, and fingerprinting helpers for mobile client crash telemetry (M75).
 * Shared between `edupi-mobile-chat` Edge Function and Node unit tests (zero Deno globals).
 */

export type ClientErrorSource =
  | "error_boundary"
  | "global_js"
  | "unhandled_promise"
  | "manual";

const VALID_SOURCES = new Set<ClientErrorSource>([
  "error_boundary",
  "global_js",
  "unhandled_promise",
  "manual",
]);

const SECRET_PATTERNS: ReadonlyArray<[RegExp, string]> = [
  [/Bearer\s+[A-Za-z0-9._\-~+/]+=*/gi, "Bearer <redacted>"],
  [/\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{6,}\b/g, "<jwt>"],
  [/\bsk-[A-Za-z0-9_\-]{16,}\b/g, "sk-<redacted>"],
  [/([?&](?:token|access_token|apikey|api_key|sig|signature|q-signature)=)[^&\s"'<>]+/gi, "$1<redacted>"],
  [/((?:password|secret|cookie|authorization|api_?key)["']?\s*[:=]\s*["']?)[^\s,"'&;<>]+/gi, "$1<redacted>"],
];

export function scrubClientErrorText(raw: unknown, maxLen: number): string {
  if (typeof raw !== "string") return "";
  let out = raw.replace(/\u0000/g, "").trim();
  for (const [re, rep] of SECRET_PATTERNS) {
    out = out.replace(re, rep);
  }
  if (out.length > maxLen) {
    out = `${out.slice(0, maxLen - 1)}…`;
  }
  return out;
}

export function normalizeClientErrorSource(raw: unknown): ClientErrorSource {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return VALID_SOURCES.has(s as ClientErrorSource) ? (s as ClientErrorSource) : "error_boundary";
}

export function buildClientErrorFingerprint(parts: {
  source: string;
  errorName: string;
  errorMessage: string;
  routePath: string;
  topFrame?: string;
}): string {
  const normMsg = parts.errorMessage
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<uuid>")
    .replace(/\b\d{4,}\b/g, "<num>")
    .slice(0, 140);
  const raw = `${parts.source}|${parts.errorName}|${normMsg}|${parts.routePath}|${(parts.topFrame || "").slice(0, 100)}`;
  // Deterministic 64-bit FNV-1a pair (no async SubtleCrypto required)
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < raw.length; i += 1) {
    const c = raw.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `fp_${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

export function extractTopStackFrame(stack: string): string {
  for (const line of stack.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith("at ") || trimmed.startsWith("in ") || trimmed.includes("@")) {
      return trimmed.slice(0, 120);
    }
  }
  return "";
}

export interface NormalizedClientErrorPayload {
  source: ClientErrorSource;
  error_name: string;
  error_message: string;
  component_stack: string;
  stack_trace: string;
  route_path: string;
  app_version: string;
  build_number: string;
  platform: string;
  os_version: string;
  is_fatal: boolean;
  fingerprint: string;
}

export function normalizeClientErrorPayload(body: Record<string, unknown>): NormalizedClientErrorPayload | null {
  const source = normalizeClientErrorSource(body.source);
  const errorName = scrubClientErrorText(body.error_name, 80) || "Error";
  const errorMessage = scrubClientErrorText(body.error_message, 600);
  if (!errorMessage) return null;
  const componentStack = scrubClientErrorText(body.component_stack, 4000);
  const stackTrace = scrubClientErrorText(body.stack_trace, 4000);
  const routePath = scrubClientErrorText(body.route_path, 160);
  const appVersion = scrubClientErrorText(body.app_version, 32);
  const buildNumber = scrubClientErrorText(body.build_number, 32);
  const platformRaw = scrubClientErrorText(body.platform, 24).toLowerCase();
  const platform = platformRaw === "ios" || platformRaw === "android" || platformRaw === "web" ? platformRaw : "unknown";
  const osVersion = scrubClientErrorText(body.os_version, 40);
  const isFatal = Boolean(body.is_fatal);
  const topFrame = extractTopStackFrame(componentStack || stackTrace);
  const fingerprint = buildClientErrorFingerprint({
    source,
    errorName,
    errorMessage,
    routePath,
    topFrame,
  });
  return {
    source,
    error_name: errorName,
    error_message: errorMessage,
    component_stack: componentStack,
    stack_trace: stackTrace,
    route_path: routePath,
    app_version: appVersion,
    build_number: buildNumber,
    platform,
    os_version: osVersion,
    is_fatal: isFatal,
    fingerprint,
  };
}
