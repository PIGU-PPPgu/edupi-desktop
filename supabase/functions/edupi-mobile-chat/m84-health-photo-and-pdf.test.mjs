import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  buildSourceHealthSummary,
  isoWeekKeyFromDate,
} from "./source-health.ts";
import {
  normalizePhotoOcrToIntakeText,
  parseBatchHomeroomIntake,
} from "./batch-intake.ts";
import {
  CORE_V2_ARCHITECTURE,
  PINNED_CORE_COMMIT,
} from "./core-catalog.ts";
import { isValidG2FollowupSubject } from "./core-parity.ts";
import { buildCommentsClassPrintHtml } from "../../../mobile/src/utils/commentsPrintHtml.ts";

test("M84-A: isoWeekKeyFromDate returns deterministic ISO-8601 week key", () => {
  assert.equal(isoWeekKeyFromDate("2026-12-08"), "2026-W50");
  assert.equal(isoWeekKeyFromDate("2026-12-07T16:00:00Z"), "2026-W50"); // 2026-12-08 00:00 CST
  assert.equal(isoWeekKeyFromDate("2026-12-06"), "2026-W49");
});

test("M84-A: buildSourceHealthSummary flags local zhixue needs_login and clears immediately after mobile QR login", () => {
  // Case 1: local zhixue_sync_state expired after last cloud sync
  const expired = buildSourceHealthSummary({
    nowIso: "2026-12-08T15:00:00Z",
    connectors: [
      {
        connector_id: "zhixue",
        enabled: true,
        last_status: "ok",
        last_tested_at: "2026-12-03T04:14:00Z",
        has_credentials: true,
      },
      {
        connector_id: "jyeoo",
        enabled: true,
        last_status: "ok",
        last_tested_at: "2026-12-07T14:39:00Z",
        has_credentials: true,
      },
      {
        connector_id: "21cnjy",
        enabled: true,
        last_status: "ok",
        last_tested_at: "2026-12-02T07:49:00Z",
        has_credentials: true,
      },
      {
        connector_id: "local_perception_feeder",
        enabled: true,
        last_status: "warning",
        last_tested_at: "2026-12-08T14:50:00Z",
        meta_json: {
          heartbeat_at: "2026-12-08T14:50:00Z",
          dingtalk_ok: true,
          feishu_bot_ready: true,
          feishu_user_ready: false,
          zhixue_local_status: "needs_login",
          zhixue_local_at: "2026-12-08T09:30:00Z",
        },
      },
    ],
  });

  assert.equal(expired.ok, true);
  assert.equal(expired.external_send, false);
  assert.equal(expired.zhixue_needs_reauth, true);
  assert.equal(expired.overall_status, "attention");
  assert.equal(expired.issues_count, 1);
  assert.equal(expired.weekly_dedupe_ref, "zx_auth_expired:2026-W50");

  const zx = expired.items.find((i) => i.id === "zhixue");
  assert.equal(zx?.status, "needs_reauth");
  assert.equal(zx?.action_route, "/zhixue");

  const fsItem = expired.items.find((i) => i.id === "feishu");
  assert.equal(fsItem?.status, "partial");
  assert.equal(fsItem?.needs_action, false);

  // Case 2: teacher scans QR on iPhone at 15:10Z -> newer than local needs_login (09:30Z)
  const healed = buildSourceHealthSummary({
    nowIso: "2026-12-08T15:15:00Z",
    connectors: [
      {
        connector_id: "zhixue",
        enabled: true,
        last_status: "ok",
        last_tested_at: "2026-12-08T15:10:00Z",
        has_credentials: true,
      },
      {
        connector_id: "local_perception_feeder",
        enabled: true,
        last_status: "warning",
        last_tested_at: "2026-12-08T14:50:00Z",
        meta_json: {
          heartbeat_at: "2026-12-08T14:50:00Z",
          dingtalk_ok: true,
          zhixue_local_status: "needs_login",
          zhixue_local_at: "2026-12-08T09:30:00Z",
        },
      },
    ],
  });
  assert.equal(healed.zhixue_needs_reauth, false);
  assert.equal(healed.overall_status, "healthy");
  assert.equal(healed.items.find((i) => i.id === "zhixue")?.status, "ok");
});

test("M84-A: buildSourceHealthSummary flags stale desktop feeder over 24h", () => {
  const res = buildSourceHealthSummary({
    nowIso: "2026-12-08T15:00:00Z",
    connectors: [],
    deskSettings: {
      last_desktop_sync_at: "2026-12-06T10:00:00Z",
      last_dingtalk_sync_at: "2026-12-06T10:00:00Z",
    },
  });
  assert.equal(res.feeder_stale, true);
  assert.equal(res.overall_status, "attention");
  assert.equal(res.items.find((i) => i.id === "desktop_feeder")?.status, "stale");
  assert.equal(res.items.find((i) => i.id === "dingtalk")?.status, "stale");
});

test("M84-B: Core pin aligns to edupi-core-compat.json and multi-subject G2 followup guard matches PR #566", () => {
  const compatPath = path.resolve(
    path.dirname(new URL(import.meta.url).pathname),
    "../../../contracts/edupi-core-compat.json",
  );
  const compat = JSON.parse(fs.readFileSync(compatPath, "utf8"));
  assert.match(PINNED_CORE_COMMIT, /^[0-9a-f]{40}$/);
  assert.equal(PINNED_CORE_COMMIT, compat.core_runtime.core_commit);
  assert.equal(CORE_V2_ARCHITECTURE.multi_subject_g2_followup, true);
  assert.equal(isValidG2FollowupSubject("数学"), true);
  assert.equal(isValidG2FollowupSubject("英语"), true);
  assert.equal(isValidG2FollowupSubject("语文"), true);
  assert.equal(isValidG2FollowupSubject("物理"), true);
  assert.equal(isValidG2FollowupSubject("administration"), false);
  assert.equal(isValidG2FollowupSubject("Administration"), false);
  assert.equal(isValidG2FollowupSubject(""), false);
  assert.equal(isValidG2FollowupSubject("x".repeat(65)), false);
});

test("M84-C: normalizePhotoOcrToIntakeText converts tables and checklists into batch intake items with roster disambiguation", () => {
  const ocr = [
    "### 703班 数学作业登记表",
    "| 序号 | 姓名 | 情况 | 扣分 |",
    "| --- | --- | --- | --- |",
    "| 1 | 张三 | 未交作业 | 扣1分 |",
    "| 2 | 李四 | 98 |",
    "请假名单：王五",
    "未交作业：王伟",
  ].join("\n");

  const normalized = normalizePhotoOcrToIntakeText(ocr);
  assert.ok(normalized.includes("张三 未交作业 扣1分"));
  assert.ok(normalized.includes("李四本次测验得分 98 分"));
  assert.ok(normalized.includes("王五请假"));
  assert.ok(normalized.includes("王伟未交作业"));
  assert.equal(normalized.includes("---"), false);

  const roster = [
    { student_id: "s1", name: "张三", class_name: "703班" },
    { student_id: "s2", name: "李四", class_name: "703班" },
    { student_id: "s3", name: "王五", class_name: "703班" },
    { student_id: "s4", name: "王伟", class_name: "703班" },
    { student_id: "s5", name: "王伟", class_name: "704班" },
  ];

  // Sheet header explicitly names 703班 -> resolves 王伟 to 703班
  const parsedWithCls = parseBatchHomeroomIntake({
    text: normalized,
    nowIso: "2026-12-08",
    roster,
  });

  assert.equal(parsedWithCls.external_send, false);
  assert.ok(parsedWithCls.items.some((it) => it.kind === "points" && it.student_names?.includes("张三") && it.points_delta === -1));
  assert.ok(parsedWithCls.items.some((it) => it.student_names?.includes("李四") && it.summary.includes("98")));
  assert.ok(parsedWithCls.items.some((it) => it.student_names?.includes("王五")));
  const resolvedW = parsedWithCls.items.find((it) => it.student_names?.includes("王伟"));
  assert.ok(resolvedW && resolvedW.class_name === "703班" && resolvedW.needs_disambiguation === false);

  // Sheet WITHOUT class header -> cross-class same-name 王伟 MUST require disambiguation
  const noClsNormalized = normalizePhotoOcrToIntakeText("| 姓名 | 情况 |\n|---|---|\n| 王伟 | 未交作业 |");
  const parsedNoCls = parseBatchHomeroomIntake({
    text: noClsNormalized,
    nowIso: "2026-12-08",
    roster,
  });
  const amb = parsedNoCls.items.find((it) => it.student_names?.includes("王伟"));
  assert.ok(amb && amb.needs_disambiguation === true, "Cross-class same-name 王伟 must require disambiguation when class omitted");
});

test("M84-C: buildCommentsClassPrintHtml formats A4 PDF HTML, respects onlyApproved filter, and escapes XSS", () => {
  const students = [
    {
      name: "张三<script>alert(1)</script>",
      comment: "本学期思维活跃，课上主动发言，作业工整。",
      approved: true,
    },
    {
      name: "李四",
      comment: "近期进步明显，期待继续保持。",
      approved: false,
    },
    {
      name: "王五",
      comment: "   ",
      approved: false,
    },
  ];

  const allRes = buildCommentsClassPrintHtml({
    className: "703班",
    students,
    onlyApproved: false,
    generatedAtLabel: "2026/12/08",
  });
  assert.equal(allRes.includedCount, 2);
  assert.equal(allRes.approvedCount, 1);
  assert.ok(allRes.html.includes("703班 · 学生评语汇总"));
  assert.ok(allRes.html.includes("已定稿"));
  assert.ok(allRes.html.includes("草稿"));
  assert.equal(allRes.html.includes("<script>"), false);
  assert.ok(allRes.html.includes("&lt;script&gt;"));

  const approvedOnly = buildCommentsClassPrintHtml({
    className: "703班",
    students,
    onlyApproved: true,
    generatedAtLabel: "2026/12/08",
  });
  assert.equal(approvedOnly.includedCount, 1);
  assert.equal(approvedOnly.approvedCount, 1);
  assert.equal(approvedOnly.html.includes("李四"), false);
});
