#!/usr/bin/env node
/**
 * Build 29 (M36) End-to-End & Contract Verification Suite
 *
 * Verifies Scheme 2 Urgent Incoming Call ("WeChat/FaceTime-style" AI Proactive Voice Call):
 *  1. Static & asset contracts:
 *     - Custom `edupi-ringtone.wav` exists, valid RIFF/WAVE PCM header, < 30s APNs duration limit
 *     - `app.json` buildNumber >= 29 + `edupi-ringtone.wav` registered in `expo-notifications.sounds`
 *     - iOS notification category `EDUPI_INCOMING_CALL` (`ANSWER_CALL` / `SNOOZE_10M`)
 *     - `UrgentIncomingCallHost`, `UrgentCallSettingsSheet`, `_layout.tsx`, `workbench.tsx`, `RealtimeCallModal`
 *  2. Live WorkClaw End-to-End (when `LIVE_WORKCLAW=1`, strict isolated QA user/workspace cleaned in `finally`):
 *     - `GET ?mode=harness` exposes >= 35 Cloud Tools including `edupi_schedule_urgent_call`
 *     - `POST trigger_urgent_call` immediate -> `status='ringing'` + `pushed_at` set + dedupe guard
 *     - `GET ?mode=urgent_calls` returns active ringing call
 *     - `POST respond_urgent_call` (`snooze`, `answer`, `decline`, `cancel`) state machine & persistence
 *     - `POST cron_dispatch_due_reminders` claims due scheduled call atomically ONCE (zero double-ring!)
 *     - Live public WSS `edupi-voice-relay` with `opening_briefing`: 小派 speaks FIRST automatically
 *       with real WAV audio + Chinese spoken transcript citing the emergency topic, without false auto-hangup
 *       or false heavy-task safety-net dispatch!
 *
 * Run:
 *   LIVE_WORKCLAW=1 node scripts/b29-urgent-call-e2e-test.mjs
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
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

console.log("\n=== Build 29 (M36) Urgent Incoming Call Contract & Asset Checks ===");

await test("1. Custom edupi-ringtone.wav is valid RIFF/WAVE PCM and under Apple 30s APNs limit", async () => {
  const wavPath = path.join(MOBILE, "assets/sounds/edupi-ringtone.wav");
  assert.ok(fs.existsSync(wavPath), "Missing mobile/assets/sounds/edupi-ringtone.wav");
  const buf = fs.readFileSync(wavPath);
  assert.equal(buf.subarray(0, 4).toString("ascii"), "RIFF", "Invalid RIFF header");
  assert.equal(buf.subarray(8, 12).toString("ascii"), "WAVE", "Invalid WAVE header");
  const byteRate = buf.readUInt32LE(28);
  const dataSize = buf.length - 44;
  const durationSec = dataSize / byteRate;
  assert.ok(durationSec >= 2.0 && durationSec < 29.0, `Unexpected ringtone duration: ${durationSec.toFixed(2)}s`);
});

await test("2. Mobile app.json, iOS notification category, UrgentIncomingCallHost & SettingsSheet wiring", async () => {
  const appJson = JSON.parse(fs.readFileSync(path.join(MOBILE, "app.json"), "utf8"));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 29, `Expected buildNumber >= 29, got ${appJson.expo.ios.buildNumber}`);
  const notifPlugin = appJson.expo.plugins.find(
    (p) => Array.isArray(p) && p[0] === "expo-notifications",
  );
  assert.ok(notifPlugin && Array.isArray(notifPlugin[1]?.sounds), "Missing expo-notifications sounds");
  assert.ok(
    notifPlugin[1].sounds.includes("./assets/sounds/edupi-ringtone.wav"),
    "edupi-ringtone.wav not registered in app.json expo-notifications.sounds",
  );

  const notifSrc = fs.readFileSync(path.join(MOBILE, "src/utils/notifications.ts"), "utf8");
  assert.match(notifSrc, /EDUPI_INCOMING_CALL/);
  assert.match(notifSrc, /ANSWER_CALL/);
  assert.match(notifSrc, /SNOOZE_10M/);
  assert.match(notifSrc, /setNotificationCategoryAsync/);

  const hostSrc = fs.readFileSync(path.join(MOBILE, "src/components/UrgentIncomingCallHost.tsx"), "utf8");
  assert.match(hostSrc, /edupi-ringtone\.wav/);
  assert.match(hostSrc, /table:\s*'urgent_calls'/);
  assert.match(hostSrc, /RealtimeCallModal/);
  assert.match(hostSrc, /openingBriefing/);
  assert.ok(!hostSrc.includes("react-native-reanimated"), "Must never import react-native-reanimated");

  const sheetSrc = fs.readFileSync(path.join(MOBILE, "src/components/UrgentCallSettingsSheet.tsx"), "utf8");
  assert.match(sheetSrc, /立即模拟一通紧急来电/);
  assert.match(sheetSrc, /5 秒后锁屏来电测试/);
  assert.match(sheetSrc, /emitLocalUrgentCall/);

  const layoutSrc = fs.readFileSync(path.join(MOBILE, "src/app/_layout.tsx"), "utf8");
  assert.match(layoutSrc, /<UrgentIncomingCallHost\s*\/>/);
  assert.match(layoutSrc, /data\?\.type === 'urgent_call'/);

  const wbSrc = fs.readFileSync(path.join(MOBILE, "src/app/(tabs)/workbench.tsx"), "utf8");
  assert.match(wbSrc, /UrgentCallSettingsSheet/);
  assert.match(wbSrc, /小派紧急来电/);

  const rtSrc = fs.readFileSync(path.join(MOBILE, "src/components/RealtimeCallModal.tsx"), "utf8");
  assert.match(rtSrc, /opening_briefing:/);
  assert.match(rtSrc, /opening_briefing_active/);
  assert.match(rtSrc, /openingHoldUntilRef/);

  // Build 30 (M37) bugfix guards: Zhixue ATS changyan.com/zhixue.com, non-blocking audio enqueue,
  // zero heavy WebView BotAvatarCanvas on ringing screen, Time-Sensitive entitlement & Lock Screen urgent_call Live Activity
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 30, `Expected buildNumber >= 30, got ${appJson.expo.ios.buildNumber}`);
  const ats = appJson.expo.ios.infoPlist?.NSAppTransportSecurity;
  assert.ok(ats?.NSExceptionDomains?.["changyan.com"]?.NSExceptionAllowsInsecureHTTPLoads, "Missing changyan.com ATS exception");
  assert.ok(ats?.NSExceptionDomains?.["zhixue.com"]?.NSExceptionAllowsInsecureHTTPLoads, "Missing zhixue.com ATS exception");

  const zhixueSrc = fs.readFileSync(path.join(MOBILE, "src/app/zhixue.tsx"), "utf8");
  assert.match(zhixueSrc, /originWhitelist=/);
  assert.match(zhixueSrc, /changyan\.com/);
  assert.match(zhixueSrc, /zxbReport\/base\/common\/getToken/);

  // Build 35 (M42): Restored 30fps-capped living BotAvatarCanvas on ringing overlay (tears down cleanly before 120ms handoff)
  assert.match(hostSrc, /BotAvatarCanvas/);
  assert.match(hostSrc, /setIsAudioActiveAsync\(false\)/);
  assert.match(hostSrc, /activityKind:\s*'urgent_call'/);

  const swiftSrc = fs.readFileSync(
    path.join(MOBILE, "modules/edupi-duplex-audio/ios/EduPiDuplexAudioModule.swift"),
    "utf8",
  );
  assert.match(swiftSrc, /Function\("enqueueAudioBase64"\)[\s\S]{0,220}self\.audioQueue\.async/);

  const pluginSrc = fs.readFileSync(path.join(MOBILE, "plugins/withEduPiExtensions.js"), "utf8");
  assert.match(pluginSrc, /com\.apple\.developer\.usernotifications\.time-sensitive/);

  const widgetSwift = fs.readFileSync(
    path.join(MOBILE, "plugins/ios-extensions/EduPiWidget/EduPiWidget.swift"),
    "utf8",
  );
  assert.match(widgetSwift, /kind == "urgent_call"/);
  assert.match(widgetSwift, /edupi:\/\/urgent-call\?answer=1/);

  // Build 31 (M38) native Zhixue QR engine, freeze-free call handoff, 30fps BotAvatar & Workbench Command Hub
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 31, `Expected buildNumber >= 31, got ${appJson.expo.ios.buildNumber}`);
  assert.match(swiftSrc, /private final class ZhixueNativeQrClient/);
  assert.match(swiftSrc, /CIQRCodeGenerator/);
  assert.match(swiftSrc, /AsyncFunction\("zhixueCreateNativeQr"\)/);
  assert.match(swiftSrc, /AsyncFunction\("zhixuePollNativeQr"\)/);
  assert.match(swiftSrc, /willPerformHTTPRedirection/);
  assert.match(swiftSrc, /\/edition\/code\/create/);
  assert.match(swiftSrc, /\/edition\/code\/status/);

  const modIndex = fs.readFileSync(
    path.join(MOBILE, "modules/edupi-duplex-audio/index.ts"),
    "utf8",
  );
  assert.match(modIndex, /export async function zhixueCreateNativeQr/);
  assert.match(modIndex, /export async function zhixuePollNativeQr/);

  assert.match(zhixueSrc, /viewMode === 'native_qr'/);
  assert.match(zhixueSrc, /zhixueCreateNativeQr/);
  assert.match(zhixueSrc, /zhixuePollNativeQr/);

  // Ringing overlay must be a pure native <View> overlay (zero UIKit <Modal> collision on Answer!)
  assert.ok(!/<Modal\s+visible/.test(hostSrc) && !/\bModal\b,/.test(hostSrc), "UrgentIncomingCallHost must NOT render a UIKit <Modal> overlay");
  assert.match(hostSrc, /stopRingingMedia\(false\)/);

  const botSrc = fs.readFileSync(path.join(MOBILE, "src/components/BotAvatarCanvas.tsx"), "utf8");
  assert.match(botSrc, /Math\.max\(31,[\s\S]*now - lastDraw < minGap/);
  assert.match(botSrc, /Math\.min\(1\.5, window\.devicePixelRatio \|\| 1\.5\)/);

  assert.match(rtSrc, /const \[perm, sessionRes\] = await Promise\.all\(/);
  assert.match(rtSrc, /now - lastUiMeterAtRef\.current >= 180/);
  assert.match(rtSrc, /紧急来电 ·/);

  assert.match(wbSrc, /styles\.metricRow/);
  assert.match(wbSrc, /styles\.tileGrid/);
  assert.match(wbSrc, /zhixueQuery/);

  // Build 32 (M39) BreathingDot live class indicator, Scheme A editorial proactive card (zero rotating SVG beam),
  // Home dedupe/tactile polish, Homeroom 2x2 slim-down & Workspace completed task strikethrough
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 32, `Expected buildNumber >= 32, got ${appJson.expo.ios.buildNumber}`);
  const pillSrc = fs.readFileSync(path.join(MOBILE, "src/ui/Pill.tsx"), "utf8");
  assert.match(pillSrc, /export function BreathingDot/);
  assert.match(pillSrc, /pulseDot\?: boolean/);

  const beamSrc = fs.readFileSync(path.join(MOBILE, "src/ui/BorderBeamCard.tsx"), "utf8");
  assert.ok(!beamSrc.includes("strokeDashoffset"), "BorderBeamCard must NOT render rotating SVG strokeDashoffset line");
  assert.ok(!beamSrc.includes("requestAnimationFrame"), "BorderBeamCard must NOT run 30fps JS requestAnimationFrame loop");

  const pulseSrc = fs.readFileSync(path.join(MOBILE, "src/components/ProactivePulseSection.tsx"), "utf8");
  assert.match(pulseSrc, /editorialRail/);
  assert.match(pulseSrc, /PulseMetaLine|BreathingDot/);
  assert.ok(!pulseSrc.includes("BorderBeamCard"), "ProactivePulseSection must use Scheme A editorial rail instead of BorderBeamCard");

  const homeSrc = fs.readFileSync(path.join(MOBILE, "src/app/(tabs)/index.tsx"), "utf8");
  assert.match(homeSrc, /dayRhythm\.isClassInProgress/);
  assert.match(homeSrc, /rhythmLiveRail/);
  assert.match(homeSrc, /pulseDot/);
  assert.match(homeSrc, /launchIconBadge/);

  const hrSrc = fs.readFileSync(path.join(MOBILE, "src/app/(tabs)/homeroom.tsx"), "utf8");
  assert.match(hrSrc, /homeroomTileGrid/);

  const tasksSrc = fs.readFileSync(path.join(MOBILE, "src/app/(tabs)/tasks.tsx"), "utf8");
  assert.match(tasksSrc, /strikethrough=\{isDone\}/);

  // Build 33 (M40) Zhixue /container/ssoservice.jsp CAS fix + Classroom Suite (Classes/Seating/Dual Grades/Duty Calendar)
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 33, `Expected buildNumber >= 33, got ${appJson.expo.ios.buildNumber}`);
  assert.match(swiftSrc, /container\/ssoservice\.jsp/);
  assert.match(swiftSrc, /%2Fcontainer%2Fssoservice\.jsp/);
  assert.match(swiftSrc, /sso_from=zhixuesso/);

  const seatGradeSrc = fs.readFileSync(
    path.join(MOBILE, "src/components/WslhSeatingAndGradesSheets.tsx"),
    "utf8",
  );
  assert.match(seatGradeSrc, /buildSeatingPrintHtml/);
  assert.match(seatGradeSrc, /TrendSparklineChart/);
  assert.match(seatGradeSrc, /fetchZhixueStatus/);
  assert.match(seatGradeSrc, /讲台在前/);

  const dutySrc = fs.readFileSync(
    path.join(MOBILE, "src/components/WslhDutyAndPeSheets.tsx"),
    "utf8",
  );
  assert.match(dutySrc, /dutyDayCard/);
  assert.match(dutySrc, /duty_excellent/);
  assert.match(dutySrc, /两周周历/);

  const classesSrc = fs.readFileSync(path.join(MOBILE, "src/app/(tabs)/classes.tsx"), "utf8");
  assert.match(classesSrc, /SwipeableRow/);
  assert.match(classesSrc, /WslhDutySheet/);
  assert.match(classesSrc, /pulseMetrics/);
});

if (LIVE) {
  console.log("\n=== Build 29 (M36) Live WorkClaw Urgent Call + Cron + WSS Opening Briefing E2E ===");
  const keys = loadWorkClawKeys();
  const anonKey = keys.SUPABASE_ANON_KEY;
  const serviceKey = keys.SUPABASE_SERVICE_ROLE_KEY;
  assert.ok(anonKey && serviceKey, "Failed to load WorkClaw keys");

  const suffix = crypto.randomUUID().slice(0, 8);
  const qaEmail = `qa-b29-${suffix}@edupi.local`;
  const qaPassword = `QaB29!${suffix}99`;
  let qaUserId = null;
  let qaWorkspaceId = null;
  let qaAccessToken = null;

  async function edgeCall(method, queryOrBody, { useService = false } = {}) {
    const isGet = method === "GET";
    const qs = isGet && queryOrBody ? new URLSearchParams(queryOrBody).toString() : "";
    const url = `${BASE_URL}/functions/v1/edupi-mobile-chat${qs ? `?${qs}` : ""}`;
    const res = await fetch(url, {
      method,
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${useService ? serviceKey : qaAccessToken}`,
        ...(useService ? {} : { "x-edupi-workspace-id": qaWorkspaceId }),
        ...(isGet ? {} : { "Content-Type": "application/json" }),
      },
      body: isGet ? undefined : JSON.stringify(queryOrBody),
    });
    const text = await res.text();
    let data = {};
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
    return { status: res.status, data };
  }

  try {
    // Provision isolated QA user + workspace via edupi-account
    const createUserRes = await fetch(`${BASE_URL}/auth/v1/admin/users`, {
      method: "POST",
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ email: qaEmail, password: qaPassword, email_confirm: true }),
    });
    const createdUser = await createUserRes.json();
    assert.ok(createdUser.id, `Failed to create QA user: ${JSON.stringify(createdUser)}`);
    qaUserId = createdUser.id;

    const signInRes = await fetch(`${BASE_URL}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: anonKey, "Content-Type": "application/json" },
      body: JSON.stringify({ email: qaEmail, password: qaPassword }),
    });
    const signInData = await signInRes.json();
    assert.ok(signInData.access_token, `QA login failed: ${JSON.stringify(signInData)}`);
    qaAccessToken = signInData.access_token;

    const wsRes = await fetch(`${BASE_URL}/functions/v1/edupi-account`, {
      method: "POST",
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${qaAccessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        action: "create_workspace",
        request_id: `qa-b29-${Date.now()}`,
        mode: "cloud",
      }),
    });
    const wsJson = await wsRes.json();
    assert.ok(wsRes.ok && wsJson.ok && wsJson.workspace_id, `Workspace create failed: ${JSON.stringify(wsJson)}`);
    qaWorkspaceId = wsJson.workspace_id;

    await test("3. Live GET ?mode=harness exposes 35 Cloud Tools including edupi_schedule_urgent_call", async () => {
      const res = await edgeCall("GET", { mode: "harness" });
      assert.equal(res.status, 200, JSON.stringify(res.data));
      const tools = res.data?.harness?.builtin_tools || [];
      assert.ok(tools.length >= 35, `Expected >= 35 builtin tools, got ${tools.length}`);
      assert.ok(
        tools.some((t) => t.name === "edupi_schedule_urgent_call"),
        "Missing edupi_schedule_urgent_call in live harness catalog",
      );
    });

    let liveCallId = null;

    await test("4. Live trigger_urgent_call (immediate) + dedupe guard + GET ?mode=urgent_calls", async () => {
      const dedupeKey = `qa-b29-dedupe-${suffix}`;
      const r1 = await edgeCall("POST", {
        action: "trigger_urgent_call",
        title: "初二数学随堂测 5 分钟后开考",
        briefing: "分层随堂测和答题卡已经就绪，请确认是否现在发给课代表打印。",
        urgency: "critical",
        category: "class_soon",
        delay_seconds: 0,
        dedupe_key: dedupeKey,
      });
      assert.equal(r1.status, 200, JSON.stringify(r1.data));
      assert.equal(r1.data.ok, true);
      assert.equal(r1.data.deduplicated, false);
      assert.equal(r1.data.call.status, "ringing");
      assert.ok(r1.data.call.ring_started_at, "Missing ring_started_at");
      liveCallId = r1.data.call.call_id;

      // Duplicate key must be deduplicated cleanly
      const r2 = await edgeCall("POST", {
        action: "trigger_urgent_call",
        title: "重复呼叫",
        briefing: "不应重复响铃",
        delay_seconds: 0,
        dedupe_key: dedupeKey,
      });
      assert.equal(r2.status, 200);
      assert.equal(r2.data.deduplicated, true);
      assert.equal(r2.data.call.call_id, liveCallId);

      // GET ?mode=urgent_calls returns it in active_ringing
      const listRes = await edgeCall("GET", { mode: "urgent_calls" });
      assert.equal(listRes.status, 200);
      assert.ok(
        listRes.data.active_ringing.some((c) => c.call_id === liveCallId),
        "Immediate call missing from active_ringing",
      );
    });

    await test("5. Live respond_urgent_call (snooze -> answer -> decline -> cancel) persistence", async () => {
      const snoozeRes = await edgeCall("POST", {
        action: "respond_urgent_call",
        call_id: liveCallId,
        decision: "snooze",
        snooze_minutes: 10,
      });
      assert.equal(snoozeRes.status, 200, JSON.stringify(snoozeRes.data));
      assert.equal(snoozeRes.data.call.status, "snoozed");
      assert.equal(snoozeRes.data.call.pushed_at, null, "Snoozed call must clear pushed_at so cron re-rings");
      assert.ok(snoozeRes.data.call.snoozed_until, "Missing snoozed_until");

      const ansRes = await edgeCall("POST", {
        action: "respond_urgent_call",
        call_id: liveCallId,
        decision: "answer",
      });
      assert.equal(ansRes.status, 200);
      assert.equal(ansRes.data.call.status, "answered");
      assert.ok(ansRes.data.call.answered_at, "Missing answered_at");

      // Create another scheduled call and cancel it
      const schedRes = await edgeCall("POST", {
        action: "trigger_urgent_call",
        title: "10分钟后预约来电",
        briefing: "测试取消状态",
        delay_seconds: 600,
      });
      assert.equal(schedRes.status, 200);
      assert.equal(schedRes.data.call.status, "scheduled");
      const cancelId = schedRes.data.call.call_id;

      const cancelRes = await edgeCall("POST", {
        action: "respond_urgent_call",
        call_id: cancelId,
        decision: "cancel",
      });
      assert.equal(cancelRes.status, 200);
      assert.equal(cancelRes.data.call.status, "cancelled");

      const listRes = await edgeCall("GET", { mode: "urgent_calls" });
      assert.equal(listRes.status, 200);
      assert.ok(listRes.data.recent.some((c) => c.call_id === liveCallId && c.status === "answered"));
      assert.ok(listRes.data.recent.some((c) => c.call_id === cancelId && c.status === "cancelled"));
    });

    await test("6. Live cron_dispatch_due_reminders atomically claims due urgent call ONCE (zero double-ring)", async () => {
      const dueCallId = `call-due-${suffix}`;
      const pastIso = new Date(Date.now() - 8_000).toISOString();
      const ins = await fetch(`${BASE_URL}/rest/v1/urgent_calls`, {
        method: "POST",
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          "Content-Type": "application/json",
          "Content-Profile": "edupi",
        },
        body: JSON.stringify({
          call_id: dueCallId,
          workspace_id: qaWorkspaceId,
          created_by: qaUserId,
          urgency: "urgent",
          category: "deadline",
          caller_name: "小派 · 紧急来电",
          title: "期末成绩表截止前强提醒",
          briefing: "成绩表还有半小时截止提交。",
          status: "scheduled",
          scheduled_for: pastIso,
        }),
      });
      assert.equal(ins.status, 201, `Direct due call insert failed: ${await ins.text()}`);

      const cron1 = await edgeCall(
        "POST",
        { action: "cron_dispatch_due_reminders", workspace_id: qaWorkspaceId, dry_run: true },
        { useService: true },
      );
      assert.equal(cron1.status, 200, JSON.stringify(cron1.data));
      assert.equal(cron1.data.urgent_calls_claimed, 1, `Expected 1 claimed, got ${JSON.stringify(cron1.data)}`);
      assert.ok(cron1.data.dispatched_call_ids.includes(dueCallId));

      // Second cron run must claim 0 (atomic single delivery!)
      const cron2 = await edgeCall(
        "POST",
        { action: "cron_dispatch_due_reminders", workspace_id: qaWorkspaceId, dry_run: true },
        { useService: true },
      );
      assert.equal(cron2.status, 200);
      assert.equal(cron2.data.urgent_calls_claimed, 0, "Cron double-claimed urgent call!");
    });

    await test("7. Live public WSS edupi-voice-relay opening_briefing speaks FIRST automatically", async () => {
      const wsUrl = BASE_URL.replace(/^https:/, "wss:") + "/voice-realtime";
      const result = await new Promise((resolve, reject) => {
        const ws = new WebSocket(wsUrl);
        const timer = setTimeout(() => {
          try { ws.close(); } catch {}
          reject(new Error("Voice relay opening_briefing timed out after 25s"));
        }, 25_000);

        let readyMsg = null;
        let audioChunks = 0;
        let firstChunkValidWav = false;
        let textDeltas = "";
        let turnDone = null;

        ws.addEventListener("open", () => {
          ws.send(
            JSON.stringify({
              type: "auth",
              token: qaAccessToken,
              workspace_id: qaWorkspaceId,
              provider: "openai-mini",
              voice: "coral",
              skip_greeting: true,
              urgent_title: "三二班即将上课提醒",
              opening_briefing:
                "老师您好，还有十分钟就要上三二班的数学课了，刚才提到的随堂小测试卷和板书已经备好，请问需要现在发给您预览吗？",
            }),
          );
        });

        ws.addEventListener("message", (ev) => {
          const msg = JSON.parse(String(ev.data || "{}"));
          if (msg.type === "error") {
            clearTimeout(timer);
            try { ws.close(); } catch {}
            reject(new Error(`Voice relay error: ${msg.message}`));
            return;
          }
          if (msg.type === "ready") {
            readyMsg = msg;
          } else if (msg.type === "audio_chunk" && msg.wav_b64) {
            audioChunks += 1;
            if (audioChunks === 1) {
              const raw = Buffer.from(msg.wav_b64, "base64");
              firstChunkValidWav = raw.subarray(0, 4).toString("ascii") === "RIFF";
            }
          } else if (msg.type === "assistant_text_delta" && msg.delta) {
            textDeltas += msg.delta;
          } else if (msg.type === "turn_done") {
            turnDone = msg;
            clearTimeout(timer);
            try { ws.close(); } catch {}
            resolve({ readyMsg, audioChunks, firstChunkValidWav, textDeltas, turnDone });
          }
        });

        ws.addEventListener("error", (err) => {
          clearTimeout(timer);
          reject(new Error(`WSS connect error: ${err?.message || "unknown"}`));
        });
      });

      assert.equal(result.readyMsg?.opening_briefing_active, true, "ready.opening_briefing_active must be true");
      assert.ok(result.audioChunks >= 1, `Expected >= 1 opening WAV audio chunk, got ${result.audioChunks}`);
      assert.equal(result.firstChunkValidWav, true, "First audio chunk is not valid RIFF/WAVE");
      const spoken = (result.turnDone?.assistant_text || result.textDeltas || "").trim();
      assert.ok(spoken.length >= 10, `Opening spoken transcript too short: "${spoken}"`);
      assert.equal(result.turnDone?.end_call, false, "Opening briefing must NOT auto-hangup");
      assert.equal(
        result.turnDone?.background_running,
        false,
        "Opening briefing mentioning '试卷' must NOT falsely trip heavy-task safety-net!",
      );
      console.log(`        -> Opening briefing spoken (${result.audioChunks} WAV chunks): "${spoken.slice(0, 72)}"`);
    });
  } finally {
    if (qaWorkspaceId) {
      await fetch(`${BASE_URL}/rest/v1/workspaces?id=eq.${qaWorkspaceId}`, {
        method: "DELETE",
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          "Content-Profile": "edupi",
        },
      }).catch(() => {});
    }
    if (qaUserId) {
      await fetch(`${BASE_URL}/auth/v1/admin/users/${qaUserId}`, {
        method: "DELETE",
        headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
      }).catch(() => {});
    }
  }
}

console.log(`\nBuild 29 E2E Summary: ${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
