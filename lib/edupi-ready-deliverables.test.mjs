import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const { collectReadyDeliverables, buildHomeQuickCommands } = await jiti.import("./edupi-ready-deliverables.ts");
const { buildEducationContract } = await jiti.import("./edupi-education-contract.ts");

test("collectReadyDeliverables surfaces today's brief, ready work-case artifacts, and ready tasks without duplicates", () => {
  const data = buildEducationContract({
    workspace: "/tmp/edupi-ready-test",
    tasks: [
      {
        id: "task-prep-1",
        title: "初二数学二次根式课前准备",
        due_date: "2026-12-01",
        status: "planned",
        content_status: "draft_ready",
        evidence: { artifact_file_path: ".edupi/output/二次根式教案.md" },
      },
      {
        id: "task-prep-2",
        title: "单元测试讲评单",
        due_date: "2026-12-02",
        status: "planned",
        content_status: "draft_ready",
        evidence: { file_path: ".edupi/output/讲评单.md" },
      },
      {
        id: "task-unready",
        title: "未准备的任务",
        due_date: "2026-12-03",
        status: "planned",
        content_status: "not_generated",
        evidence: {},
      },
    ],
  });
  data.workCases = [
    {
      id: "wc-1",
      taskId: "task-prep-1",
      kind: "teaching_before_class",
      triggerId: "g1_prepare_due",
      title: "初二数学二次根式课前准备",
      currentState: "draft_ready",
      dueDate: "2026-12-01",
      executionRevision: 1,
      artifactRevision: 1,
      transitionRevision: 1,
      artifactIds: ["art-1"],
      artifacts: [],
      sourceIds: [],
    },
  ];
  data.generatedArtifacts = [
    {
      artifact_id: "art-1",
      title: "二次根式课前教案（含易错题）",
      relative_path: ".edupi/output/二次根式教案.md",
      origin: "preparation",
    },
  ];
  data.continuity.documents = [
    {
      id: "daily:2026-12-01",
      kind: "daily",
      title: "12月1日今日简报",
      date: "2026-12-01",
      path: ".edupi/daily/2026-12-01.md",
      excerpt: "上午第二节初二3班数学，已备好二次根式教案。",
    },
    {
      id: "daily:2026-11-30",
      kind: "daily",
      title: "昨日简报",
      date: "2026-11-30",
      path: ".edupi/daily/2026-11-30.md",
      excerpt: "旧简报不应进入今日已备好托盘",
    },
  ];

  const items = collectReadyDeliverables(data, "2026-12-01", 6);
  assert.equal(items.length, 3);
  assert.equal(items[0].kind, "brief");
  assert.equal(items[0].title, "12月1日今日简报");
  assert.equal(items[0].filePath, "/tmp/edupi-ready-test/.edupi/daily/2026-12-01.md");

  assert.equal(items[1].kind, "prepared");
  assert.equal(items[1].title, "二次根式课前教案（含易错题）");
  assert.equal(items[1].filePath, "/tmp/edupi-ready-test/.edupi/output/二次根式教案.md");

  assert.equal(items[2].kind, "prepared");
  assert.equal(items[2].title, "单元测试讲评单");
  assert.equal(items[2].filePath, "/tmp/edupi-ready-test/.edupi/output/讲评单.md");
});

test("buildHomeQuickCommands adapts to teacher subject, pending reviews, and student records", () => {
  const data = buildEducationContract({
    workspace: "/tmp/edupi-ready-test",
    students: [{ id: "s1", name: "王小明" }],
  });
  data.workCandidates = [
    {
      candidateId: "c1",
      taskId: "t1",
      snapshotId: "s1",
      revision: 1,
      title: "核对作业错因",
      summary: "汇总错题",
      reason: "课前准备",
      status: "pending_review",
      dueAt: "2026-12-01",
      snoozeUntil: null,
      sourceIds: [],
      evidenceIds: [],
      nextCycleState: "awaiting_teacher",
      teacherReview: { state: "pending_review", reviewedAt: null, note: null },
    },
  ];
  const chips = buildHomeQuickCommands(data, { subject: "数学", grade: "八年级", name: "张老师", roles: ["subject_teacher"], configured: true, checklist: [] }, 2);
  assert.equal(chips.length, 3);
  assert.match(chips[0].label, /数学/);
  assert.match(chips[1].label, /1 项待确认/);
  assert.match(chips[2].label, /重点关注学生/);
});

test("collectReadyDeliverables and briefPreview strip raw bold/italic/code markdown syntax completely", async () => {
  const { briefPreview } = await jiti.import("./edupi-brief-preview.ts");
  const cleaned = briefPreview("- **上午第 2 节**（八年级3班）`二次根式` **本周重点突破");
  assert.doesNotMatch(cleaned, /[*_`#]/);
  assert.match(cleaned, /上午第 2 节/);

  const data = buildEducationContract({ workspace: "/tmp/edupi-ready-md" });
  data.continuity.documents = [
    {
      id: "daily:2026-12-01",
      kind: "daily",
      title: "今日简报",
      date: "2026-12-01",
      path: ".edupi/daily/2026-12-01.md",
      excerpt: "- **上午第 2 节** 八年级3班数学 **课前复习单已备好",
    },
  ];
  const items = collectReadyDeliverables(data, "2026-12-01", 3);
  assert.equal(items.length, 1);
  assert.doesNotMatch(items[0].subtitle, /\*\*|__|`/);
  assert.match(items[0].subtitle, /上午第 2 节/);
});
