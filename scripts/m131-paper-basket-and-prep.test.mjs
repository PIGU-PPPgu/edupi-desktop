import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  MAX_BASKET_AGE_MS,
  MAX_BASKET_ITEMS,
  parseQuestionBasket,
  serializeQuestionBasket,
} from "../mobile/src/utils/questionBasketCore.ts";

const ROOT = path.resolve(import.meta.dirname, "..");

function readRel(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("M131: questionBasketCore round-trips per-workspace basket, isolates workspaces, respects TTL & caps at 40", () => {
  const nowMs = Date.parse("2026-12-18T10:00:00+08:00");
  const items = {};
  const ids = [];
  for (let i = 1; i <= 45; i += 1) {
    const id = `q-${i}`;
    ids.push(id);
    items[id] = {
      id,
      index: i,
      stem: `第 ${i} 题：解方程 ${i}x + 1 = 0`,
      answer: `x = -1/${i}`,
      difficulty: "中档",
      question_type: "解答题",
    };
  }
  // Include duplicates & missing IDs
  const raw = serializeQuestionBasket({
    workspaceId: "ws-alpha",
    selectedIds: ["q-1", "q-1", "missing-id", ...ids],
    basketById: items,
    includeAnswers: false,
    pageLayout: "a3_two_col",
    nowMs,
  });

  // 1) Round-trip succeeds for same workspace & enforces MAX_BASKET_ITEMS
  const restored = parseQuestionBasket(raw, "ws-alpha", nowMs + 60_000);
  assert.ok(restored);
  assert.equal(restored.selectedIds.length, MAX_BASKET_ITEMS);
  assert.equal(restored.includeAnswers, false);
  assert.equal(restored.pageLayout, "a3_two_col");
  assert.equal(restored.basketById["q-1"].stem, "第 1 题：解方程 1x + 1 = 0");

  // 2) Cross-workspace isolation rejects reading ws-alpha basket from ws-beta
  assert.equal(parseQuestionBasket(raw, "ws-beta", nowMs + 60_000), null);

  // 3) Stale basket (> 7 days) expires cleanly
  assert.equal(parseQuestionBasket(raw, "ws-alpha", nowMs + MAX_BASKET_AGE_MS + 1000), null);

  // 4) Malformed JSON returns null safely
  assert.equal(parseQuestionBasket("{bad-json", "ws-alpha", nowMs), null);
});

test("M131: question-bank persists basket + exposes student/teacher and A4/A3 print toggles", () => {
  const src = readRel("mobile/src/app/question-bank.tsx");
  assert.match(src, /loadPersistedQuestionBasketSync/);
  assert.match(src, /savePersistedQuestionBasket/);
  assert.match(src, /answerKey:\s*includeAnswers \? answerKey : ''/);
  assert.match(src, /pageLayout,/);
  assert.match(src, /学生版 · 不含答案/);
  assert.match(src, /A3 双栏卷/);
});

test("M131: schedule.tsx & RecordingHomeworkSyncCard trigger headless background jobs without chat detour", () => {
  const schedSrc = readRel("mobile/src/app/schedule.tsx");
  assert.match(schedSrc, /<HeadlessJobsBanner workspaceId=\{workspaceId\} \/>/);
  assert.match(schedSrc, /triggerHeadlessJob\(/);
  assert.match(schedSrc, /jobKind:\s*'lecture_plan'/);

  const cardSrc = readRel("mobile/src/components/RecordingHomeworkSyncCard.tsx");
  const warmupHits = cardSrc.match(/jobKind:\s*'warmup_pdf'/g) || [];
  assert.ok(warmupHits.length >= 2, "both collapsed and expanded quiz triggers must use headless warmup_pdf");

  const appJson = JSON.parse(readRel("mobile/app.json"));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 118);
});
