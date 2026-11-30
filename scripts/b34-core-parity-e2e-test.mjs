#!/usr/bin/env node
/**
 * Build 34 (M41) Full Core Parity (P0+P1+P2) + Pre-Beta Security (AES-256-GCM / BYOK / Voice Quota / Owner Exemption) + Plain-Language Changelog Verification Suite
 *
 * Run static contract checks:
 *   node scripts/b34-core-parity-e2e-test.mjs
 *
 * Run full live WorkClaw E2E (strictly isolated QA user/workspace cleaned up in `finally`; NEVER mutates Owner workspace):
 *   LIVE_WORKCLAW=1 node scripts/b34-core-parity-e2e-test.mjs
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
const OWNER_WORKSPACE_ID = "03993cf6-eb11-4039-a161-09060a5a2d85";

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
      "sudo docker exec supabase_edge_runtime_edupi-desktop env | grep -E '^(SUPABASE_ANON_KEY|SUPABASE_SERVICE_ROLE_KEY)='",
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

function runRemotePsql(sql) {
  return execFileSync(
    "ssh",
    [
      "ubuntu@43.134.4.108",
      "sudo docker exec -i supabase_db_edupi-desktop psql -U postgres -d postgres -t -A",
    ],
    { input: sql, encoding: "utf8", timeout: 15_000 },
  ).trim();
}

async function apiJson(url, { method = "GET", headers = {}, body } = {}) {
  const resp = await fetch(url, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await resp.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  return { status: resp.status, data, rawText: text };
}

console.log("\n=== Build 34 (M41) Static Contracts & Core Parity Checks ===");

await test("1. app.json buildNumber >= 34 & pinned Core fc89b3bc contracts synced", async () => {
  const appJson = JSON.parse(fs.readFileSync(path.join(MOBILE, "app.json"), "utf8"));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 34, `Expected buildNumber >= 34, got ${appJson.expo.ios.buildNumber}`);

  const writerContract = JSON.parse(
    fs.readFileSync(path.join(ROOT, "contracts/edupi-cloud-writer-v1.json"), "utf8"),
  );
  assert.equal(writerContract.core_commit, "fc89b3bc899a55b0fdad61b8f37e238d950f37c6");
  assert.ok(fs.existsSync(path.join(ROOT, "contracts/edupi-cloud-sync-v1.json")));
});

await test("2. Core catalog bundles all 47 real Core skills & 4 official capability packages", async () => {
  const catalogSrc = fs.readFileSync(
    path.join(ROOT, "supabase/functions/edupi-mobile-chat/core-catalog.ts"),
    "utf8",
  );
  assert.match(catalogSrc, /PINNED_CORE_COMMIT = "fc89b3bc899a55b0fdad61b8f37e238d950f37c6"/);
  const skillCount = (catalogSrc.match(/"slug":/g) || []).length;
  const capCount = (catalogSrc.match(/"capability_id":/g) || []).length;
  assert.equal(skillCount, 47, `Expected 47 Core skills, found ${skillCount}`);
  assert.equal(capCount, 4, `Expected 4 Core capability packages, found ${capCount}`);
});

await test("3. Edge classroom compute, AES-256-GCM crypto-quota, and Desktop Core Daemon RPC relay wiring", async () => {
  const clsIdx = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-classroom/index.ts"), "utf8");
  const clsComp = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-classroom/compute.ts"), "utf8");
  assert.match(clsComp, /runPinnedCoreClassroomComputation/);
  assert.match(clsComp, /fc89b3bc899a55b0fdad61b8f37e238d950f37c6/);
  assert.match(clsIdx, /action === "compute"/);
  assert.match(clsIdx, /host_compute_required/);

  const cryptoSrc = fs.readFileSync(
    path.join(ROOT, "supabase/functions/edupi-mobile-chat/crypto-quota.ts"),
    "utf8",
  );
  assert.match(cryptoSrc, /AES-GCM/);
  assert.match(cryptoSrc, /enc:v1:/);
  assert.match(cryptoSrc, /03993cf6-eb11-4039-a161-09060a5a2d85/);
  assert.match(cryptoSrc, /pigou@edupi\.local/);

  const relaySrc = fs.readFileSync(path.join(ROOT, "lib/edupi-mobile-chat-relay.ts"), "utf8");
  assert.match(relaySrc, /core_rpc_claim/);
  assert.match(relaySrc, /core_rpc_complete/);
  assert.match(relaySrc, /core_sync_sessions/);
  assert.match(relaySrc, /getActiveEduPiRuntime/);
});

await test("4. Mobile UI wiring: WhatsNewAutoHost, BetaAdminSheet, CoreCapabilitiesSheet, ScheduleCoreDrawer, StudentCoreToolsSheet, BYOK UX", async () => {
  const layout = fs.readFileSync(path.join(MOBILE, "src/app/_layout.tsx"), "utf8");
  assert.match(layout, /WhatsNewAutoHost/);

  const wb = fs.readFileSync(path.join(MOBILE, "src/app/(tabs)/workbench.tsx"), "utf8");
  assert.match(wb, /CoreCapabilitiesSheet/);
  assert.match(wb, /BetaAdminSheet/);
  assert.match(wb, /ReleaseChangelogSheet/);
  assert.match(wb, /is_owner/);

  const aiSheet = fs.readFileSync(path.join(MOBILE, "src/components/AiModelConfigSheet.tsx"), "utf8");
  assert.match(aiSheet, /AES-256/);
  assert.match(aiSheet, /voiceQwenKey/);
  assert.match(aiSheet, /voiceOpenAiKey/);
  assert.match(aiSheet, /imageKey/);

  const chatSrc = fs.readFileSync(path.join(MOBILE, "src/app/chat.tsx"), "utf8");
  assert.match(chatSrc, /byok_required/);

  const rtSrc = fs.readFileSync(path.join(MOBILE, "src/components/RealtimeCallModal.tsx"), "utf8");
  assert.match(rtSrc, /voice_quota_exceeded/);

  const sched = fs.readFileSync(path.join(MOBILE, "src/app/schedule.tsx"), "utf8");
  assert.match(sched, /ScheduleCoreDrawer/);

  const stu = fs.readFileSync(path.join(MOBILE, "src/app/student/[id].tsx"), "utf8");
  assert.match(stu, /StudentCoreToolsSheet/);
  assert.match(stu, /CoreCapabilitiesSheet/);

  const cls = fs.readFileSync(path.join(MOBILE, "src/app/(tabs)/classes.tsx"), "utf8");
  assert.match(cls, /StudentCoreToolsSheet/);

  const relNotes = fs.readFileSync(path.join(MOBILE, "src/utils/releaseNotes.ts"), "utf8");
  assert.match(relNotes, /CURRENT_APP_BUILD = 40/);

  // Build 35 (M42): Non-blocking onboarding + Living BotAvatarCanvas on incoming calls + π particle cloud on Login
  const onboardSrc = fs.readFileSync(path.join(MOBILE, "src/components/OnboardingGuide.tsx"), "utf8");
  assert.match(onboardSrc, /OnboardingWelcomeModal/);
  assert.match(onboardSrc, /GettingStartedCard/);
  assert.match(onboardSrc, /先自己逛逛/);
  const homeSrc = fs.readFileSync(path.join(MOBILE, "src/app/(tabs)/index.tsx"), "utf8");
  assert.match(homeSrc, /GettingStartedCard/);
  assert.match(homeSrc, /OnboardingWelcomeModal/);
  assert.match(wb, /新手入门教程/);

  const callHost = fs.readFileSync(path.join(MOBILE, "src/components/UrgentIncomingCallHost.tsx"), "utf8");
  assert.match(callHost, /BotAvatarCanvas/);
  assert.ok(!callHost.includes("<BrandMark"), "UrgentIncomingCallHost must use live BotAvatarCanvas instead of static BrandMark");

  const orbSrc = fs.readFileSync(path.join(MOBILE, "src/ui/DissolveOrb.tsx"), "utf8");
  assert.match(orbSrc, /PI_STROKES/);
  assert.match(orbSrc, /variant\?: DissolveOrbVariant/);
  const loginSrc = fs.readFileSync(path.join(MOBILE, "src/app/login.tsx"), "utf8");
  assert.match(loginSrc, /variant="pi"/);

  // Build 36 (M43): Memoized chat + 47-skill quick picker + Spotlight search + 2D weekly timetable + 3s student overview
  assert.match(chatSrc, /ChatMessageBubble/);
  assert.match(chatSrc, /ChatSkillPickerSheet/);
  assert.match(chatSrc, /handleSaveMessageAsMemory/);
  const bubbleSrc = fs.readFileSync(path.join(MOBILE, "src/components/ChatMessageBubble.tsx"), "utf8");
  assert.match(bubbleSrc, /React\.memo/);
  assert.match(bubbleSrc, /存记忆/);
  assert.match(homeSrc, /GlobalSearchSheet/);
  assert.match(sched, /WeeklyTimetableGrid/);
  assert.match(stu, /zhixueSignal/);
  assert.match(stu, /eventFilter/);
  assert.match(stu, /防错发家长/);

  // Build 37 (M44 + M45): Living Pi FAB + 5-state breathing light + Offline Outbox + QuickSnap + 0-Token Swift Acoustic Classroom Copilot
  const fabSrc = fs.readFileSync(path.join(MOBILE, "src/components/LivingPiFab.tsx"), "utf8");
  const walkieSrc = fs.readFileSync(path.join(MOBILE, "src/components/GlobalWalkieTalkieHost.tsx"), "utf8");
  const snapSrc = fs.readFileSync(path.join(MOBILE, "src/components/QuickSnapSheet.tsx"), "utf8");
  const outboxSrc = fs.readFileSync(path.join(MOBILE, "src/utils/offlineOutbox.ts"), "utf8");
  const clsLiveSrc = fs.readFileSync(path.join(MOBILE, "src/app/classroom-live.tsx"), "utf8");
  const swiftSrc = fs.readFileSync(path.join(MOBILE, "modules/edupi-duplex-audio/ios/EduPiDuplexAudioModule.swift"), "utf8");
  const edgeChatSrc = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/index.ts"), "utf8");
  const appJsonText = fs.readFileSync(path.join(MOBILE, "app.json"), "utf8");

  assert.match(fabSrc, /BotAvatarCanvas/);
  assert.match(walkieSrc, /LivingPiFab/);
  assert.match(walkieSrc, /botStatusMode/);
  assert.match(outboxSrc, /classroom_review_upload/);
  assert.match(snapSrc, /一拍即办/);
  assert.match(homeSrc, /QuickSnapSheet/);
  assert.match(homeSrc, /classroom-live/);
  assert.match(clsLiveSrc, /startClassroomLiveMonitor/);
  assert.match(clsLiveSrc, /requestClassroomLiveNudge/);
  assert.match(clsLiveSrc, /generateClassroomPostReview/);
  assert.match(swiftSrc, /startClassroomMonitor/);
  assert.match(swiftSrc, /SFSpeechRecognizer/);
  assert.match(swiftSrc, /vDSP_fft_zrip/);
  assert.match(edgeChatSrc, /action === "classroom_live_nudge"/);
  assert.match(edgeChatSrc, /action === "classroom_post_review"/);
  assert.match(appJsonText, /NSSpeechRecognitionUsageDescription/);

  // Build 38 (M46): Categorized Proactive Delivery Policy + Style Spec Memory + Plain-Speech Concise Prompts
  const polSheetSrc = fs.readFileSync(path.join(MOBILE, "src/components/ProactiveDeliveryPolicySheet.tsx"), "utf8");
  const delivPolicySrc = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/deliverable-policy.ts"), "utf8");
  const harnessSrc = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/harness.ts"), "utf8");
  const l4Src = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/l4-engine.ts"), "utf8");
  assert.match(polSheetSrc, /主动交付权限与版式记忆/);
  assert.match(polSheetSrc, /和小派聊一下/);
  assert.match(polSheetSrc, /ultra_brief/);
  assert.match(homeSrc, /ProactiveDeliveryPolicySheet/);
  assert.match(wb, /ProactiveDeliveryPolicySheet/);
  assert.match(delivPolicySrc, /deliverable_preference/);
  assert.match(harnessSrc, /edupi_save_deliverable_spec/);
  assert.match(harnessSrc, /edupi_get_deliverable_policy/);
  assert.match(l4Src, /requireStyleBeforeAutoDeliver/);
  assert.match(l4Src, /callDocStudio/);
  assert.match(edgeChatSrc, /说话铁律/);
  assert.match(edgeChatSrc, /action === "save_deliverable_spec"/);
  assert.match(edgeChatSrc, /mode === "deliverable_specs"/);

  // Build 39 (M47): Modal-above Toast + Core Review Parity + AI Breathing Halo Mark All Read + TestFlight Invite Codes
  const sheetSrc = fs.readFileSync(path.join(MOBILE, "src/ui/Sheet.tsx"), "utf8");
  const toastSrc = fs.readFileSync(path.join(MOBILE, "src/ui/Toast.tsx"), "utf8");
  const spaceFactsSrc = fs.readFileSync(path.join(MOBILE, "src/components/SpaceFactsSheet.tsx"), "utf8");
  const remInboxSrc = fs.readFileSync(path.join(MOBILE, "src/components/ReminderInboxSheet.tsx"), "utf8");
  const betaSheetSrc = fs.readFileSync(path.join(MOBILE, "src/components/BetaAdminSheet.tsx"), "utf8");
  assert.match(sheetSrc, /SheetToastOverlay/);
  assert.match(toastSrc, /export function SheetToastOverlay/);
  assert.match(spaceFactsSrc, /decideCoreReviewApi/);
  assert.match(walkieSrc, /全部已读（熄灭呼吸灯）/);
  assert.match(walkieSrc, /知道了/);
  assert.match(remInboxSrc, /全部已读/);
  assert.match(betaSheetSrc, /createBetaInviteCodeApi/);
  assert.match(betaSheetSrc, /本码已邀请/);
  assert.ok(!betaSheetSrc.includes("createBetaUserApi"), "BetaAdminSheet must not force manual email user creation");
  assert.match(loginSrc, /邀请码激活/);
  assert.match(loginSrc, /redeemInviteCodeApi/);
  assert.match(edgeChatSrc, /action === "core_review_decide"/);
  assert.match(edgeChatSrc, /action === "ack_all_reminders"/);
  assert.match(edgeChatSrc, /preAction === "redeem_invite_code"/);
  assert.match(edgeChatSrc, /mode === "beta_invite_codes"/);
  assert.match(edgeChatSrc, /action === "beta_create_invite_code"/);

  // Build 40 (M48): 3-Beat Dynamic Particle Launch + Anti-AI-Slop Visual Craft + Unified RN Core Spring Motion
  const particleLaunchSrc = fs.readFileSync(path.join(MOBILE, "src/ui/AnimatedParticleLaunch.tsx"), "utf8");
  const tokensSrc = fs.readFileSync(path.join(MOBILE, "src/theme/tokens.ts"), "utf8");
  const pulseSecSrc = fs.readFileSync(path.join(MOBILE, "src/components/ProactivePulseSection.tsx"), "utf8");
  assert.match(particleLaunchSrc, /export function AnimatedParticleLaunch/);
  assert.match(layout, /AnimatedParticleLaunch/);
  assert.match(tokensSrc, /#141413/);
  assert.match(tokensSrc, /export const SPRING_CONFIGS/);
  assert.ok(!clsLiveSrc.includes("0 Token 声学"), "classroom-live must not leak 0 Token jargon to teachers");
  assert.ok(!pulseSecSrc.includes("QLMBSX2664"), "ProactivePulseSection must not leak APNs key ID to teachers");
  assert.ok(!wb.includes("Agent Harness"), "Workbench must not leak Agent Harness jargon");
  assert.ok(!loginSrc.includes("<BorderBeamCard"), "Login form must stay calm without animated BorderBeamCard");
});

if (LIVE) {
  console.log("\n=== Build 34 (M41) Live WorkClaw End-to-End Verification ===");
  const { SUPABASE_ANON_KEY: anonKey, SUPABASE_SERVICE_ROLE_KEY: svcKey } = loadWorkClawKeys();
  assert.ok(anonKey && svcKey, "Failed to load WorkClaw Supabase keys");

  const rand = crypto.randomBytes(4).toString("hex");
  const testEmail = `qa-b34-${rand}@edupi.local`;
  const testPassword = `EduPiB34!${rand}`;
  let testUserId = null;
  let testWorkspaceId = null;
  let testAccessToken = null;
  let ownerToken = null;
  let inviteCodeCreated = null;
  let inviteUserId = null;
  let inviteWorkspaceId = null;

  try {
    await test("5. [Live] Owner workspace exemption verified & ZERO plaintext legacy API keys in Postgres", async () => {
      const ownerRow = runRemotePsql(
        `SELECT billing_tier || '|' || require_byok || '|' || voice_trial_limit FROM edupi.workspace_beta_quotas WHERE workspace_id = '${OWNER_WORKSPACE_ID}';`,
      );
      assert.ok(
        ownerRow === "owner|f|999999" || ownerRow === "owner|false|999999",
        `Unexpected owner quota row: ${ownerRow}`,
      );

      const plaintextCount = Number(
        runRemotePsql(
          `SELECT count(*) FROM edupi.workspace_ai_settings WHERE (api_key IS NOT NULL AND api_key <> '' AND api_key NOT LIKE 'enc:v1:%') OR (voice_openai_api_key IS NOT NULL AND voice_openai_api_key <> '' AND voice_openai_api_key NOT LIKE 'enc:v1:%') OR (voice_qwen_api_key IS NOT NULL AND voice_qwen_api_key <> '' AND voice_qwen_api_key NOT LIKE 'enc:v1:%') OR (image_api_key IS NOT NULL AND image_api_key <> '' AND image_api_key NOT LIKE 'enc:v1:%');`,
        ),
      );
      assert.equal(plaintextCount, 0, `Found ${plaintextCount} unencrypted plaintext API key rows in DB!`);
    });

    await test("6. [Live] Owner creates isolated beta seat via beta_admin_create_user (strictly beta_byok, 3 voice trials)", async () => {
      // Mint genuine Owner JWT via Admin magiclink without touching Owner password/data
      const link = await apiJson(`${BASE_URL}/auth/v1/admin/generate_link`, {
        method: "POST",
        headers: { apikey: svcKey, Authorization: `Bearer ${svcKey}` },
        body: { type: "magiclink", email: "pigou@edupi.local" },
      });
      assert.equal(link.status, 200, `generate_link failed: ${link.rawText}`);
      const verify = await apiJson(`${BASE_URL}/auth/v1/verify`, {
        method: "POST",
        headers: { apikey: anonKey },
        body: { token_hash: link.data.hashed_token, type: "magiclink" },
      });
      assert.equal(verify.status, 200, `verify owner magiclink failed: ${verify.rawText}`);
      ownerToken = verify.data.access_token;

      // Exercise the REAL Owner Beta Admin create-user flow!
      const betaCreate = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${ownerToken}`,
          "x-edupi-workspace-id": OWNER_WORKSPACE_ID,
        },
        body: {
          action: "beta_admin_create_user",
          email: testEmail,
          password: testPassword,
          invite_label: "QA B34 临时内测",
          voice_trial_limit: 3,
          require_byok: true,
        },
      });
      assert.equal(betaCreate.status, 200, `beta_admin_create_user failed: ${betaCreate.rawText}`);
      assert.equal(betaCreate.data.ok, true, `beta_admin_create_user error: ${betaCreate.rawText}`);
      testUserId = betaCreate.data.user_id;
      testWorkspaceId = betaCreate.data.workspace_id;
      assert.ok(testUserId && testWorkspaceId);

      const login = await apiJson(`${BASE_URL}/auth/v1/token?grant_type=password`, {
        method: "POST",
        headers: { apikey: anonKey },
        body: { email: testEmail, password: testPassword },
      });
      assert.equal(login.status, 200, `QA login failed: ${login.rawText}`);
      testAccessToken = login.data.access_token;
      assert.ok(testAccessToken);
    });

    const userHeaders = () => ({
      apikey: anonKey,
      Authorization: `Bearer ${testAccessToken}`,
      "x-edupi-workspace-id": testWorkspaceId,
    });

    await test("7. [Live] Non-owner blocked from beta_admin (403 owner_only) & app_release returns Build 34 notes", async () => {
      const adminTry = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat?mode=beta_admin`, {
        headers: userHeaders(),
      });
      assert.equal(adminTry.status, 403, `Expected 403 owner_only, got ${adminTry.status}: ${adminTry.rawText}`);

      const rel = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat?mode=app_release`, {
        headers: userHeaders(),
      });
      assert.equal(rel.status, 200, `app_release failed: ${rel.rawText}`);
      assert.ok(Number(rel.data.latest?.build_number) >= 35, `Expected latest build >= 35, got ${rel.data.latest?.build_number}`);
      assert.ok(Array.isArray(rel.data.latest?.highlights) && rel.data.latest.highlights.length >= 3);
    });

    await test("8. [Live] Mandatory BYOK bill-guard blocks beta LLM send_message with 402 byok_required when no custom key", async () => {
      const res = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: { action: "send_message", content: "测试能否蹭服务器默认大模型" },
      });
      assert.equal(res.status, 402, `Expected 402 byok_required, got ${res.status}: ${res.rawText}`);
      assert.equal(res.data.code, "byok_required");
    });

    await test("9. [Live] AES-256-GCM envelope encryption stores enc:v1: in Postgres & NEVER returns plaintext to client", async () => {
      const secretLlm = `sk-qa-llm-${rand}-secretvalue`;
      const secretVoiceOa = `sk-qa-voa-${rand}-secretvalue`;
      const secretVoiceQw = `sk-qa-vqw-${rand}-secretvalue`;
      const secretImg = `sk-qa-img-${rand}-secretvalue`;

      const save = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: {
          action: "save_ai_config",
          provider: "deepseek",
          base_url: "https://api.deepseek.com",
          model_id: "deepseek-chat",
          api_key: secretLlm,
          voice_openai_api_key: secretVoiceOa,
          voice_qwen_api_key: secretVoiceQw,
          image_api_key: secretImg,
        },
      });
      assert.equal(save.status, 200, `save_ai_config failed: ${save.rawText}`);

      // Inspect REAL Postgres row directly!
      const rawDbRow = runRemotePsql(
        `SELECT api_key || '||' || voice_openai_api_key || '||' || voice_qwen_api_key || '||' || image_api_key || '||' || saved_profiles::text FROM edupi.workspace_ai_settings WHERE workspace_id = '${testWorkspaceId}';`,
      );
      const [dbLlm, dbVoa, dbVqw, dbImg, dbProfiles] = rawDbRow.split("||");
      assert.ok(dbLlm.startsWith("enc:v1:"), `api_key not AES encrypted: ${dbLlm.slice(0, 12)}`);
      assert.ok(dbVoa.startsWith("enc:v1:"), `voice_openai_api_key not AES encrypted`);
      assert.ok(dbVqw.startsWith("enc:v1:"), `voice_qwen_api_key not AES encrypted`);
      assert.ok(dbImg.startsWith("enc:v1:"), `image_api_key not AES encrypted`);
      for (const s of [secretLlm, secretVoiceOa, secretVoiceQw, secretImg]) {
        assert.ok(!rawDbRow.includes(s), `Plaintext key leaked into DB row!`);
      }
      assert.ok(dbProfiles.includes("enc:v1:"), "saved_profiles must encrypt nested api_key");

      // Inspect GET mode=ai_config response -> masked only, NEVER plaintext
      const cfg = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat?mode=ai_config`, {
        headers: userHeaders(),
      });
      assert.equal(cfg.status, 200);
      assert.equal(cfg.data.config.encrypted_at_rest, true);
      assert.equal(cfg.data.config.has_custom_key, true);
      assert.equal(cfg.data.config.has_voice_openai_key, true);
      assert.equal(cfg.data.config.has_voice_qwen_key, true);
      assert.equal(cfg.data.config.has_image_key, true);
      assert.equal(cfg.data.config.quota.is_owner, false);
      assert.equal(cfg.data.config.quota.require_byok, true);
      for (const s of [secretLlm, secretVoiceOa, secretVoiceQw, secretImg]) {
        assert.ok(!cfg.rawText.includes(s), "Plaintext key leaked into GET ai_config response!");
      }

      // Verify internal_voice_authorize WITHOUT service key NEVER leaks custom_api_key, WITH service key returns decrypted key
      const extAuth = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: { action: "internal_voice_authorize", provider: "qwen-realtime", kind: "qwen", consume_quota: false },
      });
      assert.equal(extAuth.status, 200);
      assert.equal(extAuth.data.allowed, true);
      assert.equal(extAuth.data.using_custom_key, true);
      assert.equal(extAuth.data.custom_api_key, null, "Non-internal caller must NOT receive decrypted custom_api_key");

      const intAuth = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: { ...userHeaders(), "x-edupi-service-key": svcKey },
        body: { action: "internal_voice_authorize", provider: "qwen-realtime", kind: "qwen", consume_quota: false },
      });
      assert.equal(intAuth.status, 200);
      assert.equal(intAuth.data.allowed, true);
      assert.equal(intAuth.data.using_custom_key, true);
      assert.equal(intAuth.data.custom_api_key, secretVoiceQw, "Trusted internal voice-relay must receive exact decrypted BYOK key");
    });

    await test("10. [Live] Voice quota caps beta user at 3 server trials, blocks 4th (Edge + live WSS voice-relay), and BYOK key unlocks immediately", async () => {
      // Clear custom voice keys so user consumes server trials
      const clr = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: { action: "save_ai_config", clear_voice_openai_key: true, clear_voice_qwen_key: true },
      });
      assert.equal(clr.status, 200);

      for (let i = 1; i <= 3; i += 1) {
        const callRes = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
          method: "POST",
          headers: { ...userHeaders(), "x-edupi-service-key": svcKey },
          body: { action: "internal_voice_authorize", provider: "qwen-realtime", kind: "qwen", consume_quota: true },
        });
        assert.equal(callRes.status, 200);
        assert.equal(callRes.data.allowed, true, `Trial call ${i} should be allowed`);
        assert.equal(callRes.data.using_custom_key, false);
        assert.equal(callRes.data.voice_calls_used, i);
      }

      // 4th call must be blocked!
      const blocked = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: { ...userHeaders(), "x-edupi-service-key": svcKey },
        body: { action: "internal_voice_authorize", provider: "qwen-realtime", kind: "qwen", consume_quota: true },
      });
      assert.equal(blocked.status, 200);
      assert.equal(blocked.data.allowed, false);
      assert.equal(blocked.data.code, "voice_quota_exceeded");

      // Also verify LIVE public WSS voice-relay blocks the quota-exhausted beta user BEFORE upstream WS!
      const wsUrl = BASE_URL.replace(/^https:/, "wss:") + "/voice-realtime";
      const wsMsg = await new Promise((resolve, reject) => {
        const ws = new WebSocket(wsUrl);
        const timer = setTimeout(() => {
          try { ws.close(); } catch {}
          reject(new Error("Timed out waiting for voice-relay quota rejection"));
        }, 10_000);
        ws.onopen = () => {
          ws.send(JSON.stringify({
            type: "auth",
            token: testAccessToken,
            workspace_id: testWorkspaceId,
            provider: "qwen-realtime",
          }));
        };
        ws.onmessage = (ev) => {
          clearTimeout(timer);
          try { ws.close(); } catch {}
          resolve(JSON.parse(String(ev.data)));
        };
        ws.onerror = (err) => {
          clearTimeout(timer);
          reject(new Error(`WSS error: ${err?.message || err}`));
        };
      });
      assert.equal(wsMsg.type, "error", `Expected error from live WSS relay, got ${JSON.stringify(wsMsg)}`);
      assert.equal(wsMsg.code, "voice_quota_exceeded", `Expected voice_quota_exceeded, got ${JSON.stringify(wsMsg)}`);

      // Now supply user's own encrypted voice key -> unlocks immediately even at 3/3 used!
      const unlockSave = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: { action: "save_ai_config", voice_qwen_api_key: `sk-own-unlock-${rand}` },
      });
      assert.equal(unlockSave.status, 200);
      const unlocked = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: { ...userHeaders(), "x-edupi-service-key": svcKey },
        body: { action: "internal_voice_authorize", provider: "qwen-realtime", kind: "qwen", consume_quota: true },
      });
      assert.equal(unlocked.data.allowed, true);
      assert.equal(unlocked.data.using_custom_key, true);
    });

    await test("11. [Live] P0 Core edupi-students batch import, version history/restore, topic alias & edupi-classroom fc89b3bc compute/save/publish/restore", async () => {
      // Batch import 3 students (including 2 same-name "林小明" in different classes for R04 disambiguation test!)
      const imp = await apiJson(`${BASE_URL}/functions/v1/edupi-students`, {
        method: "POST",
        headers: userHeaders(),
        body: {
          action: "import",
          request_id: `qa-imp-${rand}`,
          source_name: "qa-b34-roster",
          students: [
            { name: "林小明", class_name: "七年级1班", traits: [], parent_notes: [] },
            { name: "林小明", class_name: "七年级2班", traits: [], parent_notes: [] },
            { name: "陈思远", class_name: "七年级1班", traits: [], parent_notes: [] },
          ],
        },
      });
      assert.equal(imp.status, 200, `import failed: ${imp.rawText}`);
      const studentsList = await apiJson(`${BASE_URL}/functions/v1/edupi-students`, {
        method: "POST",
        headers: userHeaders(),
        body: { action: "list", request_id: `qa-list-${rand}` },
      });
      assert.equal(studentsList.status, 200);
      const stus = studentsList.data.students || [];
      assert.ok(stus.length >= 3, `Expected >= 3 imported students, got ${stus.length}`);
      const firstStu = stus[0];

      // Update profile then verify version history & restore
      const upd = await apiJson(`${BASE_URL}/functions/v1/edupi-students`, {
        method: "POST",
        headers: userHeaders(),
        body: {
          action: "update",
          request_id: `qa-upd-${rand}`,
          expected_revision: firstStu.profile_revision,
          expected_updated_at: firstStu.updated_at,
          student: {
            student_id: firstStu.student_id,
            name: firstStu.name,
            class_name: firstStu.class_name,
            traits: ["勤奋", "数学拔尖"],
            parent_notes: [],
          },
        },
      });
      assert.equal(upd.status, 200, `update failed: ${upd.rawText}`);

      const hist = await apiJson(`${BASE_URL}/functions/v1/edupi-students`, {
        method: "POST",
        headers: userHeaders(),
        body: { action: "history", request_id: `qa-hist-${rand}`, student_id: firstStu.student_id },
      });
      assert.equal(hist.status, 200, `history failed: ${hist.rawText}`);
      const histVersions = hist.data.studentProfileVersions?.versions || [];
      assert.ok(histVersions.length >= 1, `Expected >= 1 profile version, got ${hist.rawText}`);

      const rest = await apiJson(`${BASE_URL}/functions/v1/edupi-students`, {
        method: "POST",
        headers: userHeaders(),
        body: {
          action: "restore",
          request_id: `qa-rest-${rand}`,
          student_id: firstStu.student_id,
          student_name: hist.data.student.name,
          version_id: histVersions[0].version_id,
          version_side: "before",
          expected_revision: hist.data.student.profile_revision,
          expected_updated_at: hist.data.student.updated_at,
        },
      });
      assert.equal(rest.status, 200, `restore failed: ${rest.rawText}`);

      // Verify set_topic_alias on edupi-student-events
      const aliasRes = await apiJson(`${BASE_URL}/functions/v1/edupi-student-events`, {
        method: "POST",
        headers: userHeaders(),
        body: { action: "set_topic_alias", alias: "数学计算", canonical: "运算准确率" },
      });
      assert.equal(aliasRes.status, 200, `set_topic_alias failed: ${aliasRes.rawText}`);

      // Verify edupi-classroom rejects preview (Desktop contract) & accepts action: compute -> save -> publish
      const previewReject = await apiJson(`${BASE_URL}/functions/v1/edupi-classroom`, {
        method: "POST",
        headers: userHeaders(),
        body: { domain: "seating", action: "preview", request_id: `qa-prev-${rand}`, input: {} },
      });
      assert.equal(previewReject.status, 400);
      assert.equal(previewReject.data.code, "host_compute_required");

      const class1Ids = stus.filter((s) => s.class_name === "七年级1班").map((s) => s.student_id);
      const seatInput = {
        title: "七年级1班 B34 座位图",
        class_name: "七年级1班",
        rows: 2,
        cols: 2,
        student_ids: class1Ids,
      };
      const comp = await apiJson(`${BASE_URL}/functions/v1/edupi-classroom`, {
        method: "POST",
        headers: userHeaders(),
        body: { domain: "seating", action: "compute", request_id: `qa-comp-${rand}`, input: seatInput },
      });
      assert.equal(comp.status, 200, `classroom compute failed: ${comp.rawText}`);
      assert.equal(comp.data.core_commit, "fc89b3bc899a55b0fdad61b8f37e238d950f37c6");
      assert.ok(comp.data.computed?.result, "compute must return Core result");
      assert.equal(comp.data.can_save, true, `Expected can_save=true, got ${comp.rawText}`);

      const planId = `seating-qa-${rand}`;
      const saveReqId = `qa-save-${rand}`;
      const saved = await apiJson(`${BASE_URL}/functions/v1/edupi-classroom`, {
        method: "POST",
        headers: userHeaders(),
        body: {
          domain: "seating",
          action: "save",
          id: planId,
          expected_revision: 0,
          request_id: saveReqId,
          computed: comp.data.computed,
          source_request: {
            domain: "seating",
            action: "save",
            id: planId,
            expected_revision: 0,
            request_id: saveReqId,
            input: seatInput,
          },
        },
      });
      assert.equal(saved.status, 200, `classroom seating save failed: ${saved.rawText}`);

      // Also test Core duty compute -> save -> publish to task board!
      const dutyInput = {
        title: "七年级1班 B34 值日表",
        class_name: "七年级1班",
        start_date: "2026-12-01",
        days: 2,
        weekdays: [1, 2, 3, 4, 5],
        posts: [
          { id: "board", name: "黑板", count: 1, weight: 1, gender: "any" },
          { id: "desk", name: "讲台", count: 1, weight: 1, gender: "any" },
        ],
        max_per_day: 1,
        max_days_per_week: 2,
        student_ids: class1Ids,
      };
      const dutyComp = await apiJson(`${BASE_URL}/functions/v1/edupi-classroom`, {
        method: "POST",
        headers: userHeaders(),
        body: { domain: "duty", action: "compute", request_id: `qa-duty-c-${rand}`, input: dutyInput },
      });
      assert.equal(dutyComp.status, 200, `duty compute failed: ${dutyComp.rawText}`);
      const dutyId = `duty-qa-${rand}`;
      const dutySaveReqId = `qa-duty-s-${rand}`;
      const dutySaved = await apiJson(`${BASE_URL}/functions/v1/edupi-classroom`, {
        method: "POST",
        headers: userHeaders(),
        body: {
          domain: "duty",
          action: "save",
          id: dutyId,
          expected_revision: 0,
          request_id: dutySaveReqId,
          computed: dutyComp.data.computed,
          source_request: {
            domain: "duty",
            action: "save",
            id: dutyId,
            expected_revision: 0,
            request_id: dutySaveReqId,
            input: dutyInput,
          },
        },
      });
      assert.equal(dutySaved.status, 200, `duty save failed: ${dutySaved.rawText}`);
      const dutyPubReqId = `qa-duty-p-${rand}`;
      const pub = await apiJson(`${BASE_URL}/functions/v1/edupi-classroom`, {
        method: "POST",
        headers: userHeaders(),
        body: {
          domain: "duty",
          action: "publish",
          id: dutyId,
          expected_revision: dutySaved.data.record?.revision || 1,
          request_id: dutyPubReqId,
          computed: dutyComp.data.computed,
          source_request: {
            domain: "duty",
            action: "publish",
            id: dutyId,
            expected_revision: dutySaved.data.record?.revision || 1,
            request_id: dutyPubReqId,
          },
        },
      });
      assert.equal(pub.status, 200, `duty publish failed: ${pub.rawText}`);
      assert.ok(pub.data.record?.task_id, `Expected linked task_id on duty publish: ${pub.rawText}`);

      // Verify edupi-entities list works
      const ent = await apiJson(`${BASE_URL}/functions/v1/edupi-entities`, {
        method: "POST",
        headers: userHeaders(),
        body: { action: "list", request_id: `qa-ent-${rand}` },
      });
      assert.equal(ent.status, 200, `edupi-entities list failed: ${ent.rawText}`);
    });

    await test("12. [Live] P1 + P2 Core endpoints: 47 skills/4 packages, R04 same-name recall, conflicts, links, reflections, parent confirm, prep runs, privacy, sync", async () => {
      // 47 skills & 4 capability packages
      const cat = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat?mode=core_catalog`, {
        headers: userHeaders(),
      });
      assert.equal(cat.status, 200, `core_catalog failed: ${cat.rawText}`);
      assert.equal(cat.data.total_skills, 47);
      assert.equal(cat.data.capabilities.length, 4);

      // R04 same-name student disambiguation ("林小明" exists in 1班 & 2班!)
      const rec1 = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: { action: "core_memory_recall", query: "林小明" },
      });
      assert.equal(rec1.status, 200, `core_memory_recall failed: ${rec1.rawText}`);
      assert.equal(rec1.data.needs_person_confirmation, true);
      assert.ok(
        Array.isArray(rec1.data.ambiguous_persons) && rec1.data.ambiguous_persons.length >= 2,
        `Expected >= 2 same-name candidates for 林小明, got ${JSON.stringify(rec1.data.ambiguous_persons)}`,
      );
      const chosenId = rec1.data.ambiguous_persons[0].student_id;
      const rec2 = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: { action: "core_memory_recall", query: "林小明", confirmed_student_id: chosenId },
      });
      assert.equal(rec2.status, 200);
      assert.equal(rec2.data.needs_person_confirmation, false);

      // Core review queue
      const rev = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat?mode=core_review_queue`, {
        headers: userHeaders(),
      });
      assert.equal(rev.status, 200);

      // Schedule conflicts
      const conf = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat?mode=core_schedule_conflicts`, {
        headers: userHeaders(),
      });
      assert.equal(conf.status, 200);

      // Material <-> Lesson binding
      const bind = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: {
          action: "core_material_link",
          op: "bind",
          material_id: `mat-qa-${rand}`,
          target_kind: "timetable",
          target_id: `slot-qa-${rand}`,
          target_label: "周二 第2节 数学",
          class_name: "七年级1班",
          subject: "数学",
        },
      });
      assert.equal(bind.status, 200, `core_material_link failed: ${bind.rawText}`);
      const links = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat?mode=core_material_links`, {
        headers: userHeaders(),
      });
      assert.equal(links.status, 200);
      assert.ok((links.data.links || []).some((l) => l.material_id === `mat-qa-${rand}`));

      // Structured lesson reflection lifecycle: register -> capture_completion -> capture_content -> review
      const rCreate = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: { action: "core_reflection_mutate", op: "register", lesson_title: "一元二次方程根与系数", class_name: "七年级1班" },
      });
      assert.equal(rCreate.status, 200, `reflection register failed: ${rCreate.rawText}`);
      const rId = rCreate.data.reflection.reflection_id;
      const rComp = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: { action: "core_reflection_mutate", op: "capture_completion", reflection_id: rId, completion_status: "completed" },
      });
      assert.equal(rComp.status, 200, `reflection capture_completion failed: ${rComp.rawText}`);
      const rSub = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: { action: "core_reflection_mutate", op: "capture_content", reflection_id: rId, reflection_content: "韦达定理例题节奏偏快，下节课前5分钟补两道变式。" },
      });
      assert.equal(rSub.status, 200, `reflection capture_content failed: ${rSub.rawText}`);
      const rRev = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: { action: "core_reflection_mutate", op: "review", reflection_id: rId, review_decision: "accepted" },
      });
      assert.equal(rRev.status, 200, `reflection review failed: ${rRev.rawText}`);

      // Parent communication recipient confirmation (external_send ALWAYS false!)
      const pCreate = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: {
          action: "core_parent_confirm_mutate",
          op: "create",
          student_name: "林小明",
          recipient_label: "林小明妈妈",
          message_draft: "家长您好，小明本周数学作业工整度有明显提升。",
        },
      });
      assert.equal(pCreate.status, 200, `parent confirm create failed: ${pCreate.rawText}`);
      assert.equal(pCreate.data.external_send, false);
      const pConf = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: { action: "core_parent_confirm_mutate", op: "confirm_recipient", confirmation_id: pCreate.data.confirmation.confirmation_id },
      });
      assert.equal(pConf.status, 200, `parent confirm_recipient failed: ${pConf.rawText}`);
      assert.equal(pConf.data.confirmation.status, "recipient_confirmed");
      assert.equal(pConf.data.external_send, false);

      // Preparation run (real Core capability package -> cancel -> retry)
      const prepRun = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: {
          action: "core_preparation_mutate",
          op: "run_capability",
          capability_id: "calendar_administration_evidence_package",
          title: "七年级1班 校历行政证据包",
        },
      });
      assert.equal(prepRun.status, 200, `prep run failed: ${prepRun.rawText}`);
      const runId = prepRun.data.run.run_id;
      const prepCancel = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: { action: "core_preparation_mutate", op: "cancel", run_id: runId },
      });
      assert.equal(prepCancel.status, 200, `prep cancel failed: ${prepCancel.rawText}`);
      assert.equal(prepCancel.data.run.status, "cancelled");
      const prepRetry = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: { action: "core_preparation_mutate", op: "retry", run_id: runId },
      });
      assert.equal(prepRetry.status, 200, `prep retry failed: ${prepRetry.rawText}`);

      // Privacy usage consent & erase + unified session sync
      const priv1 = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: { action: "core_usage_consent", enabled: false },
      });
      assert.equal(priv1.status, 200, `core_usage_consent failed: ${priv1.rawText}`);
      const privErase = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: { action: "core_usage_erase" },
      });
      assert.equal(privErase.status, 200, `core_usage_erase failed: ${privErase.rawText}`);
      const sync = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: { action: "core_sync_sessions" },
      });
      assert.equal(sync.status, 200, `core_sync_sessions failed: ${sync.rawText}`);
    });

    await test("13. [Live] M45 classroom_live_nudge & classroom_post_review enforce BYOK 402 and produce Obsidian review + Core reflection", async () => {
      // First clear custom LLM key so strict beta_byok guard returns 402 byok_required on both M45 actions!
      const clearCfg = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: { action: "save_ai_config", clear_api_key: true, provider: "deepseek" },
      });
      assert.equal(clearCfg.status, 200);
      const nudgeBlocked = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: {
          action: "classroom_live_nudge",
          lesson_title: "正方体展开图",
          current_stage: "新知探究",
          remaining_min: 2,
          uncovered_points: ["11种标准展开图"],
          transcript_tail: "同学们看这四个口诀是不是很好记对吧",
          fake_question_count: 12,
          monologue_sec: 260,
          wait_time_count: 1,
        },
      });
      assert.equal(nudgeBlocked.status, 402, `Expected 402 byok_required, got ${nudgeBlocked.status}: ${nudgeBlocked.rawText}`);

      // Temporarily allow server default LLM ONLY on this isolated QA workspace (deleted in finally!) to verify real live LLM output + DB persistence
      runRemotePsql(`UPDATE edupi.workspace_beta_quotas SET require_byok = false, billing_tier = 'beta_sponsored' WHERE workspace_id = '${testWorkspaceId}';`);

      const nudgeLive = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: {
          action: "classroom_live_nudge",
          lesson_title: "正方体展开图与相对面",
          subject: "数学",
          class_name: "七年级1班",
          current_stage: "新知探究",
          remaining_min: 2,
          uncovered_points: ["11种标准展开图前提", "陌生图折叠验证"],
          transcript_tail: "同学们记住141、132、222、33这四个口诀是不是很简单对吧，看到田字就排除对不对",
          fake_question_count: 14,
          monologue_sec: 265,
          wait_time_count: 1,
        },
      });
      assert.equal(nudgeLive.status, 200, `classroom_live_nudge live failed: ${nudgeLive.rawText}`);
      assert.equal(nudgeLive.data.ok, true);
      assert.ok(typeof nudgeLive.data.nudge === "string" && nudgeLive.data.nudge.length >= 4);
      assert.equal(nudgeLive.data.external_send, false);

      const revLive = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: {
          action: "classroom_post_review",
          lesson_title: "正方体展开图与相对面",
          subject: "数学",
          class_name: "七年级1班",
          duration_sec: 2400,
          live_transcript: "老师：大家先动手剪出6个相连的正方形折回正方体。学生：老师141可以！老师：是不是141、132、222、33四个口诀就行了对吧？学生：对！",
          stages: [
            { title: "动手导入", plannedMinutes: 5, actualSeconds: 330 },
            { title: "口诀归纳", plannedMinutes: 12, actualSeconds: 900 },
          ],
          checklist: [
            { text: "11种标准展开图前提", covered: false },
            { text: "动手折叠验证", covered: true },
          ],
          acoustics: {
            durationSec: 2400,
            teacherSpeakPct: 68,
            studentTurnPct: 12,
            choralOrDiscussPct: 14,
            silenceThinkPct: 6,
            waitTimeCount: 2,
            longestTeacherMonologueSec: 265,
            fakeQuestionCount: 14,
            realQuestionCount: 4,
          },
          board_snaps: [{ timestampSec: 640, note: "141与田字反例板书" }],
          auto_delete_audio_days: 7,
        },
      });
      assert.equal(revLive.status, 200, `classroom_post_review live failed: ${revLive.rawText}`);
      assert.equal(revLive.data.ok, true);
      assert.equal(revLive.data.privacy, "teacher_internal");
      assert.equal(revLive.data.external_send, false);
      assert.match(revLive.data.obsidian_markdown, /type: classroom-recording-review/);
      assert.match(revLive.data.obsidian_markdown, /privacy: teacher_internal/);
      assert.match(revLive.data.review_markdown, /评价边界/);
      assert.ok(revLive.data.reflection_id, "Expected Core lesson reflection persisted");
      assert.ok(revLive.data.artifact_id, "Expected artifacts row persisted");

      // Re-read persisted artifact & Core reflection from independent read endpoints
      const artRead = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat?mode=artifacts`, {
        method: "GET",
        headers: userHeaders(),
      });
      assert.equal(artRead.status, 200, `artifacts re-read failed: ${artRead.rawText}`);
      assert.ok(
        (artRead.data.artifacts || []).some((a) => a.artifact_id === revLive.data.artifact_id),
        "Expected classroom review artifact readable via GET ?mode=artifacts",
      );
      const refRead = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat?mode=core_reflections`, {
        method: "GET",
        headers: userHeaders(),
      });
      assert.equal(refRead.status, 200, `core_reflections re-read failed: ${refRead.rawText}`);
      assert.ok(
        (refRead.data.reflections || []).some((r) => r.reflection_id === revLive.data.reflection_id),
        "Expected classroom reflection readable via GET ?mode=core_reflections",
      );
    });

    await test("14. [Live] M46 Categorized proactive delivery policy, style-interview guardrail, spec memory & auto-delivered .docx artifact", async () => {
      // 1. Save categorized deliverable policy + ultra_brief communication style + pre-consult guardrail
      const savePol = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: {
          action: "save_l4_policy",
          enabled: true,
          temperature_threshold: 0.25,
          quiet_hours_enabled: false,
          require_style_before_auto_deliver: true,
          communication_style: "ultra_brief",
          deliverable_policies: {
            study_guide: { mode: "auto_deliver", outputFormat: "docx" },
            lesson_plan: { mode: "remind_only", outputFormat: "docx" },
            mini_quiz: { mode: "ask_first", outputFormat: "docx" },
            ppt_deck: { mode: "ask_first", outputFormat: "pptx" },
            parent_message: { mode: "ask_first", outputFormat: "markdown" },
          },
        },
      });
      assert.equal(savePol.status, 200, `save_l4_policy M46 failed: ${savePol.rawText}`);
      assert.equal(savePol.data.policy.communicationStyle, "ultra_brief");
      assert.equal(savePol.data.policy.requireStyleBeforeAutoDeliver, true);
      assert.equal(savePol.data.policy.deliverablePolicies.study_guide.mode, "auto_deliver");
      assert.equal(savePol.data.policy.deliverablePolicies.study_guide.outputFormat, "docx");

      // 2. Re-read via GET ?mode=deliverable_specs
      const readSpecs1 = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat?mode=deliverable_specs`, {
        method: "GET",
        headers: userHeaders(),
      });
      assert.equal(readSpecs1.status, 200, `deliverable_specs GET failed: ${readSpecs1.rawText}`);
      assert.equal(readSpecs1.data.deliverable_specs.length, 8);
      assert.equal(readSpecs1.data.policy.communicationStyle, "ultra_brief");

      // 3. Seed an upcoming class in tomorrow's timetable so L4 G1 picks it up
      const bjNow = new Date(Date.now() + 8 * 3600_000);
      const tomorrowJsDay = new Date(bjNow.getTime() + 24 * 3600_000).getUTCDay();
      const tomorrowWeekday = tomorrowJsDay === 0 ? 7 : tomorrowJsDay;
      runRemotePsql(
        `INSERT INTO edupi.education_inputs (workspace_id, input_id, input_kind, payload, request_id, external_send, updated_at) VALUES ('${testWorkspaceId}', 'tt-m46-qa', 'timetable', '{"day_of_week":${tomorrowWeekday},"period":2,"subject":"数学","class_name":"七年级1班","notes":"正方体展开图"}', 'req-tt-m46-qa', false, now()) ON CONFLICT (workspace_id, input_id) DO NOTHING;`,
      );

      // 4. First scan BEFORE style interview: guardrail must surface needs_style_interview=true instead of blind-drafting!
      const scanBefore = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: { action: "run_l4_proactive_scan", generate_prep_draft: true },
      });
      assert.equal(scanBefore.status, 200, `L4 scan before spec failed: ${scanBefore.rawText}`);
      const styleOpp = (scanBefore.data.opportunities || []).find(
        (o) => o.deliverable_type === "study_guide" && o.needs_style_interview === true,
      );
      assert.ok(styleOpp, `Expected needs_style_interview guardrail for unconfigured study_guide, got: ${JSON.stringify(scanBefore.data.opportunities)}`);

      // 5. Save teacher's style spec memory (simulating chat interview / 30s quick setup)
      const saveSpec = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: {
          action: "save_deliverable_spec",
          deliverable_type: "study_guide",
          delivery_mode: "auto_deliver",
          output_format: "docx",
          sections: ["学习目标", "3分钟课前预习", "分层训练A/B/C", "独立分页答案"],
          layout_rules: ["一页A4能印下", "每题附核对解析"],
          custom_notes: "题目精简，不要空泛套话",
          source: "chat_interview",
        },
      });
      assert.equal(saveSpec.status, 200, `save_deliverable_spec failed: ${saveSpec.rawText}`);
      assert.equal(saveSpec.data.spec.configured, true);
      assert.match(saveSpec.data.spec.summary, /导学案/);

      // Re-read spec from BOTH deliverable_specs & l4_cockpit
      const cockpitAfterSpec = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat?mode=l4_cockpit`, {
        method: "GET",
        headers: userHeaders(),
      });
      assert.equal(cockpitAfterSpec.status, 200);
      const sgSpec = (cockpitAfterSpec.data.deliverable_specs || []).find((s) => s.deliverable_type === "study_guide");
      assert.ok(sgSpec?.configured, "Expected study_guide style spec persisted in l4_cockpit");

      // 6. Second scan AFTER style spec is remembered: L4 must now autonomously generate the finished deliverable!
      const scanAfter = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: { action: "run_l4_proactive_scan", generate_prep_draft: true },
      });
      assert.equal(scanAfter.status, 200, `L4 scan after spec failed: ${scanAfter.rawText}`);
      const deliveredOpp = (scanAfter.data.opportunities || []).find(
        (o) => o.deliverable_type === "study_guide" && o.state === "act_draft_ready" && o.artifact_id,
      );
      assert.ok(deliveredOpp, `Expected auto-delivered study_guide after spec configured, got: ${JSON.stringify(scanAfter.data.opportunities)}`);

      // Re-read generated artifact independently & verify style_spec_used + external_send=false
      const artRead2 = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat?mode=artifacts`, {
        method: "GET",
        headers: userHeaders(),
      });
      assert.equal(artRead2.status, 200);
      const deliveredArt = (artRead2.data.artifacts || []).find((a) => a.artifact_id === deliveredOpp.artifact_id);
      assert.ok(deliveredArt, "Expected auto-delivered study_guide readable via GET ?mode=artifacts");
      assert.equal(deliveredArt.artifact?.style_spec_used, true);
      assert.equal(deliveredArt.artifact?.deliverable_type, "study_guide");
    });

    await test("15. [Live] M47 Core review decide persistence, ack_all_reminders halo clear, and TestFlight invite-code owner management + self-service activation", async () => {
      // 15a. Core Review Parity: create candidate fact -> verify in core_review_queue -> decideCoreReview accept -> verify cleared & DB updated!
      const factId = `fact-m47-${rand}`;
      runRemotePsql(
        `INSERT INTO edupi.facts (workspace_id, fact_id, entity_id, fact_kind, predicate, value, status, revision, external_send, updated_at) VALUES ('${testWorkspaceId}', '${factId}', 'workspace', 'general', 'M47审核核验', '验证点击采纳立即生效', 'candidate', 1, false, now());`,
      );
      const qBefore = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat?mode=core_review_queue`, {
        headers: userHeaders(),
      });
      assert.equal(qBefore.status, 200, `core_review_queue before failed: ${qBefore.rawText}`);
      assert.ok(
        (qBefore.data.items || []).some((x) => x.command_type === "review_follow_up" && x.target_id === factId),
        `Expected ${factId} in core_review_queue before decide`,
      );
      const decideRes = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: {
          action: "core_review_decide",
          command_type: "review_follow_up",
          target_id: factId,
          decision: "accept",
        },
      });
      assert.equal(decideRes.status, 200, `core_review_decide failed: ${decideRes.rawText}`);
      assert.equal(decideRes.data.ok, true);
      const qAfter = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat?mode=core_review_queue`, {
        headers: userHeaders(),
      });
      assert.equal(qAfter.status, 200);
      assert.ok(
        !(qAfter.data.items || []).some((x) => x.command_type === "review_follow_up" && x.target_id === factId),
        `Expected ${factId} removed from core_review_queue after decide`,
      );
      const factStatus = runRemotePsql(
        `SELECT status FROM edupi.facts WHERE workspace_id = '${testWorkspaceId}' AND fact_id = '${factId}';`,
      );
      assert.equal(factStatus, "accepted", `Expected fact status='accepted', got '${factStatus}'`);

      // 15b. AI Breathing Light Mark All Read: seed 2 pending reminders -> ack_all_reminders -> re-read 0 pending!
      runRemotePsql(
        `INSERT INTO edupi.reminder_notifications (workspace_id, reminder_id, title, body, due_at, dedupe_key, created_at) VALUES ('${testWorkspaceId}', 'rem-m47-a-${rand}', '已为你备好：测试导学案', '点此预览', now(), 'dk-a-${rand}', now()), ('${testWorkspaceId}', 'rem-m47-b-${rand}', '待办提醒：核对作业', '记得检查', now(), 'dk-b-${rand}', now());`,
      );
      const remBefore = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat?mode=reminders`, {
        headers: userHeaders(),
      });
      assert.equal(remBefore.status, 200);
      const pendingBefore = (remBefore.data.reminders || []).filter((r) => !r.acknowledged_at).length;
      assert.ok(pendingBefore >= 2, `Expected >=2 pending reminders, got ${pendingBefore}`);

      const ackAllRes = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: { action: "ack_all_reminders" },
      });
      assert.equal(ackAllRes.status, 200, `ack_all_reminders failed: ${ackAllRes.rawText}`);
      assert.ok(Number(ackAllRes.data.count) >= 2, `Expected ack count >= 2, got ${ackAllRes.rawText}`);

      const remAfter = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat?mode=reminders`, {
        headers: userHeaders(),
      });
      assert.equal(remAfter.status, 200);
      const pendingAfter = (remAfter.data.reminders || []).filter((r) => !r.acknowledged_at).length;
      assert.equal(pendingAfter, 0, `Expected 0 pending reminders after ack_all_reminders, got ${pendingAfter}`);

      // 15c. Apple TestFlight Invite Code System: non-owner blocked 403 -> Owner generates code -> public self-service activation (NO forced email) -> Owner sees who redeemed -> exhausted code rejected!
      const nonOwnerList = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat?mode=beta_invite_codes`, {
        headers: userHeaders(),
      });
      assert.equal(nonOwnerList.status, 403, `Non-owner must be blocked 403 from beta_invite_codes, got ${nonOwnerList.status}`);
      const nonOwnerCreate = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: userHeaders(),
        body: { action: "beta_create_invite_code", max_uses: 5 },
      });
      assert.equal(nonOwnerCreate.status, 403, `Non-owner must be blocked 403 from beta_create_invite_code, got ${nonOwnerCreate.status}`);

      const ownerHeaders = () => ({
        apikey: anonKey,
        Authorization: `Bearer ${ownerToken}`,
        "x-edupi-workspace-id": OWNER_WORKSPACE_ID,
      });

      const createdInvite = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: ownerHeaders(),
        body: {
          action: "beta_create_invite_code",
          prefix: "QAM47",
          label: "QA M47 自动化验证组",
          max_uses: 1,
          expires_days: 7,
          voice_trial_limit: 2,
        },
      });
      assert.equal(createdInvite.status, 200, `Owner beta_create_invite_code failed: ${createdInvite.rawText}`);
      inviteCodeCreated = createdInvite.data.invite?.code;
      assert.ok(inviteCodeCreated && inviteCodeCreated.startsWith("QAM47-"), `Unexpected invite code: ${inviteCodeCreated}`);

      // Public unauthenticated self-service activation with self-chosen username (NO @ email required!)
      const selfAccount = `qam47user${rand}`;
      const selfPassword = `SelfPass!${rand}`;
      const redeemRes = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${anonKey}`,
        },
        body: {
          action: "redeem_invite_code",
          code: inviteCodeCreated,
          account: selfAccount,
          password: selfPassword,
          display_name: "李测试老师",
        },
      });
      assert.equal(redeemRes.status, 200, `Public redeem_invite_code failed: ${redeemRes.rawText}`);
      assert.equal(redeemRes.data.ok, true);
      assert.equal(redeemRes.data.login_account, selfAccount);
      assert.equal(redeemRes.data.email, `${selfAccount}@edupi.local`);
      assert.equal(redeemRes.data.require_byok, true);
      assert.equal(redeemRes.data.voice_trial_limit, 2);
      inviteUserId = redeemRes.data.user_id;
      inviteWorkspaceId = redeemRes.data.workspace_id;

      // Newly activated user logs in seamlessly, hits BYOK 402 on chat, and gets 403 trying to invite others!
      const selfLogin = await apiJson(`${BASE_URL}/auth/v1/token?grant_type=password`, {
        method: "POST",
        headers: { apikey: anonKey },
        body: { email: `${selfAccount}@edupi.local`, password: selfPassword },
      });
      assert.equal(selfLogin.status, 200, `Self-activated user login failed: ${selfLogin.rawText}`);
      const selfHeaders = {
        apikey: anonKey,
        Authorization: `Bearer ${selfLogin.data.access_token}`,
        "x-edupi-workspace-id": inviteWorkspaceId,
      };
      const selfByokBlock = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: selfHeaders,
        body: { action: "send_message", content: "测试邀请码激活账号是否强制 BYOK" },
      });
      assert.equal(selfByokBlock.status, 402, `Expected 402 byok_required for invite-redeemed user, got ${selfByokBlock.status}`);
      const selfInviteAttempt = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: selfHeaders,
        body: { action: "beta_create_invite_code", max_uses: 1 },
      });
      assert.equal(selfInviteAttempt.status, 403, `Invite-redeemed user must NEVER be able to create invite codes, got ${selfInviteAttempt.status}`);

      // Exhausted code (max_uses=1) must reject a second activation cleanly!
      const reuseTry = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${anonKey}`,
        },
        body: {
          action: "redeem_invite_code",
          code: inviteCodeCreated,
          account: `qam47dup${rand}`,
          password: selfPassword,
        },
      });
      assert.equal(reuseTry.status, 400, `Exhausted invite code must return 400, got ${reuseTry.status}: ${reuseTry.rawText}`);

      // Owner inspects beta_invite_codes and sees EXACTLY who this code invited!
      const ownerCodes = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat?mode=beta_invite_codes`, {
        headers: ownerHeaders(),
      });
      assert.equal(ownerCodes.status, 200, `Owner list beta_invite_codes failed: ${ownerCodes.rawText}`);
      const matchedCode = (ownerCodes.data.codes || []).find((c) => c.code === inviteCodeCreated);
      assert.ok(matchedCode, `Expected ${inviteCodeCreated} in owner's invite code list`);
      assert.equal(matchedCode.used_count, 1);
      assert.equal(matchedCode.status, "exhausted");
      assert.ok(
        (matchedCode.redemptions || []).some(
          (r) => r.account_name === selfAccount && r.display_name === "李测试老师",
        ),
        `Expected 李测试老师 (${selfAccount}) in code redemptions: ${JSON.stringify(matchedCode.redemptions)}`,
      );

      // Owner can toggle code disabled cleanly
      const toggleRes = await apiJson(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: ownerHeaders(),
        body: { action: "beta_toggle_invite_code", code: inviteCodeCreated, is_active: false },
      });
      assert.equal(toggleRes.status, 200, `Owner toggle invite code failed: ${toggleRes.rawText}`);
    });
  } finally {
    // Always clean up isolated QA workspaces, invite codes & auth users!
    if (inviteCodeCreated) {
      try {
        runRemotePsql(`DELETE FROM edupi.beta_invite_codes WHERE code = '${inviteCodeCreated}';`);
      } catch {}
    }
    if (inviteWorkspaceId) {
      try {
        runRemotePsql(`DELETE FROM edupi.workspaces WHERE id = '${inviteWorkspaceId}';`);
      } catch {}
    }
    if (inviteUserId) {
      try {
        await fetch(`${BASE_URL}/auth/v1/admin/users/${inviteUserId}`, {
          method: "DELETE",
          headers: { apikey: svcKey, Authorization: `Bearer ${svcKey}` },
        });
      } catch {}
    }
    if (testWorkspaceId) {
      try {
        runRemotePsql(`DELETE FROM edupi.workspaces WHERE id = '${testWorkspaceId}';`);
      } catch {}
    }
    if (testUserId) {
      try {
        await fetch(`${BASE_URL}/auth/v1/admin/users/${testUserId}`, {
          method: "DELETE",
          headers: { apikey: svcKey, Authorization: `Bearer ${svcKey}` },
        });
      } catch {}
    }
  }
}

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
