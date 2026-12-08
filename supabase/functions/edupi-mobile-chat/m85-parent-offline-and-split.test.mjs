import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { buildParentTalkBrief } from "./parent-talk-brief.ts";
import {
  classifyOutboxReplayFailure,
  filterOutboxByWorkspace,
  isLikelyNetworkErrorMessage,
  OUTBOX_MAX_ITEMS,
  upsertOutboxItem,
} from "../../../mobile/src/utils/offlineOutboxLogic.ts";

const __dirname = path.dirname(new URL(import.meta.url).pathname);

test("M85-A buildParentTalkBrief aggregates 30d strengths, concerns, points, duty, zhixue weak points, and prior talks", () => {
  const brief = buildParentTalkBrief({
    nowIso: "2026-12-09",
    windowDays: 30,
    student: {
      student_id: "stu-1",
      name: "林子涵",
      class_name: "703班",
    },
    events: [
      {
        event_id: "ev-1",
        kind: "interaction",
        student_ids: ["stu-1"],
        student_labels: ["林子涵"],
        class_name: "703班",
        topic: "课堂表现",
        summary: "主动上台讲解几何辅助线思路清晰，获得全班表扬",
        observed_on: "2026-12-05",
      },
      {
        event_id: "ev-2",
        kind: "learning",
        student_ids: ["stu-1"],
        student_labels: ["林子涵"],
        class_name: "703班",
        topic: "作业",
        summary: "连续两次未交计算订正本",
        observed_on: "2026-12-07",
      },
      {
        event_id: "ev-3",
        kind: "interaction",
        student_ids: ["stu-1"],
        student_labels: ["林子涵"],
        class_name: "703班",
        topic: "考勤",
        summary: "发烧请假一天",
        observed_on: "2026-12-02",
      },
      {
        event_id: "ev-4",
        kind: "interaction",
        student_ids: ["stu-1"],
        student_labels: ["林子涵"],
        class_name: "703班",
        topic: "家校沟通",
        summary: "上次家长同意晚间先完成口算再读课外书",
        observed_on: "2026-11-20",
      },
      {
        // Different class same-name student must NOT leak into 703班 brief
        event_id: "ev-other-class",
        kind: "learning",
        student_ids: ["stu-other"],
        student_labels: ["林子涵"],
        class_name: "704班",
        topic: "纪律",
        summary: "704班同名同学扰乱纪律",
        observed_on: "2026-12-08",
      },
    ],
    studios: [
      {
        class_name: "703班",
        kind: "points",
        state_json: {
          logs: [
            { date: "2026-12-06", delta: 3, target: "林子涵", reason: "小组展示优秀" },
            { date: "2026-12-07", delta: -1, target: "林子涵", reason: "漏带练习册" },
            { date: "2026-12-07", delta: -5, kind: "redeem", target: "林子涵", reason: "兑换书签" },
            { date: "2026-12-07", delta: -2, undone: true, target: "林子涵", reason: "误操作已撤" },
          ],
        },
      },
      {
        class_name: "703班",
        kind: "duty",
        state_json: {
          slots: [
            { date: "2026-12-03", unit: "第一组", members: ["林子涵", "陈浩"] },
            { date: "2026-12-08", unit: "第一组", members: ["林子涵", "陈浩"] },
          ],
        },
      },
    ],
    zhixueSnapshots: [
      {
        class_name: "703班",
        subject_name: "数学",
        month: "2026-11",
        students_json: [
          {
            name: "林子涵",
            scoreRate: 66,
            weakPoints: [{ title: "有理数混合运算符号" }],
          },
        ],
      },
    ],
  });

  assert.equal(brief.ok, true);
  assert.equal(brief.external_send, false);
  assert.equal(brief.student_name, "林子涵");
  assert.equal(brief.metrics.positive_count, 1);
  assert.equal(brief.metrics.concern_count, 1);
  assert.equal(brief.metrics.leave_count, 1);
  // Points must exclude redeem (-5) and undone (-2): +3 - 1 = +2
  assert.equal(brief.metrics.points_net, 2);
  assert.equal(brief.metrics.points_plus, 3);
  assert.equal(brief.metrics.points_minus, 1);
  assert.equal(brief.metrics.duty_count, 2);
  assert.equal(brief.metrics.prior_parent_talks, 1);
  assert.equal(brief.suggested_followup_date, "2026-12-16");
  assert.equal(brief.outline.length, 3);
  assert.equal(brief.drafts.length, 2);
  assert.equal(brief.drafts[0].kind, "invite");
  assert.equal(brief.drafts[1].kind, "summary");
  assert.ok(brief.weak_points.some((w) => w.includes("有理数混合运算符号")));
  // Cross-class same-name event must NOT appear anywhere
  assert.equal(
    JSON.stringify(brief).includes("704班同名同学"),
    false,
    "cross-class same-name event must not leak",
  );
});

test("M85-A buildParentTalkBrief handles student with zero records gracefully", () => {
  const brief = buildParentTalkBrief({
    nowIso: "2026-12-09",
    windowDays: 30,
    student: { student_id: "stu-empty", name: "周明", class_name: "703班" },
    events: [],
    studios: [],
    zhixueSnapshots: [],
  });
  assert.equal(brief.ok, true);
  assert.equal(brief.external_send, false);
  assert.equal(brief.outline.length, 3);
  assert.ok(brief.outline[0].bullets.length > 0);
  assert.ok(brief.drafts[0].body.includes("周明家长您好"));
});

test("M85-B offlineOutboxLogic dedupes by id, enforces max cap, isolates workspaces, and classifies retry errors", () => {
  assert.equal(OUTBOX_MAX_ITEMS, 60);

  let queue = [];
  queue = upsertOutboxItem(queue, { id: "k1", workspaceId: "ws-a" }, 3);
  queue = upsertOutboxItem(queue, { id: "k1", workspaceId: "ws-a" }, 3);
  assert.equal(queue.length, 1, "duplicate id must not double-enqueue");

  queue = upsertOutboxItem(queue, { id: "k2", workspaceId: "ws-b" }, 3);
  queue = upsertOutboxItem(queue, { id: "k3", workspaceId: "ws-a" }, 3);
  queue = upsertOutboxItem(queue, { id: "k4", workspaceId: "ws-a" }, 3);
  assert.equal(queue.length, 3, "queue must cap at maxItems");
  assert.deepEqual(
    queue.map((x) => x.id),
    ["k2", "k3", "k4"],
    "oldest item drops when exceeding cap",
  );

  const wsA = filterOutboxByWorkspace(queue, "ws-a");
  assert.deepEqual(
    wsA.map((x) => x.id),
    ["k3", "k4"],
  );
  assert.deepEqual(filterOutboxByWorkspace(queue, null), []);

  // Network/timeout/503/504 keep retrying; 400/403/404/422 drop immediately so queue never wedges
  assert.equal(isLikelyNetworkErrorMessage(new Error("TypeError: Network request failed")), true);
  assert.equal(isLikelyNetworkErrorMessage({ status: 504, message: "请求超时" }), true);
  assert.equal(isLikelyNetworkErrorMessage({ status: 400, message: "invalid_request" }), false);

  assert.equal(classifyOutboxReplayFailure(new Error("Network request failed"), 5), "keep_retry");
  assert.equal(classifyOutboxReplayFailure({ status: 503, message: "bad gateway" }, 4), "keep_retry");
  assert.equal(classifyOutboxReplayFailure({ status: 400, message: "bad request" }, 0), "drop_permanent");
  assert.equal(classifyOutboxReplayFailure({ status: 403, message: "forbidden" }, 0), "drop_permanent");
  assert.equal(classifyOutboxReplayFailure({ status: 422, message: "unprocessable" }, 0), "drop_permanent");
  assert.equal(classifyOutboxReplayFailure({ status: 500, message: "server error" }, 0), "keep_retry");
  assert.equal(classifyOutboxReplayFailure({ status: 500, message: "server error" }, 2), "drop_permanent");
});

test("M85-C structural sentinel: index.ts split into 5 domain route modules and health script queries zero secrets", () => {
  const idxSrc = fs.readFileSync(path.join(__dirname, "index.ts"), "utf8");
  const idxLineCount = idxSrc.split("\n").length;
  assert.ok(
    idxLineCount < 10_200,
    `expected index.ts to shrink below 10,200 lines after M85-C split, got ${idxLineCount}`,
  );

  const routeFiles = [
    ["routes-connectors-mcp.ts", "handleConnectorsMcpPost"],
    ["routes-zhixue-qb.ts", "handleZhixueQbPost"],
    ["routes-l5-desk.ts", "handleL5DeskPost"],
    ["routes-classroom-studios.ts", "handleClassroomStudiosPost"],
    ["routes-homeroom-ops.ts", "handleHomeroomOpsPost"],
  ];
  for (const [fname, handler] of routeFiles) {
    const fullPath = path.join(__dirname, fname);
    assert.equal(fs.existsSync(fullPath), true, `missing split route file ${fname}`);
    assert.ok(idxSrc.includes(handler), `index.ts must delegate to ${handler}`);
  }

  const homeroomSrc = fs.readFileSync(path.join(__dirname, "routes-homeroom-ops.ts"), "utf8");
  assert.ok(homeroomSrc.includes('mode === "student_parent_brief"'));
  assert.ok(homeroomSrc.includes('action === "parent_talk_log"'));

  // Health script SQL block must never query secret columns (credentials_json, headers_json, tokens, api_key)
  const healthPath = path.resolve(__dirname, "../../../scripts/edupi-workclaw-health.py");
  const healthSrc = fs.readFileSync(healthPath, "utf8");
  const shMatch = healthSrc.match(/REMOTE_HEALTH_SH\s*=\s*r"""([\s\S]*?)"""/);
  assert.ok(shMatch, "health script must define REMOTE_HEALTH_SH");
  const sqlBlock = shMatch[1];
  for (const forbidden of ["credentials_json", "headers_json", "access_token", "api_key", "password"]) {
    assert.equal(sqlBlock.includes(forbidden), false, `health SQL must never query ${forbidden}`);
  }
});
