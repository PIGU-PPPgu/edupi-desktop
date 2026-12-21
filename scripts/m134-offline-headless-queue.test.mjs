import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  buildOfflineHeadlessJobView,
  formatOutboxItemCopyText,
  isLikelyNetworkErrorMessage,
} from "../mobile/src/utils/offlineOutboxLogic.ts";

const ROOT = path.resolve(import.meta.dirname, "..");

function readRel(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("M134: buildOfflineHeadlessJobView & formatOutboxItemCopyText handle queued headless jobs cleanly", () => {
  const createdAt = Date.parse("2026-12-19T02:25:00+08:00");
  const view = buildOfflineHeadlessJobView({
    id: "headless_job-abc123",
    createdAt,
    lastError: "Network request failed",
    payload: {
      jobKind: "compose_paper",
      title: "八年级数学专题卷（5题）",
      className: "802班",
      subject: "数学",
    },
  });

  assert.equal(view.run_id, "offline-headless_job-abc123");
  assert.equal(view.capability_id, "headless:compose_paper");
  assert.equal(view.status, "queued");
  assert.equal(view.offlineQueued, true);
  assert.equal(view.offlineOutboxId, "headless_job-abc123");
  assert.equal(view.class_name, "802班");

  const copyText = formatOutboxItemCopyText({
    kind: "headless_job",
    label: "后台直出 · 八年级数学专题卷",
    payload: {
      title: "八年级数学专题卷",
      contentMarkdown: "1. 已知 $x+y=5$...",
    },
  });
  assert.match(copyText, /【后台直出】八年级数学专题卷/);
  assert.match(copyText, /x\+y=5/);

  // Auth errors (401/403) MUST NOT be misclassified as network errors
  assert.equal(isLikelyNetworkErrorMessage({ status: 401, message: "登录已过期" }), false);
  assert.equal(isLikelyNetworkErrorMessage(new Error("Network request failed")), true);
  assert.equal(isLikelyNetworkErrorMessage({ status: 503, message: "Service Unavailable" }), true);
});

test("M134: offlineOutbox, headlessJobs, HeadlessJobsBanner & Home wire headless_job queue and reconnect replay", () => {
  const outboxSrc = readRel("mobile/src/utils/offlineOutbox.ts");
  assert.match(outboxSrc, /kind: 'headless_job'/);
  assert.match(outboxSrc, /registerHeadlessJobReplayer/);
  assert.match(outboxSrc, /listOfflineHeadlessJobsSync/);

  const jobsSrc = readRel("mobile/src/api/headlessJobs.ts");
  assert.match(jobsSrc, /registerHeadlessJobReplayer\(/);
  assert.match(jobsSrc, /isLikelyNetworkErrorMessage\(err\)/);
  assert.match(jobsSrc, /enqueueOfflineOutbox\(/);
  assert.match(jobsSrc, /subscribeOfflineOutbox/);

  const bannerSrc = readRel("mobile/src/components/HeadlessJobsBanner.tsx");
  assert.match(bannerSrc, /弱网待发/);
  assert.match(bannerSrc, /retryOfflineOutboxItem/);
  assert.match(bannerSrc, /removeOfflineOutboxItem/);

  const homeSrc = readRel("mobile/src/app/(tabs)/index.tsx");
  assert.match(homeSrc, /ev\.syncedKinds\.includes\('headless_job'\)/);
  assert.match(homeSrc, /refreshHeadlessJobs\(workspaceId\)/);

  const appJson = JSON.parse(readRel("mobile/app.json"));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 121);
});
