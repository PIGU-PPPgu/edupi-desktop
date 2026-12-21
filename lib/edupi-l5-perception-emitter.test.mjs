import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { createJiti } from "jiti";
import ts from "typescript";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const {
  bufferL5PerceptionEventsOffline,
  buildAmbientMessagePerceptionEvent,
  buildCalendarOrTimetableIntakePerceptionEvents,
  buildClassroomGradesPerceptionEvents,
  buildDingTalkAuthExpiredPerceptionEvent,
  buildMaterialIntakePerceptionEvent,
  buildStudentEventPerceptionEvent,
  buildTaskLifecyclePerceptionEvent,
  buildWebIntelPromotePerceptionEvent,
  buildZhixueSyncCompletedPerceptionEvent,
  computeL5PerceptionEventId,
  drainL5OfflinePerceptionSpool,
  emitL5PerceptionEvents,
  extractL5DueDate,
  mapMorningDeskActionToL5FeedbackDecision,
  redactL5PerceptionText,
} = await jiti.import("./edupi-l5-perception-emitter.ts");
const {
  applyL5StylePromptBlock,
  bumpL5SkillResourceEpoch,
  getActiveEduPiL5DaemonTarget,
  getEduPiL5EndpointFilePath,
  getEduPiL5OfflineQueuePath,
  getEduPiL5OfflineSpoolDir,
  getL5SkillResourceEpoch,
  L5_DAEMON_ENDPOINT_FILE,
  L5_OFFLINE_PERCEPTION_QUEUE_FILE,
  L5_OFFLINE_PERCEPTION_SPOOL_DIR,
} = await jiti.import("./edupi-l5-daemon-supervisor.ts");
const { createRpcResourceLoader } = await jiti.import("./rpc-resource-loader.ts");

test("redacts credentials, validates due dates strictly, and generates deterministic event IDs", () => {
  const clean = redactL5PerceptionText(
    '密钥 sk-test1234567890abcd Bearer eyJhbGciOiJIUzI1NiJ9 password=p@ss token：tk_123 {"api_key": "jsonSec9"} AIzaSyD1234567890abcdefghijk'
  );
  assert.equal(clean.includes("sk-test1234567890abcd"), false);
  assert.equal(clean.includes("eyJhbGciOiJIUzI1NiJ9"), false);
  assert.equal(clean.includes("p@ss"), false);
  assert.equal(clean.includes("tk_123"), false);
  assert.equal(clean.includes("jsonSec9"), false);
  assert.equal(clean.includes("AIzaSyD1234567890abcdefghijk"), false);

  assert.equal(extractL5DueDate("请于 2026/12/09 提交"), "2026-12-09");
  assert.equal(extractL5DueDate("非法日期 2026-02-30"), undefined);
  assert.equal(
    computeL5PerceptionEventId("zhixue-sync", "flow-123"),
    computeL5PerceptionEventId("zhixue-sync", "flow-123")
  );
});

test("intake perception builders honor accepted/modified status and never promote held/inferred events as dueDate", () => {
  assert.equal(
    buildMaterialIntakePerceptionEvent({ stagingId: "stg_1", title: "测试卷", receipt: { status: "rejected" } }),
    null
  );
  const matEv = buildMaterialIntakePerceptionEvent({
    stagingId: "stg_1",
    title: "一元二次方程讲义",
    kind: "lesson_note",
    subject: "数学",
    classId: "703班",
    receipt: { status: "accepted", applied_ids: ["mat-001"] },
    lessonProposal: { status: "proposed", lesson_date: "2026-12-08" },
  });
  assert.equal(matEv?.source, "academic_portal_notice");
  assert.equal(matEv?.dueDate, undefined);
  assert.match(matEv?.content || "", /2026-12-08/);

  const calEvents = buildCalendarOrTimetableIntakePerceptionEvents({
    kind: "calendar",
    receipt: { status: "modified", applied_ids: ["ev-ok"], rejected_ids: ["ev-conflict"] },
    command: {
      events: [
        { event_id: "ev-held", name: "未确认活动", date: "2026-12-07", state: "held" },
        { event_id: "ev-inf", name: "推断活动", date: "2026-12-08", confidence: "inferred" },
        { event_id: "ev-pending", name: "待审核活动", date: "2026-12-08", state: "pending_review" },
        { event_id: "ev-conflict", name: "冲突挂起日程", date: "2026-12-10" },
        {
          event_id: "ev-ok",
          name: "期中家长会",
          date: "2026-12-09",
          time_interval: { start: "18:30", end: "20:00", time_zone: "Asia/Shanghai" },
        },
      ],
    },
  });
  assert.equal(calEvents.length, 1);
  assert.equal(calEvents[0].dueDate, "2026-12-09");
  assert.equal(calEvents[0].dueTime, "18:30");

  // Missing status or empty applied_ids (duplicate/already_applied/all-rejected) MUST emit nothing
  assert.deepEqual(
    buildCalendarOrTimetableIntakePerceptionEvents({
      kind: "calendar",
      receipt: { applied_ids: ["ev-ok"] },
      command: { events: [{ event_id: "ev-ok", name: "无状态", date: "2026-12-09" }] },
    }),
    []
  );
  assert.deepEqual(
    buildCalendarOrTimetableIntakePerceptionEvents({
      kind: "calendar",
      receipt: { status: "accepted", applied_ids: [] },
      command: { events: [{ event_id: "ev-ok", name: "重复导入", date: "2026-12-09" }] },
    }),
    []
  );
  assert.deepEqual(
    buildCalendarOrTimetableIntakePerceptionEvents({
      kind: "calendar",
      receipt: { status: "accepted", applied_ids: ["ev-inf"] },
      command: { events: [{ event_id: "ev-inf", name: "全推断", date: "2026-12-09", confidence: "inferred" }] },
    }),
    []
  );

  const ttEvents = buildCalendarOrTimetableIntakePerceptionEvents({
    kind: "timetable",
    receipt: { status: "accepted", applied_ids: ["tt-1"] },
    command: { slots: [{ day_of_week: 1 }, { day_of_week: 3 }] },
  });
  assert.equal(ttEvents.length, 1);
  assert.match(ttEvents[0].content, /2 条课表时段/);
});

test("classroom grades builder preserves raw scores only for single <=150 subject and never fabricates missing scores", () => {
  const singleSubj = buildClassroomGradesPerceptionEvents(
    {
      id: "gr-1",
      domain: "grades",
      revision: 2,
      created_at: "2026-12-04T00:00:00Z",
      updated_at: "2026-12-04T00:00:00Z",
      issues: [],
      versions: [],
      input: {
        title: "数学月测",
        class_name: "703班",
        date: "2026-12-04",
        subjects: [{ name: "数学", max_score: 120 }],
        rows: [
          { row_id: "r1", student_id: "S01", name: "林宇航", scores: { 数学: 68 } },
          { row_id: "r2", student_id: "S02", name: "陈思远", scores: { 数学: 112 } },
          { row_id: "r3", name: "未匹配同名", scores: { 数学: 40 } },
        ],
      },
      result: {
        comparison: {
          baseline_id: "gr-0",
          baseline_revision: 1,
          students: [
            { student_id: "S01", name: "林宇航", before: 96, after: 68, delta: -28, rank_delta: -9, z_delta: -1.1 },
            { student_id: "S02", name: "陈思远", before: 108, after: 112, delta: 4, rank_delta: 1, z_delta: 0.2 },
          ],
        },
      },
    },
    "publish"
  );
  // Summary + S01 drop only (S02 improved, r3 has no verified student_id)
  assert.equal(singleSubj.length, 2);
  assert.equal(singleSubj[1].student?.id, "S01");
  assert.equal(singleSubj[1].student?.baselineScore, 96);
  assert.equal(singleSubj[1].student?.currentScore, 68);

  // Multi-subject total >150 MUST omit baselineScore/currentScore so Zod <=150 & GVR stay sound
  const multiSubj = buildClassroomGradesPerceptionEvents(
    {
      id: "gr-2",
      domain: "grades",
      revision: 1,
      created_at: "2026-12-04T00:00:00Z",
      updated_at: "2026-12-04T00:00:00Z",
      issues: [],
      versions: [],
      input: {
        title: "期中联考",
        class_name: "703班",
        date: "2026-12-04",
        subjects: [
          { name: "语文", max_score: 120 },
          { name: "数学", max_score: 120 },
          { name: "英语", max_score: 120 },
        ],
        rows: [
          { row_id: "r1", student_id: "S01", name: "林宇航", scores: { 语文: 60, 数学: 62, 英语: 58 } },
        ],
      },
      result: {},
    },
    "save"
  );
  assert.equal(multiSubj.length, 2);
  assert.equal(multiSubj[1].student?.baselineScore, undefined);
  assert.equal(multiSubj[1].student?.currentScore, undefined);
  assert.match(multiSubj[1].content, /得分率 50%/);

  // MAX_SCORE_CHANGED must disable raw baselineScore/currentScore attachment; absent student must NOT fabricate currentScore: 0
  const changedScale = buildClassroomGradesPerceptionEvents(
    {
      id: "gr-3",
      domain: "grades",
      revision: 1,
      created_at: "2026-12-04T00:00:00Z",
      updated_at: "2026-12-04T00:00:00Z",
      issues: [{ code: "MAX_SCORE_CHANGED", message: "满分制由 100 变为 120", severity: "warning" }],
      versions: [],
      input: {
        title: "满分变更测试",
        class_name: "703班",
        date: "2026-12-04",
        subjects: [{ name: "数学", max_score: 120 }],
        rows: [
          { row_id: "r1", student_id: "S01", name: "林宇航", scores: { 数学: 72 } },
          { row_id: "r2", student_id: "S02", name: "缺考同学", scores: { 数学: null } },
          { row_id: "r3", student_id: "S03", name: "微幅波动", scores: { 数学: 119 } },
        ],
      },
      result: {
        comparison: {
          baseline_id: "gr-0",
          baseline_revision: 1,
          students: [
            { student_id: "S01", name: "林宇航", before: 85, after: 72, delta: -13, percent_delta: -25, rank_delta: -5, z_delta: -0.9 },
            { student_id: "S02", name: "缺考同学", before: 85, after: null, delta: null, rank_delta: 0, z_delta: 0 },
            // Core always outputs percent_delta in percentage points (0..100): -0.83pp dip must NOT inflate to 83% drop
            { student_id: "S03", name: "微幅波动", before: 100, after: 119, delta: 19, percent_delta: -0.83, rank_delta: 0, z_delta: -0.02 },
          ],
        },
      },
    },
    "save"
  );
  assert.equal(changedScale.length, 2);
  assert.equal(changedScale[1].student?.id, "S01");
  assert.equal(changedScale[1].student?.baselineScore, undefined);
  assert.equal(changedScale[1].student?.currentScore, undefined);

  // Added subject absent from baseline: Math 20->15 (-25pp common-subject percent_delta) + new English 100/100
  const addedSubject = buildClassroomGradesPerceptionEvents(
    {
      id: "gr-4",
      domain: "grades",
      revision: 1,
      created_at: "2026-12-04T00:00:00Z",
      updated_at: "2026-12-04T00:00:00Z",
      issues: [],
      versions: [],
      input: {
        title: "含新增科目测验",
        class_name: "703班",
        date: "2026-12-04",
        subjects: [
          { name: "数学", max_score: 20 },
          { name: "英语", max_score: 100 },
        ],
        rows: [
          { row_id: "r1", student_id: "S01", name: "林宇航", scores: { 数学: 15, 英语: 100 } },
        ],
      },
      result: {
        comparison: {
          baseline_id: "gr-0",
          baseline_revision: 1,
          students: [
            { student_id: "S01", name: "林宇航", before: 20, after: 15, delta: -5, percent_delta: -25, rank_delta: -6, z_delta: -1.1 },
          ],
        },
      },
    },
    "save"
  );
  assert.equal(addedSubject.length, 2);
  assert.equal(addedSubject[1].student?.id, "S01");
  assert.equal(addedSubject[1].student?.baselineScore, undefined);
  assert.equal(addedSubject[1].student?.currentScore, undefined);
});

test("web-intel, ambient message, and zhixue sync builders filter statuses and redact secrets", () => {
  const wi = buildWebIntelPromotePerceptionEvent({
    itemId: "wi-9",
    target: "material",
    note: "截止 2026-12-10，勿泄露 sk-abc1234567890xyz",
    scope: { class_id: "703班", subject: "数学" },
    result: { item: { title: "市教研期末说明" } },
  });
  assert.equal(wi?.source, "web_intel_alert");
  assert.equal(wi?.dueDate, "2026-12-10");
  assert.equal(wi?.content.includes("sk-abc1234567890xyz"), false);

  // Publication date in article title must NOT become a confirmed dueDate deadline
  const wiPubDate = buildWebIntelPromotePerceptionEvent({
    itemId: "wi-10",
    target: "material",
    result: { item: { title: "2026-12-08 考试总结文章" } },
  });
  assert.equal(wiPubDate?.dueDate, undefined);

  assert.equal(
    buildAmbientMessagePerceptionEvent({ sessionId: "s1", messageId: "m1", text: "取消", status: "cancelled" }),
    null
  );
  assert.equal(
    buildAmbientMessagePerceptionEvent({ sessionId: "s1", messageId: "m1", text: "重放", status: "replayed" }),
    null
  );
  const dm = buildAmbientMessagePerceptionEvent({
    sessionId: "s1",
    messageId: "m2",
    text: "林宇航妈妈说孩子明天 2026-12-05 请假",
    status: "applied",
    domain: "student_followup",
  });
  assert.equal(dm?.channel, "parent_dm");
  assert.equal(dm?.dueDate, "2026-12-05");

  const zx1 = buildZhixueSyncCompletedPerceptionEvent({
    flowId: "zx-flow-42",
    className: "703班",
    month: "2026-12",
    studentCount: 42,
    reportCount: 6,
  });
  const zx2 = buildZhixueSyncCompletedPerceptionEvent({
    flowId: "zx-flow-42",
    className: "703班",
  });
  assert.equal(zx1?.eventId, zx2?.eventId);
});

test("emitL5PerceptionEvents supports single/batch, disable flag, error swallowing, and strict daemon-endpoint.json discovery", async () => {
  const sent = [];
  const mockFetch = async (url, init) => {
    sent.push({ url, headers: init.headers, redirect: init.redirect, body: JSON.parse(init.body) });
    return { ok: true, status: 200 };
  };

  // Disabled via env
  const disabled = await emitL5PerceptionEvents(
    [{ eventId: "e1", source: "im_message", content: "hello" }],
    { env: { EDUPI_L5_DISABLE_AUTO_PERCEPTION: "1" }, target: { baseUrl: "http://127.0.0.1:30361" }, fetchImpl: mockFetch }
  );
  assert.deepEqual(disabled, { emitted: 0, skipped: true });
  assert.equal(sent.length, 0);

  // Single event
  const r1 = await emitL5PerceptionEvents(
    [{ eventId: "e1", source: "im_message", content: "通知1" }],
    { env: {}, target: { baseUrl: "http://127.0.0.1:30361", authToken: "tok-a" }, fetchImpl: mockFetch }
  );
  assert.deepEqual(r1, { emitted: 1, skipped: false });
  assert.equal(sent[0].headers["x-edupi-l5-token"], "tok-a");
  assert.equal(sent[0].redirect, "error");
  assert.equal(sent[0].body.event.eventId, "e1");
  assert.equal(sent[0].body.triggerCruise, true);

  // Batch events
  const r2 = await emitL5PerceptionEvents(
    [
      { eventId: "e2", source: "im_message", content: "通知2" },
      { eventId: "e3", source: "web_intel_alert", content: "情报3" },
    ],
    { env: {}, target: { baseUrl: "http://127.0.0.1:30361" }, fetchImpl: mockFetch }
  );
  assert.deepEqual(r2, { emitted: 2, skipped: false });
  assert.equal(sent[1].body.events.length, 2);

  // Network error swallowed cleanly
  const rErr = await emitL5PerceptionEvents(
    [{ eventId: "e4", source: "im_message", content: "offline" }],
    {
      env: {},
      target: { baseUrl: "http://127.0.0.1:30361" },
      fetchImpl: async () => {
        throw new Error("ECONNREFUSED");
      },
    }
  );
  assert.deepEqual(rErr, { emitted: 0, skipped: true });

  // Live endpoint discovery rejects symlinks, dead PIDs, and query-string URLs, and accepts own PID loopback URL
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-l5-ep-"));
  try {
    assert.equal(
      getEduPiL5EndpointFilePath({ PI_DESKTOP_STATE_DIR: tmpDir }),
      path.join(tmpDir, "l5-engine", L5_DAEMON_ENDPOINT_FILE)
    );
    assert.equal(
      getEduPiL5EndpointFilePath({ PI_DESKTOP_STATE_DIR: tmpDir, EDUPI_L5_DISABLE_IM_FORWARD: "1" }),
      null
    );
    const epFile = path.join(tmpDir, "daemon-endpoint.json");
    fs.writeFileSync(epFile, JSON.stringify({ version: 1, pid: process.pid, url: "http://127.0.0.1:41234", token: "sec" }));
    const live = await getActiveEduPiL5DaemonTarget({ EDUPI_L5_ENDPOINT_FILE: epFile });
    assert.deepEqual(live, { baseUrl: "http://127.0.0.1:41234", authToken: "sec" });

    // Symlink rejected
    const symFile = path.join(tmpDir, "sym.json");
    fs.symlinkSync(epFile, symFile);
    assert.equal(await getActiveEduPiL5DaemonTarget({ EDUPI_L5_ENDPOINT_FILE: symFile }), null);

    // Query string URL rejected
    fs.writeFileSync(epFile, JSON.stringify({ version: 1, pid: process.pid, url: "http://127.0.0.1:41234?bad=1" }));
    assert.equal(await getActiveEduPiL5DaemonTarget({ EDUPI_L5_ENDPOINT_FILE: epFile }), null);

    // Dead PID & missing PID rejected
    fs.writeFileSync(epFile, JSON.stringify({ version: 1, pid: 999999, url: "http://127.0.0.1:41234" }));
    assert.equal(await getActiveEduPiL5DaemonTarget({ EDUPI_L5_ENDPOINT_FILE: epFile }), null);
    fs.writeFileSync(epFile, JSON.stringify({ version: 1, url: "http://127.0.0.1:41234" }));
    assert.equal(await getActiveEduPiL5DaemonTarget({ EDUPI_L5_ENDPOINT_FILE: epFile }), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Phase 6 atomic offline spool buffering, symlink rejection, and task/student/dingtalk builders", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-l5-offq-"));
  try {
    const queuePath = getEduPiL5OfflineQueuePath({ PI_DESKTOP_STATE_DIR: tmpDir });
    const spoolDir = getEduPiL5OfflineSpoolDir({ PI_DESKTOP_STATE_DIR: tmpDir });
    assert.equal(queuePath, path.join(tmpDir, "l5-engine", L5_OFFLINE_PERCEPTION_QUEUE_FILE));
    assert.equal(spoolDir, path.join(tmpDir, "l5-engine", L5_OFFLINE_PERCEPTION_SPOOL_DIR));

    const taskCreate = buildTaskLifecyclePerceptionEvent({
      taskId: "t-100",
      action: "create",
      title: "期中数学质量分析提交",
      dueDate: "2026-12-18",
    });
    assert.equal(taskCreate?.dueDate, "2026-12-18");
    assert.equal(taskCreate?.alreadyHandled, undefined);

    const taskDone = buildTaskLifecyclePerceptionEvent({
      taskId: "t-100",
      action: "stage_change",
      title: "期中数学质量分析提交",
      stage: "done",
      revision: 2,
    });
    assert.equal(taskDone?.alreadyHandled, true);
    assert.equal(taskDone?.dueDate, undefined);

    const stuEv = buildStudentEventPerceptionEvent({
      eventId: "se-1",
      action: "update_event",
      topic: "二次函数错题复盘",
      observedOn: "2026-12-14",
      revision: 1,
    });
    assert.match(stuEv?.content || "", /二次函数错题复盘/);

    const dtExp1 = buildDingTalkAuthExpiredPerceptionEvent({ now: new Date("2026-12-14T08:00:00Z") });
    const dtExp2 = buildDingTalkAuthExpiredPerceptionEvent({ now: new Date("2026-12-15T08:00:00Z") });
    assert.equal(dtExp1.eventId, dtExp2.eventId);

    // When daemon is offline (target: null) and PI_DESKTOP_STATE_DIR is set, write atomic spool files
    const resOffline1 = await emitL5PerceptionEvents([taskCreate, taskDone], {
      env: { PI_DESKTOP_STATE_DIR: tmpDir },
      target: null,
    });
    assert.equal(resOffline1.emitted, 0);
    assert.equal(resOffline1.buffered, 2);
    assert.equal(resOffline1.skipped, false);

    const resOffline2 = await emitL5PerceptionEvents([stuEv], {
      env: { PI_DESKTOP_STATE_DIR: tmpDir },
      target: null,
    });
    assert.equal(resOffline2.buffered, 1);

    const spoolFiles = fs.readdirSync(spoolDir).sort();
    assert.equal(spoolFiles.length, 2);
    assert.equal(spoolFiles.every((f) => f.endsWith(".jsonl") && !f.startsWith(".")), true);
    const firstLines = fs.readFileSync(path.join(spoolDir, spoolFiles[0]), "utf8").trim().split("\n");
    const secondLines = fs.readFileSync(path.join(spoolDir, spoolFiles[1]), "utf8").trim().split("\n");
    const allParsed = [...firstLines, ...secondLines].map((l) => JSON.parse(l));
    assert.equal(allParsed.length, 3);
    assert.equal(allParsed.some((ev) => ev.alreadyHandled === true), true);
    // Must never write directly to perception-offline-queue.jsonl (owned by Python feeder under lock)
    assert.equal(fs.existsSync(queuePath), false);

    // Symlink spool dir & symlink parent dir MUST be rejected cleanly
    const symSpool = path.join(tmpDir, "sym-spool");
    fs.symlinkSync(spoolDir, symSpool);
    assert.equal(bufferL5PerceptionEventsOffline([dtExp1], symSpool), 0);
    const symParent = path.join(tmpDir, "sym-parent");
    fs.symlinkSync(path.join(tmpDir, "l5-engine"), symParent);
    assert.equal(bufferL5PerceptionEventsOffline([dtExp1], path.join(symParent, "sub-spool")), 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Morning Desk status mapping and l5-desk route fail-closed scope isolation", async () => {
  assert.equal(mapMorningDeskActionToL5FeedbackDecision("deliverable", "submitted"), "approve");
  assert.equal(mapMorningDeskActionToL5FeedbackDecision("deliverable", "tweaking"), "modify");
  assert.equal(mapMorningDeskActionToL5FeedbackDecision("deliverable", "skipped"), "dismiss");
  assert.equal(mapMorningDeskActionToL5FeedbackDecision("deliverable", "downloaded"), null);
  assert.equal(mapMorningDeskActionToL5FeedbackDecision("deliverable", "ready"), null);
  assert.equal(mapMorningDeskActionToL5FeedbackDecision("deliverable", ""), null);
  assert.equal(mapMorningDeskActionToL5FeedbackDecision("alert", "done"), "approve");
  assert.equal(mapMorningDeskActionToL5FeedbackDecision("alert", "dismissed"), "dismiss");
  assert.equal(mapMorningDeskActionToL5FeedbackDecision("signal", "done"), "approve");
  assert.equal(mapMorningDeskActionToL5FeedbackDecision("signal", "dismissed"), "dismiss");
  assert.equal(mapMorningDeskActionToL5FeedbackDecision("signal", "unknown"), null);

  function loadL5DeskRoute(scopeImpl, emittedFeedback, options = {}) {
    const routePath = new URL("../app/api/edupi/l5-desk/route.ts", import.meta.url);
    const source = ts.transpileModule(fs.readFileSync(routePath, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const exportsObj = {};
    const modules = {
      "next/server": {
        NextResponse: {
          json: (data, init = {}) => new Response(JSON.stringify(data), { status: init.status ?? 200 }),
        },
      },
      "@/lib/edupi-cloud-request-scope": { captureEducationWriteScope: scopeImpl },
      "@/lib/edupi-core-snapshot": { resolveEduPiBridgeRoots: () => ({ dataRoot: { root: "/tmp" } }) },
      "@/lib/edupi-l5-daemon-supervisor": { ensureEduPiL5DaemonTarget: async () => null },
      "@/lib/edupi-l5-engine-client": { postL5EngineAction: async () => ({ status: 200 }) },
      "@/lib/edupi-l5-bridge": {
        callCloudL5MobileChat: async (req) => {
          if (Array.isArray(options.cloudCalls)) options.cloudCalls.push(req);
          return { connected: true, workspaceId: "ws-1", status: 200, data: { ok: true, accepted: 1 } };
        },
        collectDesktopFolderSignals: () => ({ scannedFolders: 0, scannedFiles: 0, signals: [] }),
        collectDingTalkSignals: async () => ({ auth: { available: false, authenticated: false }, signals: [], scanned: {} }),
        collectFeishuSignals: async () => ({ auth: { available: false, authenticated: false }, signals: [], scanned: {} }),
        collectZhixueCacheSignals: () => ({ stats: {}, signals: [] }),
        downloadDeliverableToLocal: async () => ({ ok: true }),
        mapL5BridgeSignalToLocalPerceptionEvent: (x) => x,
        probeDingTalkAuth: async () => ({ available: false, authenticated: false }),
        probeFeishuAuth: async () => ({ available: false, authenticated: false }),
        readL5BridgeConfig: () => ({}),
        saveL5BridgeConfig: (x) => x,
        toCloudL5Signal: (x) => x,
      },
      "@/lib/edupi-l5-perception-emitter": {
        computeL5PerceptionEventId,
        emitL5ImplicitFeedback: async (payload) => {
          emittedFeedback.push(payload);
          return { sent: true };
        },
        emitL5PerceptionEvents: async (events) => {
          if (Array.isArray(options.emittedPerception)) options.emittedPerception.push(...events);
          return { emitted: events.length, skipped: false };
        },
        extractL5DueDate,
        mapMorningDeskActionToL5FeedbackDecision,
        redactL5PerceptionText,
      },
    };
    vm.runInNewContext(source, {
      exports: exportsObj,
      Request,
      Response,
      URL,
      require(name) {
        assert.ok(modules[name], `Missing mock module ${name}`);
        return modules[name];
      },
    });
    return exportsObj;
  }

  const postJson = (body) =>
    new Request("http://localhost/api/edupi/l5-desk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  // 1) Scope capture throws (cloud workspace missing x-edupi-cloud-scope) -> MUST fail closed (0 emissions)
  const emittedWhenThrow = [];
  const routeThrow = loadL5DeskRoute(async () => {
    throw new Error("scope_changed");
  }, emittedWhenThrow);
  await routeThrow.POST(postJson({ action: "deliverable_action", itemId: "d1", statusAction: "submitted", feedbackText: "cloud secret" }));
  await routeThrow.POST(postJson({ action: "alert_action", targetId: "a1", statusAction: "done" }));
  await routeThrow.POST(postJson({ action: "signal_action", signalIds: ["s1"], statusAction: "dismissed" }));
  assert.equal(emittedWhenThrow.length, 0);

  // 2) Explicit cloud scope -> MUST emit nothing to local L5 daemon
  const emittedWhenCloud = [];
  const routeCloud = loadL5DeskRoute(async () => ({ mode: "cloud" }), emittedWhenCloud);
  await routeCloud.POST(postJson({ action: "deliverable_action", itemId: "d1", statusAction: "submitted" }));
  await routeCloud.POST(postJson({ action: "alert_action", targetId: "a1", statusAction: "done" }));
  await routeCloud.POST(postJson({ action: "signal_action", signalIds: ["s1"], statusAction: "done" }));
  assert.equal(emittedWhenCloud.length, 0);

  // 3) Verified local scope -> exact decision mapping, neutral statuses skipped
  const emittedWhenLocal = [];
  const routeLocal = loadL5DeskRoute(async () => ({ mode: "local" }), emittedWhenLocal);
  await routeLocal.POST(postJson({ action: "deliverable_action", itemId: "d1", statusAction: "skipped" }));
  await routeLocal.POST(postJson({ action: "deliverable_action", itemId: "d2", statusAction: "tweaking", feedbackText: "再简短一点" }));
  await routeLocal.POST(postJson({ action: "deliverable_action", itemId: "d3", statusAction: "submitted" }));
  await routeLocal.POST(postJson({ action: "deliverable_action", itemId: "d4", statusAction: "downloaded" }));
  await routeLocal.POST(postJson({ action: "alert_action", targetId: "a1", statusAction: "dismissed" }));
  await routeLocal.POST(postJson({ action: "signal_action", signalIds: ["s1"], statusAction: "done" }));
  assert.deepEqual(
    emittedWhenLocal.map((e) => ({ runId: e.runId ?? null, decision: e.decision })),
    [
      { runId: "desk-deliv-d1", decision: "dismiss" },
      { runId: "desk-deliv-d2", decision: "modify" },
      { runId: "desk-deliv-d3", decision: "approve" },
      { runId: "desk-alert-a1", decision: "dismiss" },
      { runId: null, decision: "approve" },
    ]
  );

  // 4) Phase 16: ingest_clip with sourceKind="feishu" routes as im_message locally and manual_clip+provider=feishu in cloud
  const feishuClipEvents = [];
  const feishuCloudCalls = [];
  const routeFeishuClip = loadL5DeskRoute(async () => ({ mode: "local" }), [], {
    emittedPerception: feishuClipEvents,
    cloudCalls: feishuCloudCalls,
  });
  const clipResp = await routeFeishuClip.POST(
    postJson({
      action: "ingest_clip",
      sourceKind: "feishu",
      noticeText: "飞书教研群：请于 2026-12-28 前提交期末复习学案（Bearer secretToken99999）",
    })
  );
  assert.equal(clipResp.status, 200);
  assert.equal(feishuClipEvents.length, 1);
  assert.equal(feishuClipEvents[0].source, "im_message");
  assert.equal(feishuClipEvents[0].sender, "desktop:l5-desk:clip:feishu");
  assert.equal(feishuClipEvents[0].dueDate, "2026-12-28");
  assert.equal(feishuClipEvents[0].content.includes("secretToken99999"), false);
  assert.equal(feishuCloudCalls.length, 1);
  assert.equal(feishuCloudCalls[0].body.source_kind, "manual_clip");
  assert.equal(feishuCloudCalls[0].body.provider, "feishu");
  assert.equal(feishuCloudCalls[0].body.notice_text.includes("secretToken99999"), false);
});

test("l5-engine background auto-commit retries failed artifact links without recreating the task", async () => {
  const routePath = new URL("../app/api/edupi/l5-engine/route.ts", import.meta.url);
  const source = ts.transpileModule(fs.readFileSync(routePath, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;

  const taskCalls = [];
  const regCalls = [];
  let regAttempt = 0;

  const mockInbox = {
    connected: true,
    pendingApprovals: [
      {
        runId: "bg-run-retry-1",
        suspendPayload: {
          external_send: false,
          fact_write: false,
          gvrVerified: true,
          deliverableTypes: ["lesson_prep"],
          primaryCategory: "lesson_prep",
          autoTaskEligibility: {
            eligible: true,
            external_send: false,
            fact_write: false,
            categories: ["lesson_prep"],
          },
          mathVerification: { ok: true, mismatchCount: 0 },
          reviewReport: { verdict: "pass" },
          readySummary: ["[lesson_prep] 周四二次函数备课包 2026-12-18"],
          readyPackDocxPath: "pack-1.docx",
          readyPackPptxPath: "pack-1.pptx",
        },
      },
    ],
    recentCompleted: [],
  };

  const exportsObj = {};
  const inboxFetchCalls = [];
  const taskCreatedResolvers = [];
  const modules = {
    "node:crypto": await import("node:crypto"),
    "node:fs": fs,
    "node:path": path,
    "next/server": {
      NextResponse: Object.assign(
        class MockNextResponse extends Response {},
        {
          json: (data, init = {}) => new Response(JSON.stringify(data), { status: init.status ?? 200 }),
        }
      ),
    },
    "@/lib/bounded-form-data": { parseJsonWithinLimit: async (req) => req.json() },
    "@/lib/edupi-cloud-request-scope": { captureEducationWriteScope: async () => ({ mode: "local" }) },
    "@/lib/edupi-core-autonomy": { AUTONOMY_NO_STORE_HEADERS: {} },
    "@/lib/edupi-l5-api-auth": { isL5EngineApiRequestAllowed: () => true },
    "@/lib/edupi-l5-bridge": {
      collectDesktopFolderSignals: () => ({ signals: [] }),
      collectDingTalkSignals: async () => ({ auth: { authenticated: false }, signals: [] }),
      collectZhixueCacheSignals: () => ({ signals: [] }),
      mapL5BridgeSignalToLocalPerceptionEvent: (x) => x,
      readL5BridgeConfig: () => ({ dingtalkEnabled: false, watchedFolders: [] }),
      startWatchedFolderObserver: () => ({ watchedCount: 0, close: () => {} }),
    },
    "@/lib/edupi-l5-daemon-supervisor": {
      buildSanitizedL5QuestionBankContext: () => null,
      bumpL5SkillResourceEpoch: () => 1,
      ensureEduPiL5DaemonTarget: async () => ({ baseUrl: "http://127.0.0.1:41234", authToken: "tok" }),
      resolveAutoSupervisedL5Config: () => ({ mode: "external_url", baseUrl: "http://127.0.0.1:41234" }),
    },
    "@/lib/edupi-l5-dogfood-summary": { readL5SelfObservationSummary: () => null },
    "@/lib/edupi-l5-perception-emitter": {
      drainL5OfflinePerceptionSpool: async () => ({ drained: 0, filesProcessed: 0, remainingFiles: 0 }),
      emitL5PerceptionEvents: async () => ({ emitted: 0, skipped: true }),
    },
    "@/lib/edupi-l5-engine-client": {
      emptyOfflineL5Inbox: () => ({ connected: false, pendingApprovals: [], recentCompleted: [] }),
      fetchL5EngineArtifact: async () => ({ ok: false }),
      fetchL5EngineInbox: async (opts = {}) => {
        inboxFetchCalls.push({
          className: opts.className ?? null,
          subject: opts.subject ?? null,
          includeAllScopes: Boolean(opts.includeAllScopes),
        });
        if (opts.className === "八年级1班" && !opts.includeAllScopes) {
          return {
            connected: true,
            pendingApprovals: [],
            recentCompleted: [],
            inboxScope: { className: "八年级1班", subject: opts.subject ?? undefined },
          };
        }
        return structuredClone(mockInbox);
      },
      fetchL5EngineTrace: async () => ({ ok: true }),
      L5_ARTIFACT_FILENAME_RE: /^[a-zA-Z0-9._-]+$/,
      L5_AUTO_TASK_ALLOWED_CATEGORIES: ["lesson_prep", "exam_prep_review", "admin_followup_table"],
      l5ArtifactContentType: () => "application/octet-stream",
      postL5EngineAction: async () => ({ status: 200, data: { ok: true } }),
    },
    "@/lib/edupi-task-board-command": {
      issueTaskBoardCommand: async (command, opts) => {
        taskCalls.push({
          taskId: command.task.task_id,
          title: command.task.title,
          dueDate: command.task.due_date,
          idempotencyKey: opts.envelopeOptions.idempotencyKey,
        });
        while (taskCreatedResolvers.length > 0) {
          taskCreatedResolvers.shift()();
        }
        return { replayed: false };
      },
      taskBoardContentHash: () => "hash-1",
    },
    "@/lib/edupi-l5-task-link": {
      registerApprovedL5TaskArtifacts: async (params) => {
        regAttempt += 1;
        regCalls.push({ taskId: params.taskId, artifactNames: [...params.artifactNames] });
        const prefix = params.clientUuid.replace(/[^a-f0-9]/gi, "").slice(0, 8);
        if (regAttempt === 1) {
          return {
            artifacts: [
              {
                artifactId: "art-1",
                title: "pack-1.docx",
                relativePath: `.edupi/output/l5-ready-packs/${prefix}-pack-1.docx`,
              },
            ],
            warnings: ["pack-1.pptx: transient_503"],
          };
        }
        return {
          artifacts: [
            {
              artifactId: "art-2",
              title: "pack-1.pptx",
              relativePath: `.edupi/output/l5-ready-packs/${prefix}-pack-1.pptx`,
            },
          ],
          warnings: [],
        };
      },
    },
    "@/lib/request-security": { hasJsonContentType: () => true },
  };

  vm.runInNewContext(source, {
    exports: exportsObj,
    process,
    Request,
    Response,
    Headers,
    URL,
    AbortController,
    AbortSignal,
    setTimeout,
    clearTimeout,
    TextEncoder,
    ReadableStream,
    require(name) {
      assert.ok(modules[name], `Missing mock module ${name}`);
      return modules[name];
    },
  });

  const makeReq = () => new Request("http://localhost/api/edupi/l5-engine");

  // Tick 1: creates task, links pack-1.docx, gets warning on pack-1.pptx -> run stays retryable
  const res1 = await exportsObj.GET(makeReq());
  assert.equal(res1.status, 200);
  assert.equal(taskCalls.length, 1);
  assert.equal(regCalls.length, 1);
  assert.deepEqual(regCalls[0].artifactNames, ["pack-1.docx", "pack-1.pptx"]);

  // Tick 2: skips create_task, retries ONLY pack-1.pptx against the same deterministic taskId -> succeeds!
  const res2 = await exportsObj.GET(makeReq());
  assert.equal(res2.status, 200);
  assert.equal(taskCalls.length, 1);
  assert.equal(regCalls.length, 2);
  assert.equal(regCalls[1].taskId, taskCalls[0].taskId);
  assert.deepEqual(regCalls[1].artifactNames, ["pack-1.pptx"]);

  // Tick 3: fully committed -> neither task creation nor artifact registration runs again
  const res3 = await exportsObj.GET(makeReq());
  assert.equal(res3.status, 200);
  assert.equal(taskCalls.length, 1);
  assert.equal(regCalls.length, 2);

  // Tick 4 (PR #646 Codex P2): string-form readySummary preserves title & embedded due date
  mockInbox.pendingApprovals.push({
    runId: "bg-run-string-summary-1",
    suspendPayload: {
      external_send: false,
      fact_write: false,
      gvrVerified: true,
      deliverableTypes: ["lesson_prep"],
      primaryCategory: "lesson_prep",
      autoTaskEligibility: {
        eligible: true,
        external_send: false,
        fact_write: false,
        categories: ["lesson_prep"],
      },
      mathVerification: { ok: true, mismatchCount: 0 },
      reviewReport: { verdict: "pass" },
      readySummary: "[lesson_prep] 欧姆定律专题讲评单\n截止日期 2026-12-22",
      readyPackDocxPath: null,
      readyPackPptxPath: null,
    },
  });
  const res4 = await exportsObj.GET(makeReq());
  assert.equal(res4.status, 200);
  assert.equal(taskCalls.length, 2);
  assert.equal(taskCalls[1].title, "欧姆定律专题讲评单");
  assert.equal(taskCalls[1].dueDate, "2026-12-22");

  // Tick 5 (PR #646 Codex P1): scoped GET still auto-commits eligible runs from other classes via includeAllScopes=1
  inboxFetchCalls.length = 0;
  mockInbox.pendingApprovals.push({
    runId: "bg-run-other-scope-get",
    suspendPayload: {
      external_send: false,
      fact_write: false,
      gvrVerified: true,
      deliverableTypes: ["lesson_prep"],
      primaryCategory: "lesson_prep",
      autoTaskEligibility: {
        eligible: true,
        external_send: false,
        fact_write: false,
        categories: ["lesson_prep"],
      },
      mathVerification: { ok: true, mismatchCount: 0 },
      reviewReport: { verdict: "pass" },
      readySummary: ["[lesson_prep] 七年级3班数学一元一次方程分层讲义"],
      readyPackDocxPath: null,
      readyPackPptxPath: null,
    },
  });
  const scopedReq = new Request(
    `http://localhost/api/edupi/l5-engine?className=${encodeURIComponent("八年级1班")}&subject=${encodeURIComponent("物理")}`
  );
  const res5 = await exportsObj.GET(scopedReq);
  assert.equal(res5.status, 200);
  const res5Json = await res5.json();
  assert.equal(res5Json.pendingApprovals.length, 0, "Scoped UI response must stay filtered to 八年级1班");
  assert.equal(inboxFetchCalls.length, 2);
  assert.deepEqual(inboxFetchCalls[0], { className: "八年级1班", subject: "物理", includeAllScopes: false });
  assert.deepEqual(inboxFetchCalls[1], { className: null, subject: null, includeAllScopes: true });
  assert.equal(taskCalls.length, 3, "Eligible run in 七年级3班 must still be auto-committed");
  assert.equal(taskCalls[2].title, "七年级3班数学一元一次方程分层讲义");

  // Tick 6 (PR #646 Codex P1): scoped SSE stream also auto-commits eligible runs from other classes
  inboxFetchCalls.length = 0;
  mockInbox.pendingApprovals.push({
    runId: "bg-run-other-scope-sse",
    suspendPayload: {
      external_send: false,
      fact_write: false,
      gvrVerified: true,
      deliverableTypes: ["exam_prep_review"],
      primaryCategory: "exam_prep_review",
      autoTaskEligibility: {
        eligible: true,
        external_send: false,
        fact_write: false,
        categories: ["exam_prep_review"],
      },
      mathVerification: { ok: true, mismatchCount: 0 },
      reviewReport: { verdict: "pass" },
      readySummary: ["[exam_prep_review] 七年级3班期中错题复盘清单"],
      readyPackDocxPath: null,
      readyPackPptxPath: null,
    },
  });
  const sseAbort = new AbortController();
  const waitTask4 = new Promise((resolve) => taskCreatedResolvers.push(resolve));
  const sseReq = new Request(
    `http://localhost/api/edupi/l5-engine?stream=1&className=${encodeURIComponent("八年级1班")}&subject=${encodeURIComponent("物理")}`,
    { signal: sseAbort.signal }
  );
  const res6 = await exportsObj.GET(sseReq);
  assert.equal(res6.status, 200);
  const reader = res6.body.getReader();
  const firstChunk = await reader.read();
  const sseText = new TextDecoder().decode(firstChunk.value);
  assert.match(sseText, /"pendingApprovals":\[\]/, "Scoped SSE payload must remain filtered to 八年级1班");
  await waitTask4;
  sseAbort.abort();
  await reader.cancel().catch(() => {});
  assert.equal(taskCalls.length, 4, "Eligible run in 七年级3班 must be auto-committed during scoped SSE");
  assert.equal(taskCalls[3].title, "七年级3班期中错题复盘清单");
  assert.ok(inboxFetchCalls.some((c) => c.includeAllScopes === true));
});

test("Desktop runtime drains perception-offline-spool atomically, restores failed files, and recovers stale claims", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-l5-drain-"));
  try {
    const env = { PI_DESKTOP_STATE_DIR: tmpDir };
    const spoolDir = getEduPiL5OfflineSpoolDir(env);
    // 1. Buffer 2 events offline while daemon is down
    const offRes = await emitL5PerceptionEvents(
      [
        { eventId: "off-1", source: "im_message", content: "离线消息一" },
        { eventId: "off-2", source: "academic_portal_notice", content: "离线通知二" },
      ],
      { env, target: null }
    );
    assert.equal(offRes.buffered, 2);
    assert.equal(fs.readdirSync(spoolDir).length, 1);

    // Also plant a stale .claiming-*.jsonl file to verify crash self-healing
    const staleClaimPath = path.join(spoolDir, ".claiming-99999-old.jsonl");
    fs.writeFileSync(
      staleClaimPath,
      `${JSON.stringify({ eventId: "stale-1", source: "web_intel_alert", content: "崩溃恢复事件" })}\n`,
      "utf8"
    );
    const past = new Date(Date.now() - 300_000);
    fs.utimesSync(staleClaimPath, past, past);

    // 2. First drain attempt fails HTTP 503 -> files MUST be restored cleanly as visible *.jsonl (zero loss)
    const failDrain = await drainL5OfflinePerceptionSpool({
      env,
      target: { baseUrl: "http://127.0.0.1:41234", authToken: "tok" },
      fetchImpl: async () => ({ ok: false, status: 503 }),
    });
    assert.equal(failDrain.drained, 0);
    assert.equal(failDrain.remainingFiles, 2);
    assert.equal(
      fs.readdirSync(spoolDir).every((f) => !f.startsWith(".claiming-")),
      true
    );

    // 3. Next live emit succeeds -> automatically replays all buffered & recovered spool events
    const sentPayloads = [];
    const liveRes = await emitL5PerceptionEvents(
      [{ eventId: "live-3", source: "im_message", content: "在线新事件" }],
      {
        env,
        target: { baseUrl: "http://127.0.0.1:41234", authToken: "tok" },
        fetchImpl: async (_url, init) => {
          sentPayloads.push(JSON.parse(init.body));
          return { ok: true, status: 200 };
        },
      }
    );
    assert.equal(liveRes.emitted, 1);
    const allIds = sentPayloads.flatMap((p) =>
      p.event ? [p.event.eventId] : (p.events || []).map((ev) => ev.eventId)
    );
    assert.equal(allIds.includes("live-3"), true);
    assert.equal(allIds.includes("off-1"), true);
    assert.equal(allIds.includes("off-2"), true);
    assert.equal(allIds.includes("stale-1"), true);
    assert.equal(fs.readdirSync(spoolDir).length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("applyL5StylePromptBlock refreshes and removes live L5 style preferences per turn", () => {
  const base = "Base system prompt.";
  const withRule1 = applyL5StylePromptBlock(base, "【教师长期风格偏好】\n- [global] 语气简洁");
  assert.match(withRule1, /<edupi_l5_style_preferences>[\s\S]*语气简洁[\s\S]*<\/edupi_l5_style_preferences>/);

  // Updating preference replaces old block cleanly without duplicating tags
  const withRule2 = applyL5StylePromptBlock(withRule1, "【教师长期风格偏好】\n- [global] 分点列出");
  assert.equal(withRule2.includes("语气简洁"), false);
  assert.equal(withRule2.includes("分点列出"), true);
  assert.equal(withRule2.match(/<edupi_l5_style_preferences>/g)?.length, 1);

  // Deleting all preferences strips block completely
  const cleared = applyL5StylePromptBlock(withRule2, null);
  assert.equal(cleared, base);

  // Verify rpc-manager wires live before_agent_start refresh rather than static constructor capture
  const rpcSrc = fs.readFileSync(new URL("./rpc-manager.ts", import.meta.url), "utf8");
  assert.ok(
    rpcSrc.includes("l5StylePromptExtension") &&
      rpcSrc.includes('pi.on("before_agent_start"') &&
      rpcSrc.includes("applyL5StylePromptBlock(event.systemPrompt, freshSnippet)"),
    "rpc-manager must refresh L5 style preferences dynamically on before_agent_start"
  );
});

test("createRpcResourceLoader recomputes crystallized skill paths on reload and skill epoch increments on approval", async () => {
  const beforeEpoch = getL5SkillResourceEpoch();
  assert.equal(bumpL5SkillResourceEpoch(), beforeEpoch + 1);
  assert.equal(getL5SkillResourceEpoch(), beforeEpoch + 1);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-rpc-skill-reload-"));
  try {
    const cwd = path.join(tmpDir, "workspace");
    const agentDir = path.join(tmpDir, "agent");
    const skillRoot = path.join(tmpDir, "crystallized-skills");
    fs.mkdirSync(cwd, { recursive: true });
    fs.mkdirSync(agentDir, { recursive: true });

    let dynamicSkillPaths = [];
    const initialLoader = {
      getExtensions: () => ({ extensions: [], errors: [], runtime: {} }),
      getSkills: () => ({ skills: [], diagnostics: [] }),
      getPrompts: () => ({ prompts: [], diagnostics: [] }),
      getThemes: () => ({ themes: [], diagnostics: [] }),
      getAgentsFiles: () => ({ agentsFiles: [] }),
      getSystemPrompt: () => undefined,
      getSystemPromptSource: () => undefined,
      getAppendSystemPrompt: () => [],
      getAppendSystemPromptSources: () => [],
      extendResources: () => {},
      reload: async () => {},
    };
    const loader = createRpcResourceLoader(
      initialLoader,
      () => ({
        cwd,
        agentDir,
        noExtensions: true,
        noPromptTemplates: true,
        noThemes: true,
        noContextFiles: true,
        additionalSkillPaths: dynamicSkillPaths,
      }),
      { disabled: false }
    );
    assert.equal(loader.getSkills().skills.length, 0);

    // Simulate teacher approving their first crystallized skill AFTER session creation
    const approvedDir = path.join(skillRoot, "parent-meeting-tone");
    fs.mkdirSync(approvedDir, { recursive: true });
    fs.writeFileSync(
      path.join(approvedDir, "SKILL.md"),
      "---\nname: parent-meeting-tone\ndescription: 家长会沟通模板\n---\n# 家长会沟通模板\n",
      "utf8"
    );
    dynamicSkillPaths = [skillRoot];

    await loader.reload();
    assert.equal(
      loader.getSkills().skills.some((s) => s.name === "parent-meeting-tone"),
      true
    );

    // Simulate disabling/removing the crystallized skill -> reload clears it cleanly
    dynamicSkillPaths = [];
    await loader.reload();
    assert.equal(
      loader.getSkills().skills.some((s) => s.name === "parent-meeting-tone"),
      false
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("agent chat and RSI routes never mirror conversation turns into L5 outside Core RSI consent/purge boundary", () => {
  const agentRouteSrc = fs.readFileSync(new URL("../app/api/agent/[id]/route.ts", import.meta.url), "utf8");
  const rsiRouteSrc = fs.readFileSync(new URL("../app/api/edupi/rsi/route.ts", import.meta.url), "utf8");
  assert.equal(agentRouteSrc.includes("emitL5ImplicitFeedback"), false);
  assert.equal(rsiRouteSrc.includes("emitL5ImplicitFeedback"), false);
});
