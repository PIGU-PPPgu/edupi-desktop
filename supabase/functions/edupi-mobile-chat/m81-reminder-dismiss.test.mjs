import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  appendUniqueStrings,
  buildL5BriefHeadline,
  extractDismissedBriefState,
  extractTimelineSignalId,
  isHandledDeliverableStatus,
  isHandledSignalStatus,
  mergePreservedDeliverablesForBuild,
  reconcileL5BriefView,
  resolveLegacyAlertSignalId,
  stableBriefHash,
} from "./l5-brief-filters.ts";

test("submitted and skipped deliverables are both treated as handled", () => {
  assert.equal(isHandledDeliverableStatus("submitted"), true);
  assert.equal(isHandledDeliverableStatus("skipped"), true);
  assert.equal(isHandledDeliverableStatus("ready"), false);
  assert.equal(isHandledDeliverableStatus("downloaded"), false);
  assert.equal(isHandledDeliverableStatus("tweaking"), false);

  assert.equal(isHandledSignalStatus("done"), true);
  assert.equal(isHandledSignalStatus("dismissed"), true);
  assert.equal(isHandledSignalStatus("pending"), false);
  assert.equal(isHandledSignalStatus("ready"), false);
});

test("reconcileL5BriefView reproduces 2026-12-06 bug and fixes headline, submitted items, alerts, and deadline pills", () => {
  const sigSkipped = "sig_f5f874d7e9825048";
  const sigSubmitted = "sig_7d730428ea68938a";
  const sigLegacyAlert = "sig_deadbeef12345678";
  const sigOpen = "sig_open999999999999";

  const legacyAlertId = `l5alert-${stableBriefHash(`sig:${sigLegacyAlert}`)}`;
  const openAlertId = `l5alert-${stableBriefHash(`sig:${sigOpen}`)}`;

  const view = reconcileL5BriefView({
    rawDeliverables: [
      { item_id: "i1", dedupe_key: `sig:${sigSkipped}`, signal_id: sigSkipped, status: "skipped" },
      { item_id: "i2", dedupe_key: `sig:${sigSubmitted}`, signal_id: sigSubmitted, status: "submitted" },
    ],
    rawAlerts: [
      // Legacy alert with signal_id=null whose underlying signal was dismissed
      { id: legacyAlertId, signal_id: null, source_kind: "desktop_folder", title: "旧文件提醒" },
      // Explicitly dismissed alert (e.g. zhixue/timetable without signal_id)
      { id: "l5alert-zx-abc", signal_id: null, source_kind: "zhixue", title: "易错点" },
      // Still-open alert
      { id: openAlertId, signal_id: sigOpen, dedupe_key: `sig:${sigOpen}`, source_kind: "dingtalk", title: "未处理通知" },
    ],
    rawTimeline: [
      { id: "tt-1-2-703", kind: "class", source_kind: "timetable" },
      { id: `sig-tl-${sigSubmitted}`, kind: "deadline", source_kind: "desktop_folder" },
      { id: "sig-tl-dismissed_tl", kind: "deadline", source_kind: "dingtalk" },
    ],
    rawSources: {
      timetable_today_slots: 1,
      dingtalk_signals: 10,
      desktop_folder_signals: 7,
      dismissed_alert_ids: ["l5alert-zx-abc"],
      dismissed_timeline_ids: ["sig-tl-dismissed_tl"],
    },
    handledSignalIds: new Set([sigLegacyAlert]),
    activeSignals: [
      { signal_id: sigOpen, source_kind: "dingtalk", status: "pending" },
      { signal_id: sigSubmitted, source_kind: "desktop_folder", status: "done" },
    ],
  });

  assert.equal(view.visibleDeliverables.length, 0);
  assert.deepEqual(view.visibleAlerts.map((a) => a.id), [openAlertId]);
  assert.deepEqual(view.visibleTimeline.map((t) => t.id), ["tt-1-2-703"]);
  assert.equal(view.headline, "1 节课");
  assert.equal(view.dingtalkSignalsCount, 1);
  assert.equal(view.desktopFolderSignalsCount, 0);
});

test("reconcileL5BriefView returns 今日无待交 when all items and classes are empty", () => {
  assert.equal(
    buildL5BriefHeadline({ classCount: 0, urgentCount: 0, activeDeliverableCount: 0 }),
    "今日无待交",
  );
  const view = reconcileL5BriefView({
    rawDeliverables: [
      { item_id: "a", signal_id: "s1", status: "skipped" },
      { item_id: "b", signal_id: "s2", status: "submitted" },
      { item_id: "c", signal_id: "s3", status: "skipped" },
    ],
    rawAlerts: [],
    rawTimeline: [{ id: "sig-tl-s1", kind: "deadline" }],
    rawSources: { timetable_today_slots: 0 },
  });
  assert.equal(view.headline, "今日无待交");
  assert.equal(view.visibleDeliverables.length, 0);
  assert.equal(view.visibleTimeline.length, 0);
});

test("resolveLegacyAlertSignalId matches pre-M81 alerts with null signal_id deterministically", () => {
  const sid = "sig_0c0444b8c61d4a96";
  const alertId = `l5alert-${stableBriefHash(`sig:${sid}`)}`;
  assert.equal(
    resolveLegacyAlertSignalId(alertId, [{ signal_id: "sig_other" }, { signal_id: sid }]),
    sid,
  );
  assert.equal(resolveLegacyAlertSignalId("l5alert-zx-none", [{ signal_id: sid }]), null);
  assert.equal(extractTimelineSignalId(`sig-tl-${sid}`), sid);
  assert.equal(extractTimelineSignalId("tt-1-2-703"), null);
});

test("mergePreservedDeliverablesForBuild preserves handled items even on forceRebuild=true", () => {
  const list = [
    { item_id: "1", dedupe_key: "sig:s1", signal_id: "s1", status: "ready" },
    { item_id: "2", dedupe_key: "sig:s2", signal_id: "s2", status: "submitted" },
    { item_id: "3", dedupe_key: "sig:s3", signal_id: "s3", status: "skipped" },
    { item_id: "4", dedupe_key: "sig:s4", signal_id: "s4", status: "ready" },
  ];
  const onForce = mergePreservedDeliverablesForBuild({
    existingDeliverables: list,
    forceRebuild: true,
    handledSignalIds: new Set(["s4"]),
  });
  assert.deepEqual(onForce.map((d) => d.item_id), ["2", "3", "4"]);

  const onNormal = mergePreservedDeliverablesForBuild({
    existingDeliverables: list,
    forceRebuild: false,
    handledSignalIds: new Set(["s4"]),
  });
  assert.equal(onNormal.find((d) => d.item_id === "4")?.status, "skipped");
  assert.equal(onNormal.find((d) => d.item_id === "1")?.status, "ready");
});

test("extractDismissedBriefState and appendUniqueStrings deduplicate and cap safely", () => {
  const state = extractDismissedBriefState({
    dismissed_alert_ids: ["a1", "a1", "", "a2"],
    dismissed_timeline_ids: ["t1"],
    dismissed_dedupe_keys: ["sig:1"],
  });
  assert.deepEqual(state.dismissedAlertIds, ["a1", "a2"]);
  const next = appendUniqueStrings(state.dismissedAlertIds, ["a3", "a1", null, undefined], 3);
  assert.deepEqual(next, ["a3", "a1", "a2"]);
});

test("structural guards: feeder desk hash excludes mtime and ON CONFLICT preserves done/dismissed", () => {
  const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
  const feederSrc = fs.readFileSync(path.join(repoRoot, "scripts/edupi-local-perception-feeder.py"), "utf8");
  assert.doesNotMatch(feederSrc, /entry\.name\}:\{int\(mtime\)\}:\{st\.st_size\}/);
  assert.match(feederSrc, /WHERE edupi\.l5_signal_inbox\.status NOT IN \('done', 'dismissed'\)/);

  const bridgeSrc = fs.readFileSync(path.join(repoRoot, "lib/edupi-l5-bridge.ts"), "utf8");
  assert.doesNotMatch(bridgeSrc, /\.update\(`\$\{full\}:\$\{Math\.floor\(st\.mtimeMs \/ 1000\)\}`\)/);
});
