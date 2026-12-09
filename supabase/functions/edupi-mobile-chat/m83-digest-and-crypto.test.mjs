import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildWeeklyHomeroomDigest,
  resolveWeekWindow,
} from "./weekly-digest.ts";
import {
  decryptCredentialRecord,
  encryptCredentialRecord,
  hasPlaintextCredentialValues,
  isEncryptedSecret,
  isSensitiveCredentialKey,
  migratePlaintextWorkspaceKeys,
} from "./crypto-quota.ts";
import {
  getConnectorSpec,
  sanitizeConnectorForClient,
} from "./connectors.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test("M83-A: resolveWeekWindow computes Mon-Sun bounds and clamps weekOffset", () => {
  const mon = resolveWeekWindow("2026-12-07", 0);
  assert.equal(mon.weekStart, "2026-12-07");
  assert.equal(mon.weekEnd, "2026-12-13");
  assert.equal(mon.nextMonday, "2026-12-14");
  assert.equal(mon.weekOffset, 0);
  assert.match(mon.weekLabel, /本周/u);

  const sun = resolveWeekWindow("2026-12-06", 0);
  assert.equal(sun.weekStart, "2026-11-30");
  assert.equal(sun.weekEnd, "2026-12-06");

  const prev = resolveWeekWindow("2026-12-07", -1);
  assert.equal(prev.weekStart, "2026-11-30");
  assert.equal(prev.weekEnd, "2026-12-06");
  assert.equal(prev.weekOffset, -1);
  assert.match(prev.weekLabel, /上周/u);

  assert.equal(resolveWeekWindow("2026-12-07", -99).weekOffset, -8);
  assert.equal(resolveWeekWindow("2026-12-07", 5).weekOffset, 0);
});

test("M83-A: buildWeeklyHomeroomDigest aggregates events, studios, tasks, signals with positive anchor", () => {
  const digest = buildWeeklyHomeroomDigest({
    nowIso: "2026-12-11",
    weekOffset: 0,
    className: "703班",
    roster: [
      { student_id: "s1", name: "张三", class_name: "703班" },
      { student_id: "s2", name: "李四", class_name: "703班" },
      { student_id: "s3", name: "王五", class_name: "703班" },
      { student_id: "s4", name: "赵六", class_name: "704班" },
    ],
    events: [
      {
        event_id: "ev-anchor",
        kind: "interaction",
        student_labels: ["张三"],
        class_name: "703班",
        topic: "课堂表现",
        summary: "主动帮同学整理实验器材，受到表扬",
        observed_on: "2026-11-26",
      },
      {
        event_id: "ev-c1",
        kind: "learning",
        student_labels: ["张三"],
        class_name: "703班",
        topic: "作业习惯",
        summary: "连续两次未交数学作业，订正拖延",
        observed_on: "2026-12-08",
      },
      {
        event_id: "ev-l1",
        kind: "interaction",
        student_labels: ["张三"],
        class_name: "703班",
        topic: "考勤",
        summary: "发烧请假一天",
        observed_on: "2026-12-09",
      },
      {
        event_id: "ev-p1",
        kind: "learning",
        student_labels: ["李四"],
        class_name: "703班",
        topic: "作业表现",
        summary: "单元测验进步明显，作业工整优秀",
        observed_on: "2026-12-10",
      },
      {
        event_id: "ev-other-cls",
        kind: "learning",
        student_labels: ["赵六"],
        class_name: "704班",
        topic: "纪律",
        summary: "迟到未交作业",
        observed_on: "2026-12-10",
      },
    ],
    studios: [
      {
        class_name: "703班",
        kind: "points",
        state_json: {
          logs: [
            { date: "2026-12-08", delta: 3, affected: ["李四"], reason: "主动答疑" },
            { date: "2026-12-09", delta: -2, affected: ["张三"], reason: "作业缺交" },
            { date: "2026-12-09", delta: -10, kind: "redeem", affected: ["李四"], reason: "兑换书签" },
            { date: "2026-12-09", delta: -5, undone: true, affected: ["王五"], reason: "已撤销" },
          ],
        },
      },
      {
        class_name: "703班",
        kind: "duty",
        state_json: {
          fairness: { fridaySpread: 2 },
          slots: [
            { date: "2026-12-07", done: true, note: "" },
            { date: "2026-12-08", done: false, note: "张三请假，王五替班" },
          ],
        },
      },
      {
        class_name: "703班",
        kind: "mentor_pair",
        state_json: {
          logs: [
            { date: "2026-12-10", delta: 1, actorName: "李四", label: "讲题打卡" },
            { date: "2026-12-10", delta: -1, actorName: "张三", label: "错题未落实" },
          ],
        },
      },
    ],
    openTasks: [
      { task_id: "t1", title: "提交安全排查表", due_date: "2026-12-09", stage: "todo" },
      { task_id: "t2", title: "已完成任务", due_date: "2026-12-08", stage: "done" },
    ],
    pendingSignals: [
      { signal_id: "sig1", source_kind: "dingtalk", title: "年级组通知", status: "pending" },
      { signal_id: "sig2", source_kind: "dingtalk", title: "已处理通知", status: "done" },
    ],
  });

  assert.equal(digest.ok, true);
  assert.equal(digest.external_send, false);
  assert.equal(digest.class_name, "703班");
  assert.deepEqual(digest.available_classes, ["703班", "704班"]);

  assert.equal(digest.metrics.events_total, 3);
  assert.equal(digest.metrics.events_leave, 1);
  assert.equal(digest.metrics.events_positive, 1);
  assert.equal(digest.metrics.points_plus_count, 1);
  assert.equal(digest.metrics.points_minus_count, 1);
  assert.equal(digest.metrics.duty_done_count, 1);
  assert.equal(digest.metrics.duty_total_count, 2);
  assert.equal(digest.metrics.duty_friday_spread, 2);
  assert.equal(digest.metrics.mentor_logs_count, 2);
  assert.equal(digest.metrics.mentor_missed_count, 1);
  assert.equal(digest.metrics.open_tasks_count, 1);
  assert.equal(digest.metrics.overdue_tasks_count, 1);
  assert.equal(digest.metrics.pending_signals_count, 1);

  const zhang = digest.focus_students.find((s) => s.student_name === "张三");
  assert.ok(zhang, "张三 should be in focus_students");
  assert.ok(zhang.positive_anchor && zhang.positive_anchor.includes("实验器材"), "30d positive anchor captured");
  assert.equal(zhang.drafts.length, 2);
  assert.ok(zhang.drafts[0].body.includes("实验器材"), "gentle draft opens with positive anchor");
  assert.equal(digest.focus_students.some((s) => s.student_name === "赵六"), false, "704班 excluded");

  const li = digest.praise_students.find((s) => s.student_name === "李四");
  assert.ok(li, "李四 should be in praise_students");
  assert.equal(li.points_net, 3, "redeem delta excluded from points_net");

  assert.ok(digest.comment_evidence.length >= 2);
  assert.ok(digest.next_week_actions.length >= 2);
  assert.equal(digest.zero_name_leak_verified, true);
  assert.ok(digest.markdown.includes("703班"));
  assert.ok(digest.markdown.includes("张三"));
});

test("M83-A: meeting_points scrubs injected student names and passes zero-name-leak gate", () => {
  const digest = buildWeeklyHomeroomDigest({
    nowIso: "2026-12-11",
    roster: [
      { name: "陈思远", class_name: "703班" },
      { name: "林若溪", class_name: "703班" },
    ],
    events: [
      {
        student_labels: ["陈思远"],
        class_name: "703班",
        topic: "陈思远作业抄袭与林若溪冲突",
        summary: "陈思远未交作业且与林若溪争执",
        observed_on: "2026-12-09",
      },
      {
        student_labels: ["林若溪"],
        class_name: "703班",
        topic: "陈思远作业抄袭与林若溪冲突",
        summary: "林若溪课堂主动发言",
        observed_on: "2026-12-10",
      },
    ],
    studios: [],
    openTasks: [],
    pendingSignals: [],
  });

  assert.equal(digest.zero_name_leak_verified, true);
  const joined = digest.meeting_points.join("\n");
  assert.equal(joined.includes("陈思远"), false);
  assert.equal(joined.includes("林若溪"), false);
});

test("M83-A: empty week returns clean fallback headline and action", () => {
  const digest = buildWeeklyHomeroomDigest({
    nowIso: "2026-12-11",
    roster: [],
    events: [],
    studios: [],
    openTasks: [],
    pendingSignals: [],
  });
  assert.equal(digest.ok, true);
  assert.equal(digest.external_send, false);
  assert.equal(digest.metrics.events_total, 0);
  assert.match(digest.headline, /暂无/u);
  assert.ok(digest.next_week_actions.length >= 1);
  assert.equal(digest.zero_name_leak_verified, true);
});

test("M83-B: isSensitiveCredentialKey distinguishes secrets vs plain metadata", () => {
  for (const k of [
    "accessToken",
    "refreshToken",
    "cookieHeader",
    "token",
    "webhook",
    "webhook_url",
    "signingSecret",
    "appSecret",
    "apiKey",
    "api_key",
    "mcpUrl",
    "mcp_url",
  ]) {
    assert.equal(isSensitiveCredentialKey(k, "credentials"), true, `expected ${k} sensitive`);
  }

  for (const k of [
    "authMode",
    "expiresAt",
    "connectedAt",
    "clientId",
    "redirectUri",
    "scope",
    "tokenEndpoint",
    "classId",
    "className",
    "schoolId",
    "gradeCode",
    "phaseCode",
    "subjectCode",
    "appId",
    "defaultRepo",
    "defaultCity",
  ]) {
    assert.equal(isSensitiveCredentialKey(k, "credentials"), false, `expected ${k} non-sensitive`);
  }

  assert.equal(isSensitiveCredentialKey("Authorization", "headers"), true);
  assert.equal(isSensitiveCredentialKey("x-api-key", "headers"), true);
  assert.equal(isSensitiveCredentialKey("X-Custom-Token", "headers"), true);
  assert.equal(isSensitiveCredentialKey("Content-Type", "headers"), false);
  assert.equal(isSensitiveCredentialKey("User-Agent", "headers"), false);
});

test("M83-B: encryptCredentialRecord / decryptCredentialRecord round-trip, idempotent & legacy compatible", async () => {
  const sample = {
    authMode: "oauth",
    clientId: "cid-demo-123",
    tokenEndpoint: "https://example.invalid/oauth/token",
    expiresAt: "2026-12-31T00:00:00Z",
    accessToken: "demo-access-token-value-987654",
    refreshToken: "demo-refresh-token-value-123456",
  };
  assert.equal(hasPlaintextCredentialValues(sample, "credentials"), true);

  const enc1 = await encryptCredentialRecord(sample, "credentials");
  assert.equal(enc1.authMode, "oauth");
  assert.equal(enc1.clientId, "cid-demo-123");
  assert.equal(enc1.tokenEndpoint, "https://example.invalid/oauth/token");
  assert.equal(enc1.expiresAt, "2026-12-31T00:00:00Z");
  assert.equal(isEncryptedSecret(enc1.accessToken), true);
  assert.equal(isEncryptedSecret(enc1.refreshToken), true);
  assert.notEqual(enc1.accessToken, sample.accessToken);
  assert.equal(hasPlaintextCredentialValues(enc1, "credentials"), false);

  // Idempotent re-encryption must not double-encrypt
  const enc2 = await encryptCredentialRecord(enc1, "credentials");
  assert.equal(enc2.accessToken, enc1.accessToken);
  assert.equal(enc2.refreshToken, enc1.refreshToken);

  const dec = await decryptCredentialRecord(enc1);
  assert.deepEqual(dec, sample);

  // Legacy plaintext passes through transparently
  const legacyDec = await decryptCredentialRecord(sample);
  assert.deepEqual(legacyDec, sample);

  // Headers mode encrypts custom headers while preserving Content-Type
  const hdrs = { "Content-Type": "application/json", Authorization: "Bearer demo-jwt-xyz" };
  assert.equal(hasPlaintextCredentialValues(hdrs, "headers"), true);
  const encHdrs = await encryptCredentialRecord(hdrs, "headers");
  assert.equal(encHdrs["Content-Type"], "application/json");
  assert.equal(isEncryptedSecret(encHdrs.Authorization), true);
  assert.equal(hasPlaintextCredentialValues(encHdrs, "headers"), false);
  assert.deepEqual(await decryptCredentialRecord(encHdrs), hdrs);
});

test("M83-B: migratePlaintextWorkspaceKeys encrypts connectors & MCP headers and skips clean rows", async () => {
  const alreadyEnc = await encryptCredentialRecord({ token: "already-protected" }, "credentials");
  const store = {
    workspace_ai_settings: [
      {
        workspace_id: "w1",
        api_key: null,
        saved_profiles: {},
        voice_openai_api_key: null,
        voice_qwen_api_key: null,
        image_api_key: null,
      },
    ],
    workspace_connectors: [
      {
        workspace_id: "w1",
        connector_id: "zhixue",
        credentials_json: { token: "plain-zx-tok", cookieHeader: "sid=abc", className: "703班" },
      },
      {
        workspace_id: "w1",
        connector_id: "jyeoo",
        credentials_json: alreadyEnc,
      },
      {
        workspace_id: "w1",
        connector_id: "classroom_adaptive_profile",
        credentials_json: {},
      },
    ],
    workspace_mcp_servers: [
      {
        workspace_id: "w1",
        server_id: "mcp-1",
        headers_json: { Authorization: "Bearer plain-mcp-tok", "Content-Type": "application/json" },
      },
    ],
  };

  const mockDb = {
    from(table) {
      return {
        select() {
          return Promise.resolve({ data: store[table] || [] });
        },
        update(patch) {
          const filters = [];
          const chain = {
            eq(col, val) {
              filters.push([col, val]);
              return chain;
            },
            then(resolve) {
              for (const row of store[table] || []) {
                if (filters.every(([c, v]) => row[c] === v)) {
                  Object.assign(row, patch);
                }
              }
              return resolve({ data: null, error: null });
            },
          };
          return chain;
        },
      };
    },
  };

  const r1 = await migratePlaintextWorkspaceKeys(mockDb);
  assert.equal(r1.connectors_scanned, 3);
  assert.equal(r1.connectors_encrypted, 1);
  assert.equal(r1.mcp_scanned, 1);
  assert.equal(r1.mcp_encrypted, 1);
  assert.equal(isEncryptedSecret(store.workspace_connectors[0].credentials_json.token), true);
  assert.equal(isEncryptedSecret(store.workspace_connectors[0].credentials_json.cookieHeader), true);
  assert.equal(store.workspace_connectors[0].credentials_json.className, "703班");
  assert.equal(isEncryptedSecret(store.workspace_mcp_servers[0].headers_json.Authorization), true);
  assert.equal(store.workspace_mcp_servers[0].headers_json["Content-Type"], "application/json");

  // Second pass must be a no-op
  const r2 = await migratePlaintextWorkspaceKeys(mockDb);
  assert.equal(r2.connectors_encrypted, 0);
  assert.equal(r2.mcp_encrypted, 0);
});

test("M83-B: sanitizeConnectorForClient never leaks enc:v1: ciphertext and source files guard writes", () => {
  const spec = getConnectorSpec("dingtalk_bot");
  assert.ok(spec);
  const out = sanitizeConnectorForClient(spec, {
    connector_id: "dingtalk_bot",
    display_name: spec.name,
    category: spec.category,
    enabled: true,
    credentials_json: {
      webhook: "enc:v1:abc:def1234567890",
      signingSecret: "SEC1234567890abcdef",
    },
    meta_json: {},
    last_status: "ok",
    last_error: null,
    last_tested_at: null,
    updated_at: "2026-12-07T00:00:00Z",
  });
  assert.equal(out.masked_fields.webhook.startsWith("enc:v1:"), false);
  assert.match(out.masked_fields.webhook, /已加密/u);
  assert.equal(out.masked_fields.signingSecret, "SEC1••••cdef");

  const qbSrc = fs.readFileSync(path.join(__dirname, "question-bank.ts"), "utf8");
  assert.equal(/credentials_json:\s*(nextCreds|creds)\b/.test(qbSrc), false);
  for (const fname of [
    "index.ts",
    "routes-classroom-recordings.ts",
    "routes-connectors-mcp.ts",
    "routes-core-bucket.ts",
    "routes-zhixue-qb.ts",
    "routes-homeroom-ops.ts",
    "routes-l5-desk.ts",
    "routes-classroom-studios.ts",
    "routes-voice-templates.ts",
  ]) {
    const src = fs.readFileSync(path.join(__dirname, fname), "utf8");
    assert.equal(/headers_json:\s*headersJson\b/.test(src), false, `unencrypted headers_json in ${fname}`);
    assert.equal(/credentials_json:\s*nextCreds\b/.test(src), false, `unencrypted credentials_json in ${fname}`);
  }
});
