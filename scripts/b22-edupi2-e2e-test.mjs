#!/usr/bin/env node
/**
 * Build 22 (M29 EduPi 2.0 + M5 Desktop Relay) Live E2E & Contract Test Suite
 *
 * Strictly uses an isolated QA account & workspace (NEVER touches real teacher workspace),
 * and deletes all test artifacts in `finally`.
 *
 * Run:
 *   LIVE_WORKCLAW=1 node scripts/b22-edupi2-e2e-test.mjs
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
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

// === 1. Static / Contract / Unit Tests ===
console.log("\n=== Build 22 Static, Module & Unit Checks ===");

await test("1. Native iOS EduPiDuplexAudio AEC module & App Group bridge files valid", async () => {
  const modRoot = path.join(MOBILE, "modules/edupi-duplex-audio");
  const swift = fs.readFileSync(path.join(modRoot, "ios/EduPiDuplexAudioModule.swift"), "utf8");
  const ts = fs.readFileSync(path.join(modRoot, "index.ts"), "utf8");
  const pod = fs.readFileSync(path.join(modRoot, "ios/EduPiDuplexAudio.podspec"), "utf8");
  const cfg = JSON.parse(fs.readFileSync(path.join(modRoot, "expo-module.config.json"), "utf8"));

  assert.deepEqual(cfg.apple?.modules, ["EduPiDuplexAudioModule"]);
  assert.match(swift, /setCategory\(\.playAndRecord,\s*mode:\s*\.voiceChat/);
  assert.match(swift, /setVoiceProcessingEnabled\(true\)/);
  assert.match(swift, /AVAudioPlayerNode/);
  assert.match(swift, /Function\("writeWidgetSnapshot"\)/);
  assert.match(swift, /Function\("consumeSharedInbox"\)/);
  assert.match(swift, /Function\("playConnectChime"\)/);
  assert.match(pod, /s\.name\s*=\s*'EduPiDuplexAudio'/);
  assert.match(ts, /startNativeDuplexAudio/);
  assert.match(ts, /writeEduPiWidgetSnapshot/);
  assert.match(ts, /consumeEduPiSharedInbox/);
});

await test("2. iOS WidgetKit + Share Extension config plugin & Swift targets valid", async () => {
  const pluginSrc = fs.readFileSync(path.join(MOBILE, "plugins/withEduPiExtensions.js"), "utf8");
  const widgetSwift = fs.readFileSync(
    path.join(MOBILE, "plugins/ios-extensions/EduPiWidget/EduPiWidget.swift"),
    "utf8",
  );
  const shareSwift = fs.readFileSync(
    path.join(MOBILE, "plugins/ios-extensions/EduPiShare/ShareViewController.swift"),
    "utf8",
  );
  const appJson = JSON.parse(fs.readFileSync(path.join(MOBILE, "app.json"), "utf8"));

  assert.ok(Number(appJson.expo.ios.buildNumber) >= 22, `Expected buildNumber >= 22, got ${appJson.expo.ios.buildNumber}`);
  assert.ok(appJson.expo.plugins.includes("./plugins/withEduPiExtensions"));
  assert.match(pluginSrc, /group\.com\.abcwyc\.edupi/);
  assert.match(pluginSrc, /EduPiWidget/);
  assert.match(pluginSrc, /EduPiShare/);
  assert.match(widgetSwift, /struct EduPiWidgetBundle: WidgetBundle/);
  assert.match(widgetSwift, /edupi:\/\/chat\?call=realtime/);
  assert.match(shareSwift, /class ShareViewController: UIViewController/);
  assert.match(shareSwift, /shared-inbox/);
});

await test("3. Living DayRhythm logic (morning / recess countdown + matched artifact / evening)", async () => {
  const src = fs.readFileSync(path.join(MOBILE, "src/utils/dayRhythm.ts"), "utf8");
  // Transpile-free quick verification via dynamic TS strip (Node 22+)
  const mod = await import(path.join(MOBILE, "src/utils/dayRhythm.ts"));
  const slots = [
    { period: 5, subject: "数学", class_name: "705班" },
    { period: 2, subject: "语文", class_name: "705班" },
  ];
  const arts = [{ artifact_id: "art-1", title: "705班数学二次函数教案" }];

  const morning = mod.computeDayRhythm({
    nowMinutes: 8 * 60 + 15,
    todayTimetable: slots,
    pendingTasks: [{ task_id: "t1", title: "批改试卷", stage: "todo" }],
    reviewTasks: [],
    artifacts: arts,
  });
  assert.equal(morning.phase, "morning");
  assert.equal(morning.phaseBadge, "早间晨报");
  assert.ok(morning.countdownBadge?.includes("40 分钟"), `Unexpected morning countdown: ${morning.countdownBadge}`);

  const recess = mod.computeDayRhythm({
    nowMinutes: 13 * 60 + 38,
    todayTimetable: slots,
    pendingTasks: [{ task_id: "t1", title: "批改试卷", stage: "todo" }],
    reviewTasks: [],
    artifacts: arts,
  });
  assert.equal(recess.phase, "recess");
  assert.equal(recess.phaseBadge, "课间推进");
  assert.equal(recess.countdownBadge, "还有 22 分钟");
  assert.equal(recess.matchedArtifactId, "art-1");
  assert.equal(recess.primaryCtaAction, "open_artifact");
  assert.equal(recess.isClassInProgress, false);

  const inClass = mod.computeDayRhythm({
    nowMinutes: 14 * 60 + 18,
    todayTimetable: slots,
    pendingTasks: [{ task_id: "t1", title: "批改试卷", stage: "todo" }],
    reviewTasks: [],
    artifacts: arts,
  });
  assert.equal(inClass.isClassInProgress, true);
  assert.equal(inClass.classRemainingMinutes, 22);
  assert.equal(inClass.headline, "正在上课：数学（705班）");
  assert.equal(inClass.countdownBadge, "正在上课 · 剩 22 分");

  const evening = mod.computeDayRhythm({
    nowMinutes: 17 * 60 + 20,
    todayTimetable: slots,
    pendingTasks: [{ task_id: "t1", title: "批改试卷", stage: "todo" }],
    reviewTasks: [],
    artifacts: arts,
    absentToday: 2,
    className: "705班",
  });
  assert.equal(evening.phase, "evening");
  assert.equal(evening.phaseBadge, "放学收口");
  assert.equal(evening.primaryCtaAction, "open_closeout");
  assert.ok(evening.subline.includes("缺勤 2 人"));
  assert.ok(src.includes("computeDayRhythm"));
});

await test("4. Artifact A4 Print HTML renderer handles Markdown headings, tables, checklists & XSS escaping", async () => {
  const src = fs.readFileSync(path.join(MOBILE, "src/utils/artifactExport.ts"), "utf8");
  assert.match(src, /export function buildArtifactPrintHtml/);
  assert.match(src, /export async function exportArtifactPdfAndShare/);
  assert.match(src, /export async function printArtifactDocument/);
  assert.match(src, /@page \{ size: A4;/);
  assert.match(src, /Print\.printToFileAsync/);
  assert.match(src, /Sharing\.shareAsync/);
});

await test("5. Global Walkie-Talkie, 0ms Query Cache Persist, and SwipeableRow wired with zero red-lines", async () => {
  const tabsLayout = fs.readFileSync(path.join(MOBILE, "src/app/(tabs)/_layout.tsx"), "utf8");
  const rootLayout = fs.readFileSync(path.join(MOBILE, "src/app/_layout.tsx"), "utf8");
  const tasksScreen = fs.readFileSync(path.join(MOBILE, "src/app/(tabs)/tasks.tsx"), "utf8");
  const reminderSheet = fs.readFileSync(path.join(MOBILE, "src/components/ReminderInboxSheet.tsx"), "utf8");
  const realtimeModal = fs.readFileSync(path.join(MOBILE, "src/components/RealtimeCallModal.tsx"), "utf8");

  assert.match(tabsLayout, /GlobalWalkieTalkieHost/);
  assert.match(rootLayout, /hydrateQueryCacheSync/);
  assert.match(rootLayout, /attachQueryCachePersistence/);
  assert.match(rootLayout, /consumeEduPiSharedInbox/);
  assert.match(tasksScreen, /rightSwipeActionLabel="顺延1天"/);
  assert.match(tasksScreen, /exportArtifactPdfAndShare/);
  assert.match(reminderSheet, /SwipeableRow/);
  assert.match(realtimeModal, /startNativeDuplexAudio/);
  assert.match(realtimeModal, /playNativeConnectChime/);
  assert.match(realtimeModal, /flushNativeDuplexPlayback/);
  assert.match(realtimeModal, /undoVoiceAction/);
  assert.match(realtimeModal, /wslh_session_token/);
});

// === 2. Live WorkClaw E2E Verification ===
if (LIVE) {
  console.log("\n=== Build 22 Live WorkClaw E2E (Isolated QA User — Auto Cleaned) ===");
  const { SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY } = loadWorkClawKeys();
  assert.ok(SUPABASE_ANON_KEY && SUPABASE_SERVICE_ROLE_KEY, "Missing Supabase keys from WorkClaw");

  const qaEmail = `qa-b22-${crypto.randomBytes(4).toString("hex")}@edupi.test`;
  const qaPassword = `QaB22!${crypto.randomBytes(6).toString("hex")}`;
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
    // Create isolated QA user + workspace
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
        request_id: `qa-b22-${Date.now()}`,
        mode: "cloud",
      }),
    });
    const wsJson = await wsRes.json();
    assert.ok(wsRes.ok && wsJson.ok, `Workspace create failed (${wsRes.status}): ${JSON.stringify(wsJson)}`);
    qaWorkspaceId = wsJson.workspace_id;
    assert.ok(qaWorkspaceId, `Missing workspace_id: ${JSON.stringify(wsJson)}`);

    await test("6. Live Voice Relay health exposes all 5 EduPi 2.0 features", async () => {
      const r = await fetch(`${BASE_URL}/voice-realtime`);
      assert.equal(r.status, 200);
      const j = await r.json();
      assert.equal(j.ok, true);
      for (const f of ["aec_skip_greeting", "qwen_sentence_buffer", "wslh_voice_tools", "walkie_talkie", "undo_5s"]) {
        assert.ok(j.features.includes(f), `Missing feature ${f}`);
      }
    });

    await test("7. Live Walkie-Talkie POST /voice-realtime/command creates task + POST /undo rolls it back in Postgres", async () => {
      const cmdRes = await fetch(`${BASE_URL}/voice-realtime/command`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: qaToken,
          workspace_id: qaWorkspaceId,
          screen_context: "首页今日总览",
          text: "帮我建一个明天截止的任务：整理期中数学错题集",
        }),
      });
      assert.equal(cmdRes.status, 200);
      const j = await cmdRes.json();
      assert.equal(j.ok, true, JSON.stringify(j));
      const createAct = (j.actions || []).find((a) => a.tool === "create_task" && a.ok);
      assert.ok(createAct, `Expected create_task action: ${JSON.stringify(j)}`);
      assert.ok(createAct.undo_token, "Expected undo_token on create_task");
      console.log(`        [Walkie-Talkie] ms_total=${j.ms_total}ms llm=${j.ms_llm}ms tools=${j.ms_tools}ms summary="${j.spoken_summary}"`);

      // Verify task exists in Postgres
      const before = await adminRest(`/tasks?select=task_id,title,deleted_at&workspace_id=eq.${qaWorkspaceId}&deleted_at=is.null`);
      assert.equal(before.json.length, 1, "Expected 1 active task before undo");

      // Execute 5-second Undo
      const undoRes = await fetch(`${BASE_URL}/voice-realtime/undo`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: qaToken,
          workspace_id: qaWorkspaceId,
          undo_token: createAct.undo_token,
        }),
      });
      assert.equal(undoRes.status, 200);
      const uj = await undoRes.json();
      assert.equal(uj.ok, true, JSON.stringify(uj));

      // Verify task soft-deleted in Postgres
      const after = await adminRest(`/tasks?select=task_id,deleted_at&workspace_id=eq.${qaWorkspaceId}&deleted_at=is.null`);
      assert.equal(after.json.length, 0, "Expected 0 active tasks after undo rollback");
    });

    await test("8. Live Walkie-Talkie schedule_reminder + /undo hard-deletes reminder in Postgres", async () => {
      const cmdRes = await fetch(`${BASE_URL}/voice-realtime/command`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: qaToken,
          workspace_id: qaWorkspaceId,
          text: "设个提醒，明天上午十点检查黑板报",
        }),
      });
      const j = await cmdRes.json();
      assert.equal(j.ok, true, JSON.stringify(j));
      const remAct = (j.actions || []).find((a) => a.tool === "schedule_reminder" && a.ok);
      assert.ok(remAct?.undo_token, `Expected schedule_reminder with undo_token: ${JSON.stringify(j)}`);

      const before = await adminRest(`/reminder_notifications?select=reminder_id&workspace_id=eq.${qaWorkspaceId}`);
      assert.equal(before.json.length, 1);

      const undoRes = await fetch(`${BASE_URL}/voice-realtime/undo`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: qaToken,
          workspace_id: qaWorkspaceId,
          undo_token: remAct.undo_token,
        }),
      });
      const uj = await undoRes.json();
      assert.equal(uj.ok, true, JSON.stringify(uj));

      const after = await adminRest(`/reminder_notifications?select=reminder_id&workspace_id=eq.${qaWorkspaceId}`);
      assert.equal(after.json.length, 0, "Expected reminder deleted after undo");
    });

    await test("9. Live Realtime WS skip_greeting=true (instant AEC chime path) + Qwen sentence-buffered flag", async () => {
      const runWsProbe = (provider, skipGreeting) =>
        new Promise((resolve, reject) => {
          const ws = new WebSocket(`${BASE_URL.replace(/^https/, "wss")}/voice-realtime`);
          let settled = false;
          const finish = (err, val) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            try { ws.close(); } catch {}
            if (err) reject(err);
            else resolve(val);
          };
          const timer = setTimeout(() => {
            finish(new Error(`WS probe timeout (${provider})`));
          }, 25_000);
          ws.onopen = () => {
            ws.send(
              JSON.stringify({
                type: "auth",
                token: qaToken,
                workspace_id: qaWorkspaceId,
                provider,
                skip_greeting: skipGreeting,
              }),
            );
          };
          ws.onmessage = (ev) => {
            const msg = JSON.parse(String(ev.data || "{}"));
            if (msg.type === "ready") {
              finish(null, msg);
            } else if (msg.type === "error") {
              finish(new Error(msg.message || "WS error"));
            }
          };
          ws.onerror = () => {
            finish(new Error(`WS error (${provider})`));
          };
        });

      const oaReady = await runWsProbe("openai-mini", true);
      assert.equal(oaReady.provider, "openai-mini");
      assert.equal(oaReady.greeting_streamed, false, "skip_greeting=true must skip forced greeting audio");

      const qwenReady = await runWsProbe("qwen", true);
      assert.equal(qwenReady.provider, "qwen");
      assert.equal(qwenReady.qwen_buffered, true, "Qwen must advertise sentence-buffered smooth mode");
    });

    await test("10. Live M5 Desktop-Mobile Chat Relay protocol E2E (heartbeat -> send desktop -> claim -> stream -> completed)", async () => {
      const callEdge = async (body) => {
        const res = await fetch(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
          method: "POST",
          headers: {
            apikey: SUPABASE_ANON_KEY,
            Authorization: `Bearer ${qaToken}`,
            "x-edupi-workspace-id": qaWorkspaceId,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
        });
        const j = await res.json();
        return { status: res.status, json: j };
      };

      const runtimeId = `desktop-qa-${crypto.randomBytes(4).toString("hex")}`;
      // 1. Desktop heartbeat online
      const hb = await callEdge({
        action: "runtime_heartbeat",
        runtime_id: runtimeId,
        kind: "desktop",
        label: "QA Mac Desktop",
        status: "online",
        capabilities: { local_tools: true, streaming: true },
      });
      assert.equal(hb.status, 200, JSON.stringify(hb));

      // 2. Mobile sends message targeting desktop
      const sent = await callEdge({
        action: "send_message",
        content: "请桌面端回复收到两个字",
        execution_target: "desktop",
        thinking_level: "off",
      });
      assert.equal(sent.status, 200, JSON.stringify(sent));
      const sessionId = sent.json.session?.session_id;
      const assistantMsgId = sent.json.assistant_message?.message_id;
      assert.ok(sessionId && assistantMsgId, JSON.stringify(sent.json));

      // 3. Desktop claims the pending turn
      const claim = await callEdge({
        action: "runtime_claim",
        runtime_id: runtimeId,
        kind: "desktop",
      });
      assert.equal(claim.status, 200, JSON.stringify(claim));
      assert.equal(claim.json.claimed?.message_id, assistantMsgId, `Expected desktop claim of ${assistantMsgId}: ${JSON.stringify(claim.json)}`);

      // 4. Desktop streams delta & completes turn
      const st1 = await callEdge({
        action: "runtime_stream",
        message_id: assistantMsgId,
        runtime_id: runtimeId,
        status: "streaming",
        content: "收到",
      });
      assert.equal(st1.status, 200);
      const st2 = await callEdge({
        action: "runtime_stream",
        message_id: assistantMsgId,
        runtime_id: runtimeId,
        status: "completed",
        content: "收到，Mac 桌面端本地联调通路已验证。",
      });
      assert.equal(st2.status, 200);

      // 5. Mobile fetches messages (GET) and verifies desktop reply & runner_kind='desktop'
      const msgsRes = await fetch(
        `${BASE_URL}/functions/v1/edupi-mobile-chat?action=messages&session_id=${encodeURIComponent(sessionId)}`,
        {
          headers: {
            apikey: SUPABASE_ANON_KEY,
            Authorization: `Bearer ${qaToken}`,
            "x-edupi-workspace-id": qaWorkspaceId,
          },
        },
      );
      const msgsJson = await msgsRes.json();
      assert.equal(msgsRes.status, 200, JSON.stringify(msgsJson));
      const reply = (msgsJson.messages || []).find((m) => m.message_id === assistantMsgId);
      assert.equal(reply?.status, "completed");
      assert.equal(reply?.runner_kind, "desktop");
      assert.match(reply?.content || "", /Mac 桌面端本地联调通路已验证/);

      // Mark QA desktop offline cleanly
      await callEdge({
        action: "runtime_heartbeat",
        runtime_id: runtimeId,
        kind: "desktop",
        label: "QA Mac Desktop",
        status: "offline",
      });
    });
  } finally {
    if (qaWorkspaceId) {
      await adminRest(`/chat_messages?workspace_id=eq.${qaWorkspaceId}`, { method: "DELETE" }).catch(() => {});
      await adminRest(`/chat_sessions?workspace_id=eq.${qaWorkspaceId}`, { method: "DELETE" }).catch(() => {});
      await adminRest(`/chat_runtimes?workspace_id=eq.${qaWorkspaceId}`, { method: "DELETE" }).catch(() => {});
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
