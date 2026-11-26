#!/usr/bin/env node
/**
 * Build 23 (M30 Final Closure) Live E2E & Contract Test Suite
 *
 * Verifies:
 *  - Native iOS Siri / AppIntents / Action Button Swift sources & Expo plugin wiring
 *  - Share Extension handoff in chat.tsx (attachments) & schedule.tsx / CalendarImportSheet.tsx
 *  - Student Dossier one-tap PDF export
 *  - Walkie-Talkie REAL spoken Chinese WAV audio -> ASR -> LLM -> Postgres write -> auto-created chat_sessions/chat_messages -> /undo rollback
 *  - Minute-level Due-Reminder APNs Push Dispatcher (`cron_dispatch_due_reminders`) atomic single-delivery claim & zero-duplicate dedupe
 *
 * Strictly uses an isolated QA user & workspace, cleaned completely in `finally`.
 *
 * Run:
 *   LIVE_WORKCLAW=1 node scripts/b23-closure-e2e-test.mjs
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const MOBILE = path.join(ROOT, "mobile");

const LIVE = process.env.LIVE_WORKCLAW === "1";
const BASE_URL = (process.env.EDUPI_BASE_URL || "https://edupi.intelliclass.online").replace(/\/+$/, "");

let passed = 0;
let failed = 0;

async function test(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name} (${Date.now() - t0}ms)`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}: ${err?.stack || err}`);
  }
}

function loadWorkClawKeys() {
  const out = execFileSync(
    "ssh",
    [
      "ubuntu@43.134.4.108",
      "docker exec supabase_edge_runtime_edupi-desktop env | grep -E '^(SUPABASE_ANON_KEY|SUPABASE_SERVICE_ROLE_KEY)='",
    ],
    { encoding: "utf8", timeout: 15_000 },
  );
  const env = {};
  for (const line of out.split(/\r?\n/)) {
    const idx = line.indexOf("=");
    if (idx > 0) env[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  return env;
}

console.log("\n=== Build 23 (M30) Static & Contract Checks ===");

await test("1. Native iOS AppIntents / Siri Shortcuts Swift source & Xcode config plugin valid", async () => {
  const intentSwift = fs.readFileSync(
    path.join(MOBILE, "plugins/ios-extensions/EduPiAppIntents/EduPiAppIntents.swift"),
    "utf8",
  );
  const pluginSrc = fs.readFileSync(path.join(MOBILE, "plugins/withEduPiExtensions.js"), "utf8");
  const appJson = JSON.parse(fs.readFileSync(path.join(MOBILE, "app.json"), "utf8"));

  assert.ok(Number(appJson.expo.ios.buildNumber) >= 23, `Expected buildNumber >= 23, got ${appJson.expo.ios.buildNumber}`);
  assert.match(intentSwift, /import AppIntents/);
  assert.match(intentSwift, /struct StartEduPiVoiceCallIntent: AppIntent/);
  assert.match(intentSwift, /struct OpenEduPiChatIntent: AppIntent/);
  assert.match(intentSwift, /struct OpenEduPiScheduleIntent: AppIntent/);
  assert.match(intentSwift, /struct EduPiAppShortcuts: AppShortcutsProvider/);
  assert.match(intentSwift, /\\\(\.applicationName\)/);
  assert.match(pluginSrc, /EduPiAppIntents\.swift/);
  assert.match(pluginSrc, /addSourceFile/);
});

await test("2. Share Extension full handoff wired in chat.tsx, schedule.tsx & CalendarImportSheet.tsx", async () => {
  const chatSrc = fs.readFileSync(path.join(MOBILE, "src/app/chat.tsx"), "utf8");
  const schedSrc = fs.readFileSync(path.join(MOBILE, "src/app/schedule.tsx"), "utf8");
  const importSrc = fs.readFileSync(path.join(MOBILE, "src/components/CalendarImportSheet.tsx"), "utf8");

  assert.match(chatSrc, /params\.sharedUri/);
  assert.match(chatSrc, /new ExpoFile\(uri\)/);
  assert.match(chatSrc, /onSessionCreated=\{\(sid\)/);
  assert.match(schedSrc, /params\.sharedFileUri/);
  assert.match(schedSrc, /initialSharedFile=\{sharedImportFile\}/);
  assert.match(importSrc, /initialSharedFile\?: \{ uri: string; name: string \} \| null/);
});

await test("3. Walkie-Talkie 续聊 session handoff, RealtimeCallModal onSessionCreated & Student Dossier PDF export", async () => {
  const walkieSrc = fs.readFileSync(path.join(MOBILE, "src/components/GlobalWalkieTalkieHost.tsx"), "utf8");
  const realtimeSrc = fs.readFileSync(path.join(MOBILE, "src/components/RealtimeCallModal.tsx"), "utf8");
  const studentSrc = fs.readFileSync(path.join(MOBILE, "src/app/student/[id].tsx"), "utf8");

  assert.match(walkieSrc, /sessionId: res\.session_id/);
  assert.match(walkieSrc, /续聊/);
  assert.match(realtimeSrc, /onSessionCreatedRef\.current\?\.\(msg\.session_id\)/);
  assert.match(studentSrc, /exportArtifactPdfAndShare/);
  assert.match(studentSrc, /导出档案 PDF/);
});

if (LIVE) {
  console.log("\n=== Build 23 (M30) Live WorkClaw E2E (Real Audio + Auto-Session + Due-Reminder APNs Cron) ===");
  const { SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY } = loadWorkClawKeys();
  assert.ok(SUPABASE_ANON_KEY && SUPABASE_SERVICE_ROLE_KEY, "Missing Supabase keys from WorkClaw");

  const qaEmail = `qa-b23-${crypto.randomBytes(4).toString("hex")}@edupi.test`;
  const qaPassword = `QaB23!${crypto.randomBytes(6).toString("hex")}`;
  let qaUserId = null;
  let qaWorkspaceId = null;
  let qaToken = null;

  const adminRest = async (pathname, opts = {}) => {
    const res = await fetch(`${BASE_URL}/rest/v1${pathname}`, {
      method: opts.method || "GET",
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        "Accept-Profile": "edupi",
        "Content-Profile": "edupi",
        "Content-Type": "application/json",
        ...(opts.headers || {}),
      },
      ...(opts.body ? { body: JSON.stringify(opts.body) } : {}),
    });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null };
  };

  try {
    const createRes = await fetch(`${BASE_URL}/auth/v1/admin/users`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email: qaEmail, password: qaPassword, email_confirm: true }),
    });
    const created = await createRes.json();
    qaUserId = created.id;
    assert.ok(qaUserId, `Failed creating QA user: ${JSON.stringify(created)}`);

    const loginRes = await fetch(`${BASE_URL}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ email: qaEmail, password: qaPassword }),
    });
    const logged = await loginRes.json();
    qaToken = logged.access_token;
    assert.ok(qaToken, "Failed QA login");

    const wsRes = await fetch(`${BASE_URL}/functions/v1/edupi-account`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${qaToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        action: "create_workspace",
        request_id: `qa-b23-${Date.now()}`,
        mode: "cloud",
      }),
    });
    const wsJson = await wsRes.json();
    assert.ok(wsRes.ok && wsJson.ok, `Workspace create failed: ${JSON.stringify(wsJson)}`);
    qaWorkspaceId = wsJson.workspace_id;

    await test("4. Real spoken Chinese WAV audio -> Walkie-Talkie ASR -> create_task -> auto-created chat_session + messages -> /undo", async () => {
      const tmpAiff = path.join(os.tmpdir(), `edupi-b23-${Date.now()}.aiff`);
      const tmpWav = path.join(os.tmpdir(), `edupi-b23-${Date.now()}.wav`);
      try {
        // Generate real Chinese speech WAV locally with macOS TTS
        execFileSync("say", ["-v", "Tingting", "-o", tmpAiff, "帮我新建一个明天截止的任务，整理英语错题"], {
          timeout: 15_000,
        });
        execFileSync("afconvert", ["-f", "WAVE", "-d", "LEI16@16000", "-c", "1", tmpAiff, tmpWav], {
          timeout: 15_000,
        });
        const wavB64 = fs.readFileSync(tmpWav).toString("base64");
        assert.ok(wavB64.length > 4000, "Generated WAV too small");

        const cmdRes = await fetch(`${BASE_URL}/voice-realtime/command`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            token: qaToken,
            workspace_id: qaWorkspaceId,
            screen_context: "首页今日总览",
            audio_b64: wavB64,
            audio_format: "wav",
          }),
        });
        assert.equal(cmdRes.status, 200);
        const j = await cmdRes.json();
        assert.equal(j.ok, true, JSON.stringify(j));
        assert.ok((j.transcript || "").length >= 4, `Empty ASR transcript: ${JSON.stringify(j)}`);
        assert.ok(j.session_id && j.session_id.startsWith("voice-"), `Expected auto-created voice session_id: ${JSON.stringify(j)}`);
        const createAct = (j.actions || []).find((a) => a.tool === "create_task" && a.ok);
        assert.ok(createAct?.undo_token, `Expected create_task action from spoken WAV: ${JSON.stringify(j)}`);
        console.log(
          `        [Real Audio Walkie-Talkie] asr=${j.ms_asr}ms llm=${j.ms_llm}ms tools=${j.ms_tools}ms total=${j.ms_total}ms session=${j.session_id} transcript="${j.transcript}"`,
        );

        // Verify auto-created chat_session + 2 chat_messages exist in Postgres
        const sessRows = await adminRest(`/chat_sessions?select=session_id,title&workspace_id=eq.${qaWorkspaceId}&session_id=eq.${encodeURIComponent(j.session_id)}`);
        assert.equal(sessRows.json.length, 1, "Auto-created voice chat_session missing");
        const msgRows = await adminRest(`/chat_messages?select=role,content&workspace_id=eq.${qaWorkspaceId}&session_id=eq.${encodeURIComponent(j.session_id)}`);
        assert.equal(msgRows.json.length, 2, "Expected 2 persisted voice messages (user + assistant)");

        // Verify /undo rolls back the task cleanly
        const undoRes = await fetch(`${BASE_URL}/voice-realtime/undo`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            token: qaToken,
            workspace_id: qaWorkspaceId,
            undo_token: createAct.undo_token,
          }),
        });
        const uj = await undoRes.json();
        assert.equal(uj.ok, true, JSON.stringify(uj));
        const activeTasks = await adminRest(`/tasks?select=task_id&workspace_id=eq.${qaWorkspaceId}&deleted_at=is.null`);
        assert.equal(activeTasks.json.length, 0, "Expected task soft-deleted after undo");
      } finally {
        try { fs.unlinkSync(tmpAiff); } catch {}
        try { fs.unlinkSync(tmpWav); } catch {}
      }
    });

    await test("5. Minute-level Due-Reminder APNs Dispatcher claims due reminder atomically & prevents duplicates", async () => {
      const remId = `rem-due-qa-${crypto.randomBytes(4).toString("hex")}`;
      const dueAt = new Date(Date.now() - 30_000).toISOString();
      const ins = await adminRest("/reminder_notifications", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: {
          workspace_id: qaWorkspaceId,
          reminder_id: remId,
          title: "QA 到期推送测试",
          body: "验证 1 分钟到期提醒 APNs 原子派发",
          due_at: dueAt,
          dedupe_key: `qa-due-${remId}`,
        },
      });
      assert.equal(ins.status, 201, `Insert due reminder failed: ${JSON.stringify(ins)}`);

      // First dispatch -> must claim exactly 1 and stamp delivered_at
      const r1 = await fetch(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "cron_dispatch_due_reminders",
          workspace_id: qaWorkspaceId,
        }),
      });
      const j1 = await r1.json();
      assert.equal(r1.status, 200, JSON.stringify(j1));
      assert.equal(j1.ok, true);
      assert.equal(j1.claimed, 1, `Expected 1 claimed due reminder: ${JSON.stringify(j1)}`);
      assert.ok((j1.dispatched_ids || []).includes(remId));

      // Verify delivered_at stamped in Postgres
      const rowCheck = await adminRest(
        `/reminder_notifications?select=reminder_id,delivered_at&workspace_id=eq.${qaWorkspaceId}&reminder_id=eq.${encodeURIComponent(remId)}`,
      );
      assert.ok(rowCheck.json?.[0]?.delivered_at, "delivered_at must be stamped");

      // Second immediate dispatch -> must claim 0 (atomic dedupe!)
      const r2 = await fetch(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "cron_dispatch_due_reminders",
          workspace_id: qaWorkspaceId,
        }),
      });
      const j2 = await r2.json();
      assert.equal(r2.status, 200);
      assert.equal(j2.claimed, 0, `Duplicate dispatch occurred: ${JSON.stringify(j2)}`);
    });

    await test("6. WorkClaw /etc/cron.d/edupi-l4-proactive has active 1-minute due_reminders schedule", async () => {
      const cronTxt = execFileSync(
        "ssh",
        ["ubuntu@43.134.4.108", "cat /etc/cron.d/edupi-l4-proactive"],
        { encoding: "utf8", timeout: 10_000 },
      );
      assert.match(cronTxt, /\* \* \* \* \* root \/usr\/local\/bin\/edupi-l4-proactive-cron\.sh due_reminders/);
    });
  } finally {
    if (qaWorkspaceId) {
      await adminRest(`/chat_messages?workspace_id=eq.${qaWorkspaceId}`, { method: "DELETE" }).catch(() => {});
      await adminRest(`/chat_sessions?workspace_id=eq.${qaWorkspaceId}`, { method: "DELETE" }).catch(() => {});
      await adminRest(`/tasks?workspace_id=eq.${qaWorkspaceId}`, { method: "DELETE" }).catch(() => {});
      await adminRest(`/reminder_notifications?workspace_id=eq.${qaWorkspaceId}`, { method: "DELETE" }).catch(() => {});
      await adminRest(`/workspace_snapshots?workspace_id=eq.${qaWorkspaceId}`, { method: "DELETE" }).catch(() => {});
      await adminRest(`/workspace_members?workspace_id=eq.${qaWorkspaceId}`, { method: "DELETE" }).catch(() => {});
      await adminRest(`/workspaces?id=eq.${qaWorkspaceId}`, { method: "DELETE" }).catch(() => {});
    }
    if (qaUserId) {
      await fetch(`${BASE_URL}/auth/v1/admin/users/${qaUserId}`, {
        method: "DELETE",
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        },
      }).catch(() => {});
    }
  }
}

console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
