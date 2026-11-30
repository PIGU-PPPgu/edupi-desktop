#!/usr/bin/env node
/**
 * Build 26 (M33) Live E2E & Contract Test Suite
 *
 * Verifies:
 *  A. Mobile UX & Background Task Visibility Contracts:
 *     1. Rightmost square stop/working button, live working status bar + elapsed timer,
 *        4-icon header + overflow menu, smart auto-scroll + floating ↓ button,
 *        breathable bottom bubble actions + 1-tap 重刷, empty-state 1-tap quick skill chips,
 *        parsed attachment char count badge, Global Dynamic-Island active-run capsule,
 *        FloatingAiBot live working ring, RealtimeCallModal background dispatch pill,
 *        Home/History `进行中` pills, and `buildNumber >= 26`.
 *     2. Zhixue Dual-Path Integration (Scheme A WKWebView + Cloud pure-HTTP & Scheme B Desktop Relay):
 *        `ZhixueConnectSheet.tsx`, `ChinaConnectorsSheet.tsx`, `lib/edupi-mobile-chat-relay.ts`,
 *        `harness.ts` (16 Built-in Skills + 34 Cloud Tools), `zhixue.ts`, `index.ts`, `edupi-voice-relay.py`.
 *
 *  B. Live WorkClaw E2E (isolated QA user + workspace, cleaned in `finally`):
 *     3. `GET ?mode=harness`: verifies >=16 Built-in Skills (`builtin-zhixue-analytics`) &
 *        >=34 Cloud Tools (`zhixue_sync_now`, `zhixue_class_report`, `zhixue_student_trend`).
 *     4. `GET ?mode=active_runs` + enriched sessions `is_running`:
 *        - Synthetic `streaming` assistant run appears in `runs` AND flips `sessions[0].is_running = true`
 *        - Completing run with `edupi-file` card clears `runs`, populates `recently_completed[0].file_name`,
 *          and flips `is_running = false`.
 *     5. Scheme B Desktop Snapshot Upload + Analytics + Strict Credential Masking:
 *        - `POST action="zhixue_upload_snapshot"` ingests realistic Desktop `sync-snapshot.json`
 *          with 2 homeworks & 5 students + dummy session_token/cookie_header
 *        - `GET ?mode=zhixue` returns exact analytics (`avg_score_rate`, 4-tier counts, `top_students`,
 *          `focus_students`, `weak_points`) AND strictly masks raw token/cookie (ZERO leakage!).
 *     6. Scheme A Config Persistence, Invalid Auth Guard & Safe Disconnect:
 *        - `zhixue_save_config` saves class/subject/phase without wiping auth
 *        - `zhixue_save_session` (`verify: true`) rejects invalid token with HTTP 401 (`zhixue_auth_failed`)
 *        - `zhixue_disconnect` (`clear_snapshots: false`) revokes auth while preserving snapshots.
 *     7. Live Cloud Agent Zhixue Analytics Turn:
 *        - Sends real Cloud Chat prompt asking小派 to call `zhixue_class_report` + `zhixue_student_trend`
 *          on the QA workspace's uploaded snapshot -> verifies `completed` and exact student/class figures
 *          from the snapshot (zero hallucination).
 *
 * Run:
 *   LIVE_WORKCLAW=1 node scripts/b26-ux-and-zhixue-e2e-test.mjs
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

console.log("\n=== Build 26 (M33) Mobile UX, Live Working State & Zhixue Dual-Path Contract Checks ===");

await test("1. Mobile background task visibility, square stop button, chat polish & buildNumber >= 26", async () => {
  const chatSrc = fs.readFileSync(path.join(MOBILE, "src/app/chat.tsx"), "utf8");
  const hostSrc = fs.readFileSync(path.join(MOBILE, "src/components/GlobalWalkieTalkieHost.tsx"), "utf8");
  const botSrc = fs.readFileSync(path.join(MOBILE, "src/ui/FloatingAiBot.tsx"), "utf8");
  const callSrc = fs.readFileSync(path.join(MOBILE, "src/components/RealtimeCallModal.tsx"), "utf8");
  const homeSrc = fs.readFileSync(path.join(MOBILE, "src/app/(tabs)/index.tsx"), "utf8");
  const appJson = JSON.parse(fs.readFileSync(path.join(MOBILE, "app.json"), "utf8"));

  assert.ok(Number(appJson.expo.ios.buildNumber) >= 26, `Expected buildNumber >= 26, got ${appJson.expo.ios.buildNumber}`);

  // Chat composer square stop button + live working bar + BorderBeam active during pending turn
  assert.match(chatSrc, /stopSquareBtn/);
  assert.match(chatSrc, /stopInnerSquare/);
  assert.match(chatSrc, /workingBar/);
  assert.match(chatSrc, /BorderBeamCard.*hasPendingTurn/);
  // De-cluttered overflow menu + smart scroll + breathable bottom bubble actions + 1-tap retry + quick chips + char count
  assert.match(chatSrc, /moreMenuOpen/);
  assert.match(chatSrc, /scrollBottomBtn/);
  assert.match(chatSrc, /isNearBottomRef/);
  assert.match(chatSrc, /msgFooterBar/);
  assert.match(chatSrc, /handleRetry/);
  assert.match(chatSrc, /重刷/);
  assert.match(chatSrc, /QUICK_SKILL_CHIPS/);
  assert.match(chatSrc, /parsedChars/);
  assert.match(chatSrc, /ZhixueConnectSheet|\/zhixue/);

  // Global background capsule + LivingPiFab 5-state ambient breathing halo
  assert.match(hostSrc, /fetchActiveChatRuns/);
  assert.match(hostSrc, /小派后台工作中/);
  assert.match(hostSrc, /已完成：/);
  assert.match(hostSrc, /statusMode=\{botStatusMode\}/);
  assert.match(botSrc, /isWorking\?: boolean/);
  assert.match(botSrc, /breathingHalo/);

  // RealtimeCallModal interactive background dispatch card + reset on open
  assert.match(callSrc, /backgroundDispatch/);
  assert.match(callSrc, /后台制作中/);
  assert.match(callSrc, /setBackgroundDispatch\(null\)/);

  // Home recent sessions running indicator
  assert.match(homeSrc, /is_running/);
  assert.match(homeSrc, /进行中/);
});

await test("2. Zhixue Dual-Path (Scheme A Mobile/Cloud + Scheme B Desktop) & 16-Skill / 34-Tool Contracts", async () => {
  const sheetSrc = fs.readFileSync(path.join(MOBILE, "src/components/ZhixueConnectSheet.tsx"), "utf8");
  const connSheetSrc = fs.readFileSync(path.join(MOBILE, "src/components/ChinaConnectorsSheet.tsx"), "utf8");
  const relaySrc = fs.readFileSync(path.join(ROOT, "lib/edupi-mobile-chat-relay.ts"), "utf8");
  const harnessSrc = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/harness.ts"), "utf8");
  const zhixueSrc = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/zhixue.ts"), "utf8");
  const edgeSrc = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/index.ts"), "utf8");
  const voiceRelaySrc = fs.readFileSync(path.join(ROOT, "scripts/edupi-voice-relay.py"), "utf8");

  // Scheme A mobile WKWebView + pure-HTTP cloud engine
  assert.match(sheetSrc, /https:\/\/www\.zhixue\.com\/login\.html/);
  assert.match(sheetSrc, /ZHIXUE_AUTH/);
  assert.match(sheetSrc, /saveZhixueSession/);
  assert.match(sheetSrc, /syncZhixueCloud/);
  assert.match(sheetSrc, /disconnectZhixue/);
  assert.match(connSheetSrc, /ZhixueConnectSheet|\/zhixue/);

  // Scheme B desktop auto-push relay
  assert.match(relaySrc, /syncDesktopZhixueToCloud/);
  assert.match(relaySrc, /zhixue_upload_snapshot/);
  assert.match(relaySrc, /sync-snapshot\.json/);

  // Cloud harness + Edge actions + voice relay intent
  assert.ok(harnessSrc.includes("builtin-zhixue-analytics"), "Missing 16th skill builtin-zhixue-analytics");
  for (const toolName of ["zhixue_sync_now", "zhixue_class_report", "zhixue_student_trend"]) {
    assert.ok(harnessSrc.includes(`name: "${toolName}"`), `Missing Zhixue cloud tool: ${toolName}`);
  }
  assert.match(zhixueSrc, /verifyZhixueCredentialsHttp/);
  assert.match(zhixueSrc, /syncZhixueMonthFromCloud/);
  assert.match(zhixueSrc, /normalizeExternalZhixueSnapshot/);
  assert.match(zhixueSrc, /buildZhixueClassAnalytics/);
  assert.match(zhixueSrc, /buildZhixueStudentTrend/);
  for (const token of [
    'mode === "active_runs"',
    'mode === "zhixue"',
    'action === "zhixue_save_session"',
    'action === "zhixue_save_config"',
    'action === "zhixue_sync"',
    'action === "zhixue_upload_snapshot"',
    'action === "zhixue_disconnect"',
  ]) {
    assert.ok(edgeSrc.includes(token), `Missing Edge route: ${token}`);
  }
  assert.match(voiceRelaySrc, /智学网/);
});

if (LIVE) {
  console.log("\n=== Build 26 (M33) Live WorkClaw E2E (Active Runs + Zhixue Scheme A/B + Live Agent Turn) ===");
  const { SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY } = loadWorkClawKeys();
  assert.ok(SUPABASE_ANON_KEY && SUPABASE_SERVICE_ROLE_KEY, "Missing Supabase keys from WorkClaw");

  const qaEmail = `qa-b26-${crypto.randomBytes(4).toString("hex")}@edupi.test`;
  const qaPassword = `QaB26!${crypto.randomBytes(6).toString("hex")}`;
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

  const edgeCall = async (method, queryOrBody) => {
    const isGet = method === "GET";
    const qs = isGet && queryOrBody ? `?${new URLSearchParams(queryOrBody).toString()}` : "";
    const res = await fetch(`${BASE_URL}/functions/v1/edupi-mobile-chat${qs}`, {
      method,
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${qaToken}`,
        "x-edupi-workspace-id": qaWorkspaceId,
        ...(isGet ? {} : { "Content-Type": "application/json" }),
      },
      ...(isGet ? {} : { body: JSON.stringify(queryOrBody) }),
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { raw: text };
    }
    return { status: res.status, text, json };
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
        request_id: `qa-b26-${Date.now()}`,
        mode: "cloud",
      }),
    });
    const wsJson = await wsRes.json();
    assert.ok(wsRes.ok && wsJson.ok, `Workspace create failed: ${JSON.stringify(wsJson)}`);
    qaWorkspaceId = wsJson.workspace_id;

    // ------------------------------------------------------------------
    // Live Test 3: Harness lists >= 16 Built-in Skills & >= 34 Cloud Tools
    // ------------------------------------------------------------------
    await test("3. GET ?mode=harness exposes >=16 Built-in Skills (incl. Zhixue) & >=34 Cloud Tools", async () => {
      const res = await edgeCall("GET", { mode: "harness" });
      assert.equal(res.status, 200, JSON.stringify(res.json));
      const skills = res.json.harness.skills;
      const tools = res.json.harness.builtin_tools;
      assert.ok(skills.length >= 16, `Expected >=16 skills, got ${skills.length}`);
      assert.ok(tools.length >= 34, `Expected >=34 cloud tools, got ${tools.length}`);
      assert.ok(
        skills.some((s) => s.skill_id === "builtin-zhixue-analytics"),
        "builtin-zhixue-analytics missing from live harness",
      );
      for (const name of ["zhixue_sync_now", "zhixue_class_report", "zhixue_student_trend"]) {
        assert.ok(tools.some((t) => t.name === name), `${name} missing from live builtin_tools`);
      }
      console.log(`        [Harness] skills=${skills.length} cloud_tools=${tools.length}`);
    });

    // ------------------------------------------------------------------
    // Live Test 4: Active Background Runs + Enriched Session `is_running` + Completion Banner
    // ------------------------------------------------------------------
    await test("4. GET ?mode=active_runs & sessions.is_running track live streaming -> completed file transition", async () => {
      const sid = `qa-run-${crypto.randomBytes(4).toString("hex")}`;
      const mid = `qa-msg-${crypto.randomBytes(4).toString("hex")}`;
      const nowIso = new Date().toISOString();

      const sessInsert = await adminRest("/chat_sessions", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: {
          workspace_id: qaWorkspaceId,
          session_id: sid,
          title: "初二数学分层巩固卷制作",
          status: "running",
          created_by: qaUserId,
          created_at: nowIso,
          updated_at: nowIso,
        },
      });
      assert.equal(sessInsert.status, 201, JSON.stringify(sessInsert));

      const msgInsert = await adminRest("/chat_messages", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: {
          workspace_id: qaWorkspaceId,
          session_id: sid,
          message_id: mid,
          role: "assistant",
          content: "",
          status: "streaming",
          tool_name: "edupi_generate_word",
          tool_status: "正在排版 Word 试卷…",
          runner_kind: "cloud",
          created_at: nowIso,
          updated_at: nowIso,
        },
      });
      assert.equal(msgInsert.status, 201, JSON.stringify(msgInsert));

      // Verify active_runs returns this run
      const activeRes = await edgeCall("GET", { mode: "active_runs" });
      assert.equal(activeRes.status, 200);
      assert.equal(activeRes.json.runs.length, 1, JSON.stringify(activeRes.json));
      assert.equal(activeRes.json.runs[0].session_id, sid);
      assert.equal(activeRes.json.runs[0].session_title, "初二数学分层巩固卷制作");
      assert.equal(activeRes.json.runs[0].tool_name, "edupi_generate_word");

      // Verify default GET sessions marks session as `is_running: true`
      const sessListRunning = await edgeCall("GET", {});
      assert.equal(sessListRunning.status, 200);
      const foundRunning = (sessListRunning.json.sessions || []).find((s) => s.session_id === sid);
      assert.ok(foundRunning, "Created QA session not found in GET sessions");
      assert.equal(foundRunning.is_running, true);
      assert.equal(foundRunning.active_tool_name, "edupi_generate_word");

      // Complete message with an embedded edupi-file card
      const completedContent = [
        "已完成试卷制作。",
        "```edupi-file",
        JSON.stringify({ file_name: "初二数学分层巩固卷.docx", file_kind: "docx", title: "初二数学分层巩固卷" }),
        "```",
      ].join("\n");
      const msgPatch = await adminRest(`/chat_messages?workspace_id=eq.${qaWorkspaceId}&message_id=eq.${mid}`, {
        method: "PATCH",
        body: {
          status: "completed",
          content: completedContent,
          tool_name: null,
          tool_status: null,
          updated_at: new Date().toISOString(),
        },
      });
      assert.ok(msgPatch.status >= 200 && msgPatch.status < 300);

      // Verify active_runs now reports empty runs + recently_completed with file_name
      const doneRes = await edgeCall("GET", { mode: "active_runs" });
      assert.equal(doneRes.status, 200);
      assert.equal(doneRes.json.runs.length, 0, JSON.stringify(doneRes.json));
      const doneItem = (doneRes.json.recently_completed || []).find((c) => c.message_id === mid);
      assert.ok(doneItem, `Expected completed item in recently_completed: ${JSON.stringify(doneRes.json)}`);
      assert.equal(doneItem.file_name, "初二数学分层巩固卷.docx");

      const sessListDone = await edgeCall("GET", {});
      const foundDone = (sessListDone.json.sessions || []).find((s) => s.session_id === sid);
      assert.equal(foundDone.is_running, false);
      console.log(`        [ActiveRuns] streaming->completed verified; banner file="${doneItem.file_name}"`);
    });

    // ------------------------------------------------------------------
    // Live Test 5: Scheme B Desktop Snapshot Upload + Analytics + Zero Credential Leakage
    // ------------------------------------------------------------------
    await test("5. Scheme B zhixue_upload_snapshot persists analytics & strictly masks raw token/cookies", async () => {
      const dummyToken = "DUMMY_SECRET_ZHIXUE_TOKEN_DO_NOT_LEAK_9876543210";
      const dummyCookie = "JSESSIONID=DUMMY_SECRET_COOKIE_DO_NOT_LEAK_123456; tlsysSessionId=SECRET_ABC";
      const desktopSnapshot = {
        syncedAt: new Date().toISOString(),
        month: "2026-11",
        className: "初二(3)班",
        classId: "cls-qa-803",
        schoolId: "sch-qa-001",
        subjectCode: "02",
        subjectName: "数学",
        phaseCode: "04",
        gradeCode: "08",
        reports: [
          {
            hwId: "hw-001",
            title: "一元一次方程应用题专项测验",
            deployedAt: "2026-11-20",
            submitNum: 5,
            totalNum: 5,
            avgScore: 73.6,
            studentList: [
              { studentId: "stu-1", studentName: "林思远", score: 94, totalScore: 100, scoreRate: 94, classRank: 1, submitStatus: "已提交" },
              { studentId: "stu-2", studentName: "周雨彤", score: 86, totalScore: 100, scoreRate: 86, classRank: 2, submitStatus: "已提交" },
              { studentId: "stu-3", studentName: "陈浩然", score: 74, totalScore: 100, scoreRate: 74, classRank: 3, submitStatus: "已提交" },
              { studentId: "stu-4", studentName: "吴嘉怡", score: 66, totalScore: 100, scoreRate: 66, classRank: 4, submitStatus: "已提交" },
              { studentId: "stu-5", studentName: "张子轩", score: 48, totalScore: 100, scoreRate: 48, classRank: 5, submitStatus: "已提交" },
            ],
          },
          {
            hwId: "hw-002",
            title: "整式加减与去括号周练",
            deployedAt: "2026-11-25",
            submitNum: 5,
            totalNum: 5,
            avgScore: 76.0,
            studentList: [
              { studentId: "stu-1", studentName: "林思远", score: 96, totalScore: 100, scoreRate: 96, classRank: 1, submitStatus: "已提交" },
              { studentId: "stu-2", studentName: "周雨彤", score: 88, totalScore: 100, scoreRate: 88, classRank: 2, submitStatus: "已提交" },
              { studentId: "stu-3", studentName: "陈浩然", score: 78, totalScore: 100, scoreRate: 78, classRank: 3, submitStatus: "已提交" },
              { studentId: "stu-4", studentName: "吴嘉怡", score: 66, totalScore: 100, scoreRate: 66, classRank: 4, submitStatus: "已提交" },
              { studentId: "stu-5", studentName: "张子轩", score: 52, totalScore: 100, scoreRate: 52, classRank: 5, submitStatus: "已提交" },
            ],
          },
        ],
      };

      const upRes = await edgeCall("POST", {
        action: "zhixue_upload_snapshot",
        source: "desktop",
        snapshot: desktopSnapshot,
        session_token: dummyToken,
        cookie_header: dummyCookie,
      });
      assert.equal(upRes.status, 200, JSON.stringify(upRes.json));
      assert.equal(upRes.json.ok, true);
      assert.equal(upRes.json.reports_count, 2);
      assert.equal(upRes.json.students_count, 5);

      const getRes = await edgeCall("GET", { mode: "zhixue" });
      assert.equal(getRes.status, 200, JSON.stringify(getRes.json));
      // Strict security guard: raw secrets MUST NEVER leak back to mobile client
      assert.ok(!getRes.text.includes("DUMMY_SECRET_ZHIXUE_TOKEN"), "Raw Zhixue token leaked in GET ?mode=zhixue!");
      assert.ok(!getRes.text.includes("DUMMY_SECRET_COOKIE"), "Raw Zhixue cookie leaked in GET ?mode=zhixue!");

      const z = getRes.json.zhixue;
      assert.equal(z.has_cloud_auth, true);
      assert.equal(z.has_token, true);
      assert.equal(z.has_cookies, true);
      assert.equal(z.snapshots.length, 1);

      const snap = z.snapshots[0];
      assert.equal(snap.class_name, "初二(3)班");
      assert.equal(snap.reports_count, 2);
      assert.equal(snap.students_count, 5);
      // Mean of (94,86,74,66,48,96,88,78,66,52) = 74.8
      assert.equal(snap.avg_score_rate, 74.8, `Expected avg_score_rate 74.8, got ${snap.avg_score_rate}`);
      assert.equal(snap.tiers.excellent_85_plus, 2);
      assert.equal(snap.tiers.good_70_84, 1);
      assert.equal(snap.tiers.pass_60_69, 1);
      assert.equal(snap.tiers.attention_under_60, 1);
      assert.equal(snap.top_students[0].name, "林思远");
      assert.equal(snap.focus_students[0].name, "张子轩");
      assert.ok(snap.weak_points.length >= 1);
      console.log(
        `        [Zhixue Scheme B] avg=${snap.avg_score_rate}% tiers=${JSON.stringify(snap.tiers)} focus=${snap.focus_students[0].name} (0 secret leaks)`,
      );
    });

    // ------------------------------------------------------------------
    // Live Test 6: Scheme A Config Save, Invalid Session Rejection & Safe Disconnect
    // ------------------------------------------------------------------
    await test("6. Scheme A config persists, invalid token is rejected (401), disconnect preserves snapshots", async () => {
      const cfgRes = await edgeCall("POST", {
        action: "zhixue_save_config",
        class_name: "初二(3)班",
        subject_code: "02",
        phase_code: "04",
      });
      assert.equal(cfgRes.status, 200, JSON.stringify(cfgRes.json));
      assert.equal(cfgRes.json.config.class_name, "初二(3)班");

      // Invalid token with verify=true MUST return HTTP 401
      const badAuthRes = await edgeCall("POST", {
        action: "zhixue_save_session",
        token: "invalid-token-should-fail-verification-12345",
        verify: true,
      });
      assert.equal(badAuthRes.status, 401, `Expected HTTP 401 for bogus token, got ${badAuthRes.status}: ${badAuthRes.text}`);

      // Disconnect with clear_snapshots=false revokes auth while keeping snapshots readable by AI
      const discRes = await edgeCall("POST", {
        action: "zhixue_disconnect",
        clear_snapshots: false,
      });
      assert.equal(discRes.status, 200, JSON.stringify(discRes.json));

      const afterDisc = await edgeCall("GET", { mode: "zhixue" });
      assert.equal(afterDisc.status, 200);
      assert.equal(afterDisc.json.zhixue.has_cloud_auth, false);
      assert.equal(afterDisc.json.zhixue.connected, false);
      assert.equal(afterDisc.json.zhixue.snapshots.length, 1, "Snapshots should remain preserved when clear_snapshots=false");
      console.log("        [Zhixue Scheme A Guard] config=200 invalid_token=401 disconnect=200 snapshots_preserved=1");
    });

    // ------------------------------------------------------------------
    // Live Test 7: Live Cloud Agent Turn Calling Zhixue Native Tools
    // ------------------------------------------------------------------
    await test("7. Live Cloud Agent calls zhixue_class_report & zhixue_student_trend with zero hallucination", async () => {
      const sendRes = await edgeCall("POST", {
        action: "send_message",
        content:
          "请立刻调用 zhixue_class_report 查看我已同步的智学网班级报告，并调用 zhixue_student_trend 查看学生「张子轩」的历次得分趋势。用极简要点回答：班级名称、班级平均得分率、第一名姓名，以及张子轩两次测验的得分分别是多少。",
        execution_target: "cloud",
        thinking_level: "off",
      });
      assert.equal(sendRes.status, 200, JSON.stringify(sendRes.json));
      const sid = sendRes.json.session?.session_id;
      const mid = sendRes.json.assistant_message?.message_id;
      assert.ok(sid && mid);

      let finalMsg = null;
      const deadline = Date.now() + 75_000;
      while (Date.now() < deadline) {
        const pollRes = await edgeCall("GET", { session_id: sid });
        const found = (pollRes.json?.messages || []).find((m) => m.message_id === mid);
        if (found && (found.status === "completed" || found.status === "error")) {
          finalMsg = found;
          break;
        }
        await new Promise((r) => setTimeout(r, 1200));
      }
      assert.ok(finalMsg && finalMsg.status === "completed", `Agent turn failed: ${JSON.stringify(finalMsg)}`);
      const content = String(finalMsg.content || "");
      assert.ok(content.includes("初二(3)班") || content.includes("初二（3）班"), `Missing class name in reply: ${content.slice(0, 300)}`);
      assert.ok(content.includes("林思远"), `Missing top student 林思远 in reply: ${content.slice(0, 300)}`);
      assert.ok(content.includes("张子轩"), `Missing focus student 张子轩 in reply: ${content.slice(0, 300)}`);
      assert.ok(content.includes("48") && content.includes("52"), `Missing Zhang Zixuan's exact scores (48, 52) in reply: ${content.slice(0, 350)}`);
      console.log(`        [Live Agent Zhixue] verified 初二(3)班, 林思远, 张子轩 (48->52) in ${content.length} chars`);
    });
  } finally {
    if (qaWorkspaceId) {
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

console.log(`\nBuild 26 E2E Summary: ${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
