import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  HEADLESS_STALE_TIMEOUT_MS,
  buildRetryHeadlessJobPayload,
  isHeadlessJobStale,
} from "../supabase/functions/edupi-mobile-chat/event-bus.ts";

const ROOT = path.resolve(import.meta.dirname, "..");

function readRel(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("M132: isHeadlessJobStale detects >10m hung queued/running jobs while ignoring fresh or completed ones", () => {
  const nowMs = Date.parse("2026-12-19T02:30:00+08:00");
  assert.equal(
    isHeadlessJobStale(
      { status: "running", updated_at: new Date(nowMs - HEADLESS_STALE_TIMEOUT_MS - 5000).toISOString() },
      nowMs,
    ),
    true,
  );
  assert.equal(
    isHeadlessJobStale(
      { status: "queued", started_at: new Date(nowMs - HEADLESS_STALE_TIMEOUT_MS - 1000).toISOString() },
      nowMs,
    ),
    true,
  );
  assert.equal(
    isHeadlessJobStale(
      { status: "running", updated_at: new Date(nowMs - 120_000).toISOString() },
      nowMs,
    ),
    false,
  );
  assert.equal(
    isHeadlessJobStale(
      { status: "completed", updated_at: new Date(nowMs - HEADLESS_STALE_TIMEOUT_MS * 3).toISOString() },
      nowMs,
    ),
    false,
  );
});

test("M132: buildRetryHeadlessJobPayload preserves exact artifact markdown/answerKey for deterministic PDF<->Word conversion", () => {
  const payload = buildRetryHeadlessJobPayload({
    existingRow: {
      run_id: "hl-old123",
      capability_id: "headless:compose_paper",
      title: "八年级数学专题卷",
      class_name: "802班",
      subject: "数学",
      input_json: {
        job_kind: "compose_paper",
        requested_format: "latex_pdf",
        include_exam_header: true,
        page_layout: "a3_two_col",
        prompt: "原始组卷指令",
      },
    },
    artifactContent: "1. 已知 $x+y=5$，求 $2x+2y$。",
    artifactAnswerKey: "1. 解：$2(x+y)=10$。",
    targetFormat: "word_docx",
  });

  assert.equal(payload.job_kind, "compose_paper");
  assert.equal(payload.format, "word_docx");
  assert.equal(payload.page_layout, "a3_two_col");
  assert.equal(payload.include_exam_header, true);
  assert.equal(payload.content_markdown, "1. 已知 $x+y=5$，求 $2x+2y$。");
  assert.equal(payload.answer_key, "1. 解：$2(x+y)=10$。");
  assert.equal(payload.retried_from_run_id, "hl-old123");
});

test("M132: cloud index.ts and mobile UI wire headless_job_retry, HeadlessJobsBanner retry/convert & Cloud Space headless tab", () => {
  const indexSrc = readRel("supabase/functions/edupi-mobile-chat/index.ts");
  assert.match(indexSrc, /action === "headless_job_retry"/);
  assert.match(indexSrc, /retryOrConvertHeadlessJob/);

  const bannerSrc = readRel("mobile/src/components/HeadlessJobsBanner.tsx");
  assert.match(bannerSrc, /重新生成/);
  assert.match(bannerSrc, /转 Word/);
  assert.match(bannerSrc, /转 PDF/);

  const spaceSrc = readRel("mobile/src/app/cloud-space.tsx");
  assert.match(spaceSrc, /key: 'headless', label: '后台成稿'/);
  assert.match(spaceSrc, /filteredHeadlessJobs/);
  assert.match(spaceSrc, /retryOrConvertHeadlessJob/);

  const appJson = JSON.parse(readRel("mobile/app.json"));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 119);
});
