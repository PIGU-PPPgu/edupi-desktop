#!/usr/bin/env node
/**
 * Build 28 (M35) Contract & Quality Verification Suite:
 *  1. Zero-Password Zhixue QR Mode & Mobile-Beautified Login Page (`zhixue.tsx`):
 *     - Surgical CSS hides PC banners/footers and centers `.cl_login_box` for iPhone thumb reach
 *     - 3-mode login bar (`扫码登录（忘密码）` / `账号 / 微信` / `原网页`)
 *     - Native Swift `saveBase64ImageToPhotos` (`PHPhotoLibrary`) + `AppState('active')` auto-capture
 *  2. Daily High-Craft Mobile Polish:
 *     - 0ms Optimistic User + Pending Assistant bubbles in `chat.tsx` with clean error rollback
 *     - 1-tap follow-up document conversion chips (`转为 Word`, `做成 PPT`, `排 LaTeX PDF`)
 *     - 1-tap `存相册` on `ChatFileCard` images (`saveBase64ImageToPhotos`)
 *     - Home screen `最近生成的文档` QuickLook/WeChat strip (`(tabs)/index.tsx`)
 *     - Top-of-screen background capsule + 2.5s active polling safety net (`GlobalWalkieTalkieHost.tsx`)
 *     - `EduPiLiveActivityBridge` Release-strip anchor + 4th Siri Shortcut (`OpenEduPiZhixueIntent`) + 5-Widget date/progress polish
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const MOBILE = path.join(ROOT, "mobile");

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

console.log("\n=== Build 28 (M35) Zero-Password Zhixue QR + Mobile Beautifier + Daily UX Polish ===");

await test("1. Zhixue mobile CSS reformatter, zero-password QR save-to-Photos & AppState auto-capture", async () => {
  const zhixueSrc = fs.readFileSync(path.join(MOBILE, "src/app/zhixue.tsx"), "utf8");
  const modSwift = fs.readFileSync(
    path.join(MOBILE, "modules/edupi-duplex-audio/ios/EduPiDuplexAudioModule.swift"),
    "utf8",
  );
  const appJson = JSON.parse(fs.readFileSync(path.join(MOBILE, "app.json"), "utf8"));

  assert.ok(Number(appJson.expo.ios.buildNumber) >= 28, `Expected buildNumber >= 28, got ${appJson.expo.ios.buildNumber}`);
  assert.ok(appJson.expo.ios.infoPlist.NSPhotoLibraryAddUsageDescription, "Missing NSPhotoLibraryAddUsageDescription");

  assert.match(zhixueSrc, /ZHIXUE_MOBILE_CSS/);
  assert.match(zhixueSrc, /\.cl_login_box/);
  assert.match(zhixueSrc, /__edupiSetLayoutMode/);
  assert.match(zhixueSrc, /__edupiReadQrImage/);
  assert.match(zhixueSrc, /saveBase64ImageToPhotos/);
  assert.match(zhixueSrc, /扫码登录（忘密码）/);
  assert.match(zhixueSrc, /AppState\.addEventListener/);
  assert.ok(!/<Modal\s+visible/.test(zhixueSrc), "zhixue.tsx must stay free of nested Modals");

  assert.match(modSwift, /AsyncFunction\("saveBase64ImageToPhotos"\)/);
  assert.match(modSwift, /PHPhotoLibrary\.shared\(\)\.performChanges/);
});

await test("2. Chat 0ms optimistic send, 1-tap Word/PPT/PDF conversion chips, image save-to-Photos & Home recent files", async () => {
  const chatSrc = fs.readFileSync(path.join(MOBILE, "src/app/chat.tsx"), "utf8");
  const bubbleSrc = fs.readFileSync(path.join(MOBILE, "src/components/ChatMessageBubble.tsx"), "utf8");
  const cardSrc = fs.readFileSync(path.join(MOBILE, "src/components/ChatFileCard.tsx"), "utf8");
  const homeSrc = fs.readFileSync(path.join(MOBILE, "src/app/(tabs)/index.tsx"), "utf8");
  const hostSrc = fs.readFileSync(path.join(MOBILE, "src/components/GlobalWalkieTalkieHost.tsx"), "utf8");

  assert.match(chatSrc, /opt-u-/);
  assert.match(chatSrc, /opt-a-/);
  assert.match(chatSrc, /ChatMessageBubble/);
  assert.match(bubbleSrc, /convertChipRow/);
  assert.match(bubbleSrc, /转为 Word/);
  assert.match(bubbleSrc, /做成 PPT/);
  assert.match(bubbleSrc, /排 LaTeX PDF/);

  assert.match(cardSrc, /saveBase64ImageToPhotos/);
  assert.match(cardSrc, /存相册/);

  assert.match(homeSrc, /recentGeneratedFiles/);
  assert.match(homeSrc, /最近生成的文档/);
  assert.match(homeSrc, /ChatFileCardGroup/);

  assert.match(hostSrc, /top: insets\.top \+ (6|52)/);
  assert.match(hostSrc, /setInterval\(\(\) => \{\s*void refreshActiveRuns\(\);\s*\}, 2500\)/);
});

await test("3. Release-strip Live Activity anchor, 4th Siri Zhixue shortcut & Widget date/progress polish", async () => {
  const intentsSwift = fs.readFileSync(
    path.join(MOBILE, "plugins/ios-extensions/EduPiAppIntents/EduPiAppIntents.swift"),
    "utf8",
  );
  const widgetSwift = fs.readFileSync(
    path.join(MOBILE, "plugins/ios-extensions/EduPiWidget/EduPiWidget.swift"),
    "utf8",
  );

  assert.match(intentsSwift, /_ = EduPiLiveActivityBridge\.self/);
  assert.match(intentsSwift, /struct OpenEduPiZhixueIntent: AppIntent/);
  assert.match(intentsSwift, /edupi:\/\/zhixue/);
  assert.match(widgetSwift, /chineseTodayLabel/);
  assert.match(widgetSwift, /ProgressView\(value: min\(1\.0, max\(0\.0, rate \/ 100\.0\)\)\)/);
});

console.log(`\nBuild 28 Contract Summary: ${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
