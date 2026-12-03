import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true, jsx: { runtime: "automatic" } });
const {
  EduPiL5ReadyInbox,
  formatL5BulletSummary,
  formatL5CostLabel,
  formatL5LearnedPreferenceLabels,
  formatSpanDurationMs,
  isSafeReadyPackDocxPath,
  resolveReadyPackDocxAction,
} = await jiti.import("./EduPiL5ReadyInbox.tsx");

function sampleInbox(overrides = {}) {
  return {
    ok: true,
    connected: true,
    mode: "deterministic",
    inFlight: false,
    lastCycleAt: "2026-12-03T04:00:00.000Z",
    pendingApprovals: [
      {
        runId: "l5-run-001",
        status: "suspended",
        createdAt: "2026-12-03T04:00:00.000Z",
        updatedAt: "2026-12-03T04:00:02.000Z",
        suspendPayload: {
          workflowNotice: "已备好高一（3）班家长会沟通提纲",
          teacherId: "teacher-lin",
          preparedCount: 1,
          interceptedCount: 2,
          readyPackDocxPath: "/tmp/l5-engine/ready-packs/家长会沟通包.docx",
          readyPackMarkdownPath: "/tmp/l5-engine/ready-packs/edupi-l5-ready-pack-r1.md",
          docxVerified: true,
          readySummary: [
            "已备好高一（3）班期中后家长会分生沟通提纲（含 3 名重点学生）",
            "已拦截 2 条低价值/周五放学前测验建议",
          ],
          studentOutlineBulletCounts: { S01: 3, S03: 3, S04: 3 },
          gvrVerified: true,
          tokenSummary: { totalCostRmb: 0.0505, totalTokens: 8200, withinBudget: true },
          external_send: false,
          fact_write: false,
        },
      },
    ],
    recentCompleted: [],
    learnedPreferences: {
      maxParentOutlineBullets: 3,
      suppressExamSuggestionsFridayAfternoon: true,
      dismissedCategories: [],
      recentFeedbackNotes: ["提纲精简到3条"],
    },
    perceptionSummary: {
      coreCalendarCount: 2,
      coreStudentCount: 4,
      externalInboxTotal: 2,
      externalBySource: { zhixue_score_alert: 1, academic_portal_notice: 1 },
      webIntelAlertsMerged: 0,
    },
    recentTraces: [
      {
        traceId: "trace-abc-001",
        spanId: "span-root-001",
        name: "workflow:edupi-l5-anticipatory-cycle",
        spanType: "workflow_run",
        status: "success",
        startedAt: "2026-12-03T04:00:00.000Z",
        endedAt: "2026-12-03T04:00:01.400Z",
      },
    ],
    external_send: false,
    fact_write: false,
    ...overrides,
  };
}

test("EduPiL5ReadyInbox hides silently when daemon is disconnected", () => {
  const htmlNull = renderToStaticMarkup(
    React.createElement(EduPiL5ReadyInbox, { open: true, inbox: null })
  );
  assert.equal(htmlNull, "");

  const htmlOffline = renderToStaticMarkup(
    React.createElement(EduPiL5ReadyInbox, {
      open: true,
      inbox: sampleInbox({ connected: false }),
    })
  );
  assert.equal(htmlOffline, "");
});

test("EduPiL5ReadyInbox renders pending card, learned prefs, perception badge, and Trace toggle", () => {
  const html = renderToStaticMarkup(
    React.createElement(EduPiL5ReadyInbox, { open: true, inbox: sampleInbox() })
  );
  assert.match(html, /已为你备好（L5）/);
  assert.match(html, /待确认 1/);
  assert.match(html, /外部感知 2/);
  assert.match(html, /要点 ≤ 3 条/);
  assert.match(html, /周五下午免推测验/);
  assert.match(html, /已备好高一（3）班期中后家长会分生沟通提纲/);
  assert.match(html, /拦截 2 条噪音/);
  assert.match(html, /防串档已核验/);
  assert.match(html, /提纲 3\/3\/3 条/);
  assert.match(html, /¥0\.0505/);
  assert.match(html, /家长会沟通包\.docx/);
  assert.match(html, />预览成品</);
  assert.match(html, /下载 Word/);
  assert.match(html, />采纳</);
  assert.match(html, />修改意见</);
  assert.match(html, />忽略</);
  assert.match(html, /Trace \(1\)/);
});

test("EduPiL5ReadyInbox renders idle state when connected with zero pending approvals", () => {
  const html = renderToStaticMarkup(
    React.createElement(EduPiL5ReadyInbox, {
      open: true,
      inbox: sampleInbox({
        pendingApprovals: [],
        recentCompleted: [
          {
            runId: "done-1",
            status: "success",
            createdAt: "2026-12-03T04:00:00.000Z",
            updatedAt: "2026-12-03T04:01:00.000Z",
            output: { preparedCount: 1, interceptedCount: 2 },
          },
        ],
      }),
    })
  );
  assert.match(html, /已处理最近备货（准备 1 项 · 拦截 2 条）/);
  assert.doesNotMatch(html, /待确认 /);
});

test("L5 display helpers format preferences, costs, bullets, and durations cleanly", () => {
  assert.deepEqual(
    formatL5LearnedPreferenceLabels({
      maxParentOutlineBullets: 3,
      suppressExamSuggestionsFridayAfternoon: true,
      dismissedCategories: ["exam_prep"],
      recentFeedbackNotes: [],
    }),
    ["要点 ≤ 3 条", "周五下午免推测验", "已忽略 exam_prep"]
  );
  assert.equal(formatL5CostLabel({ totalCostRmb: 0 }), null);
  assert.equal(formatL5CostLabel({ totalCostRmb: 0.0505 }), "¥0.0505");
  assert.equal(formatL5BulletSummary({ S01: 5, S03: 5, S04: 5 }), "提纲 5/5/5 条");
  assert.equal(
    formatSpanDurationMs("2026-12-03T04:00:00.000Z", "2026-12-03T04:00:00.350Z"),
    "350ms"
  );
  assert.equal(
    formatSpanDurationMs("2026-12-03T04:00:00.000Z", "2026-12-03T04:00:02.500Z"),
    "2.5s"
  );
});

test("isSafeReadyPackDocxPath strictly restricts native open_path to ready-packs .docx artifacts", () => {
  assert.equal(
    isSafeReadyPackDocxPath("/Users/teacher/state/l5-engine/ready-packs/家长会沟通包.docx"),
    true
  );
  assert.equal(
    isSafeReadyPackDocxPath("C:\\Users\\teacher\\l5-engine\\ready-packs\\pack-1.docx"),
    true
  );
  assert.equal(isSafeReadyPackDocxPath("/Applications/Calculator.app"), false);
  assert.equal(isSafeReadyPackDocxPath("/tmp/ready-packs/evil.command"), false);
  assert.equal(isSafeReadyPackDocxPath("/tmp/other-dir/pack.docx"), false);
  assert.equal(isSafeReadyPackDocxPath("/tmp/ready-packs/../escape.docx"), false);
  assert.equal(isSafeReadyPackDocxPath("relative/ready-packs/pack.docx"), false);
  assert.equal(isSafeReadyPackDocxPath("/tmp/ready-packs/pack.docx\0.txt"), false);

  // Desktop external-daemon basename falls back to authenticated download while unsafe paths stay rejected
  assert.deepEqual(
    resolveReadyPackDocxAction("/Users/teacher/state/l5-engine/ready-packs/家长会沟通包.docx", true),
    {
      mode: "native_open",
      path: "/Users/teacher/state/l5-engine/ready-packs/家长会沟通包.docx",
      fileName: "家长会沟通包.docx",
    }
  );
  assert.deepEqual(resolveReadyPackDocxAction("家长会沟通包.docx", true), {
    mode: "authenticated_download",
    fileName: "家长会沟通包.docx",
  });
  assert.deepEqual(resolveReadyPackDocxAction("家长会沟通包.docx", false), {
    mode: "authenticated_download",
    fileName: "家长会沟通包.docx",
  });
  assert.deepEqual(resolveReadyPackDocxAction("/tmp/other-dir/pack.docx", true), {
    mode: "reject",
  });
  assert.deepEqual(resolveReadyPackDocxAction("../escape.docx", true), {
    mode: "reject",
  });
});
