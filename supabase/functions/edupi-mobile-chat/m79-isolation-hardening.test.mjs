import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  _resetInviteRateLimitForTest,
  checkInviteRedeemRateLimit,
  constantTimeEqual,
  createWorkspaceScopedSignedUrl,
  isBlockedHostname,
  isPrivateOrReservedIp,
  isSafeWorkspaceStorageKey,
  sanitizeWorkspaceStorageKey,
  validateSafeExternalHttpsUrl,
} from "./security-guards.ts";

const WS_A = "03993cf6-eb11-4039-a161-09060a5a2d85";
const WS_B = "30b06b1a-407e-4b58-bf4c-1cdfab7ccf6a";

test("M79 storage key guard: allows own workspace paths and rejects cross-tenant & traversal", () => {
  assert.equal(sanitizeWorkspaceStorageKey(WS_A, `${WS_A}/materials/exam-1.pdf`), `${WS_A}/materials/exam-1.pdf`);
  assert.equal(sanitizeWorkspaceStorageKey(WS_A, `${WS_A}/deliverables/及格率85.pdf`), `${WS_A}/deliverables/及格率85.pdf`);

  // Cross-tenant attempts
  assert.equal(isSafeWorkspaceStorageKey(WS_A, `${WS_B}/materials/secret.pdf`), false);
  assert.equal(isSafeWorkspaceStorageKey(WS_A, `${WS_A}x/materials/evil.pdf`), false);
  assert.equal(isSafeWorkspaceStorageKey(WS_A, `/${WS_A}/materials/a.pdf`), false);

  // Traversal & encoded traversal
  assert.equal(isSafeWorkspaceStorageKey(WS_A, `${WS_A}/../${WS_B}/secret.pdf`), false);
  assert.equal(isSafeWorkspaceStorageKey(WS_A, `${WS_A}/%2e%2e/${WS_B}/secret.pdf`), false);
  assert.equal(isSafeWorkspaceStorageKey(WS_A, `${WS_A}/%252e%252e/${WS_B}/secret.pdf`), false);
  assert.equal(isSafeWorkspaceStorageKey(WS_A, `${WS_A}/sub\\..\\secret.pdf`), false);
  assert.equal(isSafeWorkspaceStorageKey(WS_A, `${WS_A}/a//b.pdf`), false);
  assert.equal(isSafeWorkspaceStorageKey(WS_A, `${WS_A}/./b.pdf`), false);
  assert.equal(isSafeWorkspaceStorageKey(WS_A, `${WS_A}/bad\u0000.pdf`), false);
  assert.equal(isSafeWorkspaceStorageKey("not-a-uuid", "not-a-uuid/a.pdf"), false);
});

test("M79 createWorkspaceScopedSignedUrl: refuses to call createSignedUrl on cross-tenant keys", async () => {
  const calls = [];
  const fakeAdmin = {
    storage: {
      from(bucket) {
        return {
          async createSignedUrl(storagePath, ttl) {
            calls.push({ bucket, storagePath, ttl });
            return { data: { signedUrl: `http://127.0.0.1:55321/storage/v1/object/sign/${bucket}/${storagePath}?token=ok` } };
          },
        };
      },
    },
  };

  const blocked = await createWorkspaceScopedSignedUrl({
    adminClient: fakeAdmin,
    workspaceId: WS_A,
    storagePath: `${WS_B}/private.pdf`,
    expiresInSeconds: 3600,
    publicBase: "https://edupi.intelliclass.online",
  });
  assert.equal(blocked, null);
  assert.equal(calls.length, 0);

  const okUrl = await createWorkspaceScopedSignedUrl({
    adminClient: fakeAdmin,
    workspaceId: WS_A,
    storagePath: `${WS_A}/deliverables/test.pdf`,
    expiresInSeconds: 3600,
    publicBase: "https://edupi.intelliclass.online",
  });
  assert.equal(
    okUrl,
    `https://edupi.intelliclass.online/storage/v1/object/sign/edupi-materials/${WS_A}/deliverables/test.pdf?token=ok`,
  );
  assert.equal(calls.length, 1);
});

test("M79 SSRF guard: blocks HTTP, loopback, Docker bridge, IMDS, CGNAT, IPv6 private, single-label & obfuscated IPs", () => {
  assert.equal(validateSafeExternalHttpsUrl("https://api.deepseek.com/v1/"), "https://api.deepseek.com/v1");
  assert.equal(validateSafeExternalHttpsUrl("https://dashscope.aliyuncs.com/compatible-mode/v1"), "https://dashscope.aliyuncs.com/compatible-mode/v1");

  const badUrls = [
    "http://api.deepseek.com/v1",
    "http://127.0.0.1:55321",
    "https://127.0.0.1:55321",
    "https://localhost/v1",
    "https://sub.localhost/v1",
    "https://172.18.0.1:18766",
    "https://10.0.0.1/v1",
    "https://192.168.1.10/v1",
    "https://169.254.169.254/latest/meta-data",
    "https://100.64.0.1/v1",
    "https://[::1]/v1",
    "https://[::ffff:127.0.0.1]/v1",
    "https://[fc00::1]/v1",
    "https://[fe80::1]/v1",
    "https://metadata.tencentyun.com/latest",
    "https://host.docker.internal:18766",
    "https://supabase_kong_edupi-desktop:8000",
    "https://kong/v1",
    "https://2130706433/v1",
    "https://0x7f000001/v1",
    "https://user:pass@api.deepseek.com/v1",
    "file:///etc/passwd",
  ];
  for (const u of badUrls) {
    assert.throws(() => validateSafeExternalHttpsUrl(u), `Expected SSRF block for ${u}`);
  }
  assert.equal(isPrivateOrReservedIp("8.8.8.8"), false);
  assert.equal(isBlockedHostname("api.openai.com"), false);
});

test("M79 constantTimeEqual & invite redeem sliding-window rate limiter", () => {
  assert.equal(constantTimeEqual("secret-abc", "secret-abc"), true);
  assert.equal(constantTimeEqual("secret-abc", "secret-abd"), false);
  assert.equal(constantTimeEqual("secret-abc", "secret-ab"), false);
  assert.equal(constantTimeEqual("", ""), false);
  assert.equal(constantTimeEqual(null, "abc"), false);

  _resetInviteRateLimitForTest();
  const base = 1_700_000_000_000;
  for (let i = 0; i < 3; i += 1) {
    assert.equal(checkInviteRedeemRateLimit("1.2.3.4", base + i * 1000, 3, 60_000).allowed, true);
  }
  const blocked = checkInviteRedeemRateLimit("1.2.3.4", base + 5000, 3, 60_000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 50);
  // Different IP unaffected
  assert.equal(checkInviteRedeemRateLimit("5.6.7.8", base + 5000, 3, 60_000).allowed, true);
  // Window expiry allows retry
  assert.equal(checkInviteRedeemRateLimit("1.2.3.4", base + 61_000, 3, 60_000).allowed, true);
  _resetInviteRateLimitForTest();
});

test("M79 structural sentinel: zero raw createSignedUrl calls remain inside edupi-mobile-chat routes", () => {
  for (const fname of [
    "index.ts",
    "routes-classroom-recordings.ts",
    "routes-classroom-studios.ts",
    "routes-connectors-mcp.ts",
    "routes-core-bucket.ts",
    "routes-homeroom-ops.ts",
    "routes-l5-desk.ts",
    "routes-voice-templates.ts",
    "routes-zhixue-qb.ts",
  ]) {
    const src = fs.readFileSync(path.resolve(import.meta.dirname, fname), "utf8");
    const rawMatches = src.match(/\.createSignedUrl\s*\(/g) || [];
    assert.equal(rawMatches.length, 0, `All createSignedUrl calls in ${fname} must go through createWorkspaceScopedSignedUrl`);
  }
});
