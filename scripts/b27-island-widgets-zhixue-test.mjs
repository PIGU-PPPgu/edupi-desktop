#!/usr/bin/env node
/**
 * Build 27 (M34) Contract & Verification Suite:
 *  1. Zero-Nested-Modal Full-Screen Zhixue Route (`/zhixue`), Native WKHTTPCookieStore (`readNativeWebCookies`),
 *     Desktop Safari UA & Fixed Desktop `zhixue-login-worker.mjs` (`#loginSwitch` click + canvas/password tolerance).
 *  2. Real iOS ActivityKit Dynamic Island & Lock Screen Live Activity:
 *     - `NSSupportsLiveActivities: true` in `app.json` and `EduPiWidget` Info.plist (NOT `EduPiShare`)
 *     - Shared `EduPiActivityAttributes.swift` compiled into BOTH Main App target AND `EduPiWidget` extension target
 *       (never locked inside a CocoaPods static framework!)
 *     - `EduPiLiveActivityBridge.swift` + `EduPiDuplexAudioModule.swift` bridge (`callLiveActivity` + `readWebCookies`)
 *     - Live Activity wired in `chat.tsx`, `GlobalWalkieTalkieHost.tsx`, `zhixue.tsx`, and test button in `workbench.tsx`.
 *  3. 5-Widget Pro iOS Home & Lock Screen Suite in `EduPiWidgetBundle`:
 *     - `EduPiTodayWidget`, `EduPiQuickActionsWidget`, `EduPiScheduleBoardWidget`,
 *       `EduPiClassPulseWidget`, `EduPiAiStudioWidget` + `EduPiAiLiveActivity`
 *     - Full `edupi://` deep-link router in `_layout.tsx` (`zhixue`, `chat`, `call`, `homeroom?open=attendance`, `schedule`, `tasks`)
 *     - Rich App Group snapshot sync in `queryCachePersist.ts`, `(tabs)/index.tsx`, `chat.tsx`, `GlobalWalkieTalkieHost.tsx`, `zhixue.tsx`.
 *
 * Run:
 *   node scripts/b27-island-widgets-zhixue-test.mjs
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

console.log("\n=== Build 27 (M34) Zhixue Zero-Modal Fix, Real Dynamic Island & 5-Widget Suite Checks ===");

await test("1. Zhixue full-screen route (/zhixue) has ZERO nested <Modal>, reads HttpOnly cookies & desktop worker is fixed", async () => {
  const zhixueRoute = fs.readFileSync(path.join(MOBILE, "src/app/zhixue.tsx"), "utf8");
  const zhixueSheet = fs.readFileSync(path.join(MOBILE, "src/components/ZhixueConnectSheet.tsx"), "utf8");
  const connSheet = fs.readFileSync(path.join(MOBILE, "src/components/ChinaConnectorsSheet.tsx"), "utf8");
  const chatSrc = fs.readFileSync(path.join(MOBILE, "src/app/chat.tsx"), "utf8");
  const desktopLogin = fs.readFileSync(path.join(ROOT, "desktop/zhixue-login-worker.mjs"), "utf8");

  // Full-screen /zhixue route & ZhixueConnectSheet never mount a nested RN <Modal visible=...>
  assert.ok(!/<Modal\s+visible/.test(zhixueRoute), "zhixue.tsx must not render a nested <Modal>");
  assert.ok(!/<Modal\s+visible/.test(zhixueSheet), "ZhixueConnectSheet.tsx must not nest <Modal> inside <Sheet>");
  assert.match(zhixueRoute, /viewMode === 'web_login'/);
  assert.match(zhixueRoute, /readNativeWebCookies\('zhixue\.com'\)/);
  assert.match(zhixueRoute, /https:\/\/www\.zhixue\.com\/login\.html/);
  assert.match(zhixueRoute, /Macintosh; Intel Mac OS X/);

  // Entry points route to /zhixue instead of modal-on-modal
  assert.match(connSheet, /router\.push\('\/zhixue'/);
  assert.match(chatSrc, /router\.push\('\/zhixue'/);

  // Desktop login worker no longer uses broken `#loginSwitch div` selector
  assert.ok(!desktopLogin.includes('#loginSwitch div'), "Broken #loginSwitch div selector still present");
  assert.match(desktopLogin, /locator\("#loginSwitch"\)/);
  assert.match(desktopLogin, /#qrCode img, #qrCode canvas/);
});

await test("2. Real iOS ActivityKit Dynamic Island + Lock Screen Live Activity native architecture & JS wiring", async () => {
  const appJson = JSON.parse(fs.readFileSync(path.join(MOBILE, "app.json"), "utf8"));
  const attrsSwift = fs.readFileSync(
    path.join(MOBILE, "plugins/ios-extensions/Shared/EduPiActivityAttributes.swift"),
    "utf8",
  );
  const bridgeSwift = fs.readFileSync(
    path.join(MOBILE, "plugins/ios-extensions/EduPiLiveActivity/EduPiLiveActivityBridge.swift"),
    "utf8",
  );
  const pluginSrc = fs.readFileSync(path.join(MOBILE, "plugins/withEduPiExtensions.js"), "utf8");
  const moduleSwift = fs.readFileSync(
    path.join(MOBILE, "modules/edupi-duplex-audio/ios/EduPiDuplexAudioModule.swift"),
    "utf8",
  );
  const moduleIndex = fs.readFileSync(
    path.join(MOBILE, "modules/edupi-duplex-audio/index.ts"),
    "utf8",
  );
  const chatSrc = fs.readFileSync(path.join(MOBILE, "src/app/chat.tsx"), "utf8");
  const hostSrc = fs.readFileSync(path.join(MOBILE, "src/components/GlobalWalkieTalkieHost.tsx"), "utf8");
  const workbenchSrc = fs.readFileSync(path.join(MOBILE, "src/app/(tabs)/workbench.tsx"), "utf8");

  assert.ok(Number(appJson.expo.ios.buildNumber) >= 27, `Expected buildNumber >= 27, got ${appJson.expo.ios.buildNumber}`);
  assert.equal(appJson.expo.ios.infoPlist.NSSupportsLiveActivities, true);
  assert.equal(appJson.expo.ios.infoPlist.NSSupportsLiveActivitiesFrequentUpdates, true);

  // ActivityAttributes compiled into BOTH main target and widget target (not inside CocoaPods static framework)
  assert.match(attrsSwift, /struct EduPiAiActivityAttributes: ActivityAttributes/);
  assert.match(bridgeSwift, /@objc\(EduPiLiveActivityBridge\)/);
  assert.match(bridgeSwift, /Activity<EduPiAiActivityAttributes>\.request/);
  assert.match(pluginSrc, /EduPiActivityAttributes\.swift/);
  assert.match(pluginSrc, /EduPiLiveActivityBridge\.swift/);
  assert.match(pluginSrc, /ActivityKit\.framework/);

  // Only EduPiWidget Info.plist has NSSupportsLiveActivities (NOT EduPiShare)
  const sharePlistSection = pluginSrc.slice(pluginSrc.indexOf("function buildShareInfoPlist"));
  assert.ok(!sharePlistSection.slice(0, 1500).includes("NSSupportsLiveActivities"), "EduPiShare Info.plist must not declare NSSupportsLiveActivities");

  // Native bridge + WKHTTPCookieStore
  assert.match(moduleSwift, /Function\("callLiveActivity"\)/);
  assert.match(moduleSwift, /AsyncFunction\("readWebCookies"\)/);
  assert.match(moduleSwift, /WKWebsiteDataStore\.default\(\)\.httpCookieStore/);
  assert.match(moduleIndex, /export function startOrUpdateAiLiveActivity/);
  assert.match(moduleIndex, /export function endAiLiveActivity/);
  assert.match(moduleIndex, /export async function readNativeWebCookies/);

  // JS callers drive Live Activity everywhere
  assert.match(chatSrc, /startOrUpdateAiLiveActivity/);
  assert.match(chatSrc, /endAiLiveActivity/);
  assert.match(hostSrc, /startOrUpdateAiLiveActivity/);
  assert.match(hostSrc, /endAiLiveActivity/);
  assert.match(workbenchSrc, /测试灵动岛/);
});

await test("3. 5-Widget Pro iOS Home/Lock Screen Suite + Dynamic Island Widget + Full edupi:// Deep-Link Router", async () => {
  const widgetSwift = fs.readFileSync(
    path.join(MOBILE, "plugins/ios-extensions/EduPiWidget/EduPiWidget.swift"),
    "utf8",
  );
  const layoutSrc = fs.readFileSync(path.join(MOBILE, "src/app/_layout.tsx"), "utf8");
  const homeroomSrc = fs.readFileSync(path.join(MOBILE, "src/app/(tabs)/homeroom.tsx"), "utf8");
  const homeSrc = fs.readFileSync(path.join(MOBILE, "src/app/(tabs)/index.tsx"), "utf8");
  const cacheSrc = fs.readFileSync(path.join(MOBILE, "src/utils/queryCachePersist.ts"), "utf8");

  for (const widgetName of [
    "EduPiTodayWidget",
    "EduPiQuickActionsWidget",
    "EduPiScheduleBoardWidget",
    "EduPiClassPulseWidget",
    "EduPiAiStudioWidget",
    "EduPiAiLiveActivity",
  ]) {
    assert.ok(widgetSwift.includes(`struct ${widgetName}: Widget`), `Missing widget struct: ${widgetName}`);
  }
  assert.match(widgetSwift, /ActivityConfiguration\(for: EduPiAiActivityAttributes\.self\)/);
  assert.match(widgetSwift, /DynamicIsland\s*\{/);
  assert.match(widgetSwift, /compactLeading:/);
  assert.match(widgetSwift, /compactTrailing:/);
  assert.match(widgetSwift, /edupi:\/\/zhixue/);
  assert.match(widgetSwift, /edupi:\/\/homeroom\?open=attendance/);
  assert.match(widgetSwift, /edupi:\/\/chat\?call=realtime/);

  assert.match(layoutSrc, /name="zhixue"/);
  assert.match(layoutSrc, /host === 'zhixue'/);
  assert.match(layoutSrc, /host === 'homeroom'/);
  assert.match(homeroomSrc, /routeParams\.open === 'attendance'/);
  assert.match(homeSrc, /todayClasses: widgetClasses/);
  assert.match(homeSrc, /zhixueAvgRate/);
  assert.match(cacheSrc, /export function patchEduPiWidgetSnapshot/);
});

console.log(`\nBuild 27 Contract Summary: ${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
