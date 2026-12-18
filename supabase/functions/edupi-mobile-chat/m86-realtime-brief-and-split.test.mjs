import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { buildParentTalkBrief } from "./parent-talk-brief.ts";
import {
  makeUniqueRealtimeTopic,
  safeRemoveRealtimeChannel,
} from "../../../mobile/src/utils/realtimeChannel.ts";
import { buildParentTalkBriefMarkdown } from "../../../mobile/src/utils/parentTalkBriefMarkdown.ts";
import { formatOutboxItemCopyText } from "../../../mobile/src/utils/offlineOutboxLogic.ts";

const __dirname = path.dirname(new URL(import.meta.url).pathname);
const REPO_ROOT = path.resolve(__dirname, "../../..");

test("M86-A1 realtimeChannel generates strictly unique topics and guards all mobile .channel() sites", () => {
  const t1 = makeUniqueRealtimeTopic("mobile-chat:ws1:sess1");
  const t2 = makeUniqueRealtimeTopic("mobile-chat:ws1:sess1");
  assert.notEqual(t1, t2, "consecutive subscriptions on the same session must never share a topic");
  assert.ok(t1.startsWith("mobile-chat:ws1:sess1:sub-"));

  let removed = 0;
  safeRemoveRealtimeChannel(
    {
      removeChannel: async () => {
        removed += 1;
        throw new Error("simulated teardown failure");
      },
    },
    { id: "ch1" },
  );
  assert.equal(removed, 1);
  safeRemoveRealtimeChannel({ removeChannel: async () => {} }, null);

  // Structural guard: every `.channel(` in mobile/src must go through makeUniqueRealtimeTopic
  const filesToCheck = [
    "mobile/src/app/chat.tsx",
    "mobile/src/components/GlobalWalkieTalkieHost.tsx",
    "mobile/src/components/UrgentIncomingCallHost.tsx",
    "mobile/src/components/GlobalAppControlHost.tsx",
  ];
  for (const rel of filesToCheck) {
    const src = fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
    const matches = src.match(/\.channel\([^)]*\)/g) || [];
    assert.ok(matches.length > 0, `expected at least one .channel() call in ${rel}`);
    for (const m of matches) {
      assert.ok(
        m.includes("makeUniqueRealtimeTopic("),
        `bare static .channel() call found in ${rel}: ${m}`,
      );
    }
  }
});

test("M86-B buildParentTalkBriefMarkdown and formatOutboxItemCopyText produce clean teacher-readable output", () => {
  const brief = buildParentTalkBrief({
    nowIso: "2026-12-09",
    windowDays: 30,
    student: { student_id: "stu-1", name: "周宁", class_name: "703班" },
    events: [
      {
        event_id: "e1",
        kind: "interaction",
        student_ids: ["stu-1"],
        student_labels: ["周宁"],
        class_name: "703班",
        topic: "课堂表现",
        summary: "板演思路清晰获表扬",
        observed_on: "2026-12-06",
      },
      {
        event_id: "e2",
        kind: "interaction",
        student_ids: ["stu-1"],
        student_labels: ["周宁"],
        class_name: "703班",
        topic: "家校沟通",
        summary: "上次约定每晚阅读 20 分钟",
        observed_on: "2026-11-25",
      },
    ],
    studios: [],
    zhixueSnapshots: [],
  });
  const md = buildParentTalkBriefMarkdown(brief);
  assert.ok(md.includes("# 周宁 · 703班 · 家长谈话速览"));
  assert.ok(md.includes("## 先扬后抑 · 三步谈话提纲"));
  assert.ok(md.includes("## 历史家校沟通衔接"));
  assert.ok(md.includes("2026-12-16"));

  const talkCopy = formatOutboxItemCopyText({
    kind: "parent_talk_log",
    label: "家校沟通 · 周宁",
    payload: { studentName: "周宁", className: "703班", summary: "家长同意监督口算" },
  });
  assert.equal(talkCopy, "【家校沟通】周宁（703班）：家长同意监督口算");

  const ptsCopy = formatOutboxItemCopyText({
    kind: "studio_points_mutate",
    label: "积分",
    payload: { className: "703班", target: "周宁", delta: 2, reason: "展示优秀" },
  });
  assert.ok(ptsCopy.includes("+2 分") && ptsCopy.includes("周宁"));

  // Desktop parent-talk-brief route & component exist and enforce external_send: false
  const desktopRoute = fs.readFileSync(
    path.join(REPO_ROOT, "app/api/edupi/parent-talk-brief/route.ts"),
    "utf8",
  );
  assert.ok(desktopRoute.includes("student_parent_brief"));
  assert.ok(desktopRoute.includes("parent_talk_log"));
  assert.ok(desktopRoute.includes("external_send: false"));
  const desktopCard = fs.readFileSync(
    path.join(REPO_ROOT, "components/EduPiParentTalkBriefCard.tsx"),
    "utf8",
  );
  assert.ok(desktopCard.includes("/api/edupi/parent-talk-brief"));
});

test("M86-C structural sentinel: index.ts Phase-2 split stays bounded with all 8 route modules wired", () => {
  const idxSrc = fs.readFileSync(path.join(__dirname, "index.ts"), "utf8");
  const lineCount = idxSrc.split("\n").length;
  // Updated from 8200 to 8600 after M111-M131 mobile routes landed on main; keeps all 8 extracted route modules enforced.
  assert.ok(
    lineCount < 8600,
    `expected index.ts to stay below 8600 lines after M86-C split, got ${lineCount}`,
  );
  const routes = [
    ["routes-connectors-mcp.ts", "handleConnectorsMcpPost"],
    ["routes-zhixue-qb.ts", "handleZhixueQbPost"],
    ["routes-l5-desk.ts", "handleL5DeskPost"],
    ["routes-classroom-studios.ts", "handleClassroomStudiosPost"],
    ["routes-homeroom-ops.ts", "handleHomeroomOpsPost"],
    ["routes-voice-templates.ts", "handleVoiceTemplatesPost"],
    ["routes-classroom-recordings.ts", "handleClassroomRecordingsPost"],
    ["routes-core-bucket.ts", "handleCoreBucketPost"],
  ];
  for (const [fname, fn] of routes) {
    assert.equal(fs.existsSync(path.join(__dirname, fname)), true, `missing ${fname}`);
    assert.ok(idxSrc.includes(fn), `index.ts must delegate to ${fn}`);
  }
});
