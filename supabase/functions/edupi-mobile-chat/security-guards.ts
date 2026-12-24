// M79: Shared multi-tenant isolation & SSRF defense guards for edupi-mobile-chat.
// Pure helpers kept runtime-agnostic (Deno + Node 24) so offline unit tests execute directly.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/**
 * Validates that a Supabase Storage object path strictly stays within `${workspaceId}/`
 * with no traversal segments (`..`, `.`), backslashes, control characters, or URL-encoded tricks.
 */
export function sanitizeWorkspaceStorageKey(workspaceId: string, rawPath: string | null | undefined): string | null {
  const ws = String(workspaceId || "").trim();
  if (!UUID_RE.test(ws)) return null;
  const input = String(rawPath || "").trim();
  if (!input || input.length > 600) return null;
  if (input.startsWith("/") || input.includes("\\") || /[\u0000-\u001f\u007f]/u.test(input)) {
    return null;
  }

  // Decode up to 2 rounds to reject %2e%2e, %2f, %5c, or double-encoded traversal
  let decoded = input;
  for (let round = 0; round < 2; round += 1) {
    try {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
    } catch {
      return null;
    }
  }
  if (decoded.startsWith("/") || decoded.includes("\\") || /[\u0000-\u001f\u007f]/u.test(decoded)) {
    return null;
  }

  const checkSegments = (p: string): boolean => {
    const segs = p.split("/");
    if (segs.length < 2) return false;
    if (segs[0].toLowerCase() !== ws.toLowerCase()) return false;
    for (let i = 1; i < segs.length; i += 1) {
      const seg = segs[i];
      if (!seg || seg === "." || seg === ".." || seg.includes("..")) return false;
    }
    return true;
  };

  if (!checkSegments(input) || !checkSegments(decoded)) return null;
  return input;
}

export function isSafeWorkspaceStorageKey(workspaceId: string, rawPath: string | null | undefined): boolean {
  return sanitizeWorkspaceStorageKey(workspaceId, rawPath) !== null;
}

// deno-lint-ignore no-explicit-any
type AdminStorageClient = { storage: { from: (bucket: string) => { createSignedUrl: (path: string, ttl: number) => Promise<{ data?: { signedUrl?: string } | null; error?: unknown }> } } };

/**
 * Single workspace-scoped signed URL generator for `edupi-materials`.
 * Refuses to sign any path outside `${workspaceId}/` even when called with a `service_role` client.
 */
export async function createWorkspaceScopedSignedUrl(params: {
  adminClient: AdminStorageClient;
  workspaceId: string;
  storagePath: string | null | undefined;
  expiresInSeconds: number;
  publicBase?: string;
  bucket?: string;
}): Promise<string | null> {
  const safePath = sanitizeWorkspaceStorageKey(params.workspaceId, params.storagePath);
  if (!safePath) return null;
  try {
    const { data: signed } = await params.adminClient.storage
      .from(params.bucket || "edupi-materials")
      .createSignedUrl(safePath, params.expiresInSeconds);
    if (!signed?.signedUrl) return null;
    const base = (params.publicBase || "").trim().replace(/\/+$/u, "");
    if (!base) return signed.signedUrl;
    const parsed = new URL(signed.signedUrl);
    return `${base}${parsed.pathname}${parsed.search}`;
  } catch {
    return null;
  }
}

/**
 * Constant-time UTF-8 string comparison to prevent timing side-channels on service keys.
 */
export function constantTimeEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  const sa = typeof a === "string" ? a : "";
  const sb = typeof b === "string" ? b : "";
  if (!sa || !sb) return false;
  const enc = new TextEncoder();
  const ba = enc.encode(sa);
  const bb = enc.encode(sb);
  const maxLen = Math.max(ba.length, bb.length);
  let diff = ba.length ^ bb.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (ba[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

function parseIpv4Octets(raw: string): [number, number, number, number] | null {
  const parts = raw.split(".");
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/u.test(part)) return null;
    if (part.length > 1 && part.startsWith("0")) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    nums.push(n);
  }
  return [nums[0], nums[1], nums[2], nums[3]];
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const cleaned = rawIp.trim().toLowerCase().replace(/^\[|\]$/gu, "").split("%")[0];
  if (!cleaned) return true;

  // IPv4 literal
  const v4 = parseIpv4Octets(cleaned);
  if (v4) {
    const [a, b] = v4;
    if (a === 0) return true; // 0.0.0.0/8 unspecified
    if (a === 10) return true; // 10.0.0.0/8 RFC1918
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT / Tailscale / cloud metadata
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / IMDS
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918 / Docker bridges
    if (a === 192 && b === 0 && (v4[2] === 0 || v4[2] === 2)) return true;
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
    if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
    if (a >= 224) return true; // multicast + reserved + broadcast
    return false;
  }

  // IPv6 literal
  if (cleaned.includes(":")) {
    if (cleaned === "::" || cleaned === "::1") return true;
    // IPv4-mapped IPv6 e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1
    const mappedDotted = cleaned.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/u);
    if (mappedDotted) return isPrivateOrReservedIp(mappedDotted[1]);
    const mappedHex = cleaned.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/u);
    if (mappedHex) {
      const hi = parseInt(mappedHex[1], 16);
      const lo = parseInt(mappedHex[2], 16);
      return isPrivateOrReservedIp(`${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`);
    }
    if (/^(fc|fd)[0-9a-f]{0,2}:/u.test(cleaned)) return true; // ULA fc00::/7
    if (/^fe[89ab][0-9a-f]:/u.test(cleaned)) return true; // link-local fe80::/10
    if (/^ff[0-9a-f]{2}:/u.test(cleaned)) return true; // multicast ff00::/8
    if (/^0*:0*:0*:0*:0*:0*:0*:[01]$/u.test(cleaned)) return true;
    return false;
  }

  return false;
}

export function isBlockedHostname(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/gu, "").replace(/\.+$/u, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host === "localhost.localdomain" ||
    host === "metadata.google.internal" ||
    host === "metadata.tencentyun.com" ||
    host === "host.docker.internal" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localdomain") ||
    host.endsWith(".arpa")
  ) {
    return true;
  }
  // Reject bare integer / octal / hex IP obfuscations (e.g. 2130706433, 0x7f000001, 0177.0.0.1)
  if (/^\d+$/u.test(host) || /^0x[0-9a-f]+$/iu.test(host)) return true;
  if (/^[0-9a-fx.]+$/iu.test(host) && host.includes(".") && !parseIpv4Octets(host) && /^0[0-7x]/iu.test(host)) {
    return true;
  }
  // Single-label internal Docker/container service hostnames (e.g. "supabase_kong_edupi-desktop", "kong", "rest", "db")
  if (!host.includes(".") && !host.includes(":")) return true;
  if (isPrivateOrReservedIp(host)) return true;
  return false;
}

/**
 * Validates a user-supplied external HTTPS endpoint (LLM base_url, Remote MCP URL, etc.).
 * Blocks plaintext HTTP, embedded credentials, localhost, Docker/internal hostnames, and private/reserved IPs.
 */
export function validateSafeExternalHttpsUrl(rawUrl: string, label = "API 地址"): string {
  const trimmed = String(rawUrl || "").trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`${label}格式无效`);
  }
  if (parsed.protocol !== "https:") {
    throw new Error(`${label}仅支持 HTTPS 安全地址`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`${label}不允许包含内嵌认证信息`);
  }
  if (isBlockedHostname(parsed.hostname)) {
    throw new Error(`${label}不允许指向本机、内网或保留地址`);
  }
  return parsed.toString().replace(/\/+$/u, "");
}

/**
 * Validates a user-supplied external WSS endpoint (Custom Realtime Voice WebSocket URL).
 * Blocks plaintext ws://, http(s)://, embedded credentials, localhost, Docker/internal hostnames, and private/reserved IPs.
 */
export function validateSafeExternalWssUrl(rawUrl: string, label = "实时语音 WebSocket 地址"): string {
  const trimmed = String(rawUrl || "").trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`${label}格式无效`);
  }
  if (parsed.protocol !== "wss:") {
    throw new Error(`${label}仅支持 WSS 加密地址（wss://...）`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`${label}不允许包含内嵌认证信息`);
  }
  if (isBlockedHostname(parsed.hostname)) {
    throw new Error(`${label}不允许指向本机、内网或保留地址`);
  }
  if (!parsed.search && parsed.pathname.length > 1 && parsed.pathname.endsWith("/")) {
    parsed.pathname = parsed.pathname.replace(/\/+$/u, "");
  }
  return parsed.toString();
}

/**
 * Resolves A/AAAA DNS records when running in Deno and rejects hosts that resolve to private/reserved IPs.
 */
export async function assertHostnameResolvesPublic(hostname: string, label = "API 地址"): Promise<void> {
  const clean = hostname.trim().toLowerCase().replace(/^\[|\]$/gu, "");
  if (isBlockedHostname(clean)) {
    throw new Error(`${label}不允许指向本机、内网或保留地址`);
  }
  if (parseIpv4Octets(clean) || clean.includes(":")) {
    if (isPrivateOrReservedIp(clean)) {
      throw new Error(`${label}不允许指向本机、内网或保留地址`);
    }
    return;
  }
  const denoObj = (globalThis as { Deno?: { resolveDns?: (host: string, rtype: "A" | "AAAA") => Promise<string[]> } }).Deno;
  if (!denoObj || typeof denoObj.resolveDns !== "function") {
    return;
  }
  const ips: string[] = [];
  for (const rtype of ["A", "AAAA"] as const) {
    try {
      const records = (await denoObj.resolveDns(clean, rtype)) as string[];
      if (Array.isArray(records)) ips.push(...records);
    } catch {
      // ignore missing AAAA or transient NotFound for one record type
    }
  }
  for (const ip of ips) {
    if (isPrivateOrReservedIp(ip)) {
      throw new Error(`${label}解析到内网或保留地址，已拦截`);
    }
  }
}

/**
 * Performs an HTTPS fetch with `redirect: "manual"`, validating DNS resolution and every redirect hop.
 * Strips Authorization headers if a redirect changes origin.
 */
export async function safePublicHttpsFetch(
  rawUrl: string,
  init: RequestInit,
  options?: { label?: string; maxRedirects?: number; skipHttpsCheckForTrustedDefault?: boolean },
): Promise<Response> {
  const label = options?.label || "外部接口";
  const maxRedirects = options?.maxRedirects ?? 3;
  let currentUrl = options?.skipHttpsCheckForTrustedDefault
    ? rawUrl
    : validateSafeExternalHttpsUrl(rawUrl, label);
  const initialOrigin = new URL(currentUrl).origin;

  if (!options?.skipHttpsCheckForTrustedDefault) {
    await assertHostnameResolvesPublic(new URL(currentUrl).hostname, label);
  }

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const hopHeaders = new Headers(init.headers || {});
    if (new URL(currentUrl).origin !== initialOrigin) {
      hopHeaders.delete("authorization");
      hopHeaders.delete("Authorization");
    }
    const resp = await fetch(currentUrl, {
      ...init,
      headers: hopHeaders,
      redirect: "manual",
    });
    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get("location");
      if (!loc) return resp;
      if (hop === maxRedirects) {
        throw new Error(`${label}重定向次数过多，已拦截`);
      }
      const nextResolved = new URL(loc, currentUrl).toString();
      validateSafeExternalHttpsUrl(nextResolved, label);
      await assertHostnameResolvesPublic(new URL(nextResolved).hostname, label);
      await resp.body?.cancel().catch(() => {});
      currentUrl = nextResolved;
      continue;
    }
    return resp;
  }
  throw new Error(`${label}请求被拦截`);
}

// ---------------------------------------------------------------------------
// Bounded per-IP sliding window rate limiter for unauthenticated invite redeem
// ---------------------------------------------------------------------------
const inviteRateMap = new Map<string, number[]>();
const INVITE_RATE_WINDOW_MS = 10 * 60 * 1000;
const INVITE_RATE_MAX_ATTEMPTS = 12;
const INVITE_RATE_MAX_KEYS = 2048;
let lastInviteRatePruneMs = 0;

export function pruneExpiredInviteRateEntries(nowMs = Date.now(), windowMs = INVITE_RATE_WINDOW_MS): number {
  const cutoff = nowMs - windowMs;
  let removed = 0;
  for (const [k, list] of inviteRateMap.entries()) {
    const alive = list.filter((ts) => ts > cutoff);
    if (alive.length === 0) {
      inviteRateMap.delete(k);
      removed += 1;
    } else if (alive.length !== list.length) {
      inviteRateMap.set(k, alive);
    }
  }
  lastInviteRatePruneMs = nowMs;
  return removed;
}

export function extractClientIp(request: Request): string {
  const cf = request.headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf.slice(0, 64);
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  const xff = request.headers.get("x-forwarded-for")?.trim();
  if (xff) return xff.split(",")[0].trim().slice(0, 64);
  return "unknown";
}

export function checkInviteRedeemRateLimit(
  clientKey: string,
  nowMs = Date.now(),
  maxAttempts = INVITE_RATE_MAX_ATTEMPTS,
  windowMs = INVITE_RATE_WINDOW_MS,
): { allowed: boolean; retryAfterSec: number } {
  if (inviteRateMap.size >= 128 && nowMs - lastInviteRatePruneMs >= 5 * 60 * 1000) {
    pruneExpiredInviteRateEntries(nowMs, windowMs);
  }
  const key = (clientKey || "unknown").trim().toLowerCase() || "unknown";
  const cutoff = nowMs - windowMs;
  const prev = (inviteRateMap.get(key) || []).filter((ts) => ts > cutoff);
  if (prev.length >= maxAttempts) {
    inviteRateMap.set(key, prev);
    const oldest = prev[0] ?? nowMs;
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000)) };
  }
  prev.push(nowMs);
  if (!inviteRateMap.has(key) && inviteRateMap.size >= INVITE_RATE_MAX_KEYS) {
    pruneExpiredInviteRateEntries(nowMs, windowMs);
    if (inviteRateMap.size >= INVITE_RATE_MAX_KEYS) {
      const firstKey = inviteRateMap.keys().next().value;
      if (firstKey !== undefined) inviteRateMap.delete(firstKey);
    }
  }
  inviteRateMap.set(key, prev);
  return { allowed: true, retryAfterSec: 0 };
}

export function _resetInviteRateLimitForTest(): void {
  inviteRateMap.clear();
  lastInviteRatePruneMs = 0;
}
