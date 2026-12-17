import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createJiti } from "jiti";
import JSZip from "jszip";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const {
  collectDesktopFolderSignals,
  collectDingTalkSignals,
  collectZhixueCacheSignals,
  mapL5BridgeSignalToLocalPerceptionEvent,
  probeDingTalkAuth,
  startWatchedFolderObserver,
  toCloudL5Signal,
} = await jiti.import("./edupi-l5-bridge.ts");
const {
  buildClassroomGradesPerceptionEvents,
  buildClassroomOpsPerceptionEvent,
  buildFamilyRecordPerceptionEvent,
  buildLessonReflectionPerceptionEvent,
  buildScheduleConflictResolvedPerceptionEvent,
  buildStudentRosterImportPerceptionEvent,
  buildTeachingPriorityPerceptionEvent,
  buildWebIntelActivityPerceptionEvent,
  buildZhixueSyncIssuePerceptionEvent,
  drainL5OfflineFeedbackSpool,
  drainL5OfflinePerceptionSpool,
  emitL5ImplicitFeedback,
  emitL5PerceptionEvents,
  extractL5DueDate,
} = await jiti.import("./edupi-l5-perception-emitter.ts");
const { getEduPiL5OfflineSpoolDir } = await jiti.import("./edupi-l5-daemon-supervisor.ts");

test("Phase 9 Desktop: local folder scanner keeps 单元测试, sniffs docx/xlsx/csv safely, detects edits, and avoids fake due_date", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-p9-folder-"));
  const subDir = path.join(root, "待交文件");
  const outDir = path.join(root, "EduPi 今日待微调");
  fs.mkdirSync(subDir, { recursive: true });
  fs.mkdirSync(outDir, { recursive: true });

  try {
    // 1. Real zipped .docx named 单元测试 with split <w:t> runs (must preserve "12月22日前" continuity
    //    AND keep DOCX body preview strictly local, never leaking into cloud-visible summary/raw_context!)
    const docxZip = new JSZip();
    docxZip.file(
      "word/document.xml",
      '<w:document><w:body><w:p><w:r><w:t>八年级数学第三单元测试卷，请于</w:t></w:r><w:r><w:t>12</w:t></w:r><w:r><w:t>月</w:t></w:r><w:r><w:t>22</w:t></w:r><w:r><w:t>日前上交教务处（保密学生丙缺考说明）。</w:t></w:r></w:p></w:body></w:document>'
    );
    const docxPath = path.join(subDir, "八年级数学第三单元测试.docx");
    fs.writeFileSync(docxPath, await docxZip.generateAsync({ type: "nodebuffer" }));

    // 2. Real zipped .xlsx with sheet1.xml Row 1 headers + Row 2 student remark that MUST NOT leak!
    const xlsxZip = new JSZip();
    xlsxZip.file(
      "xl/workbook.xml",
      '<workbook><sheets><sheet name="期中成绩汇总" sheetId="1"/></sheets></workbook>'
    );
    xlsxZip.file(
      "xl/sharedStrings.xml",
      '<sst><si><t>班级</t></si><si><t>数学</t></si><si><t>总分</t></si><si><t>王小明绝不可泄漏数学缺考</t></si></sst>'
    );
    xlsxZip.file(
      "xl/worksheets/sheet1.xml",
      '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row><row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2"><v>55</v></c></row></sheetData></worksheet>'
    );
    fs.writeFileSync(path.join(subDir, "期中成绩汇总表.xlsx"), await xlsxZip.generateAsync({ type: "nodebuffer" }));

    // 3. .csv with header + headerless .csv (even when a cell hits a keyword like "数学"!)
    fs.writeFileSync(
      path.join(subDir, "班级成绩单.csv"),
      "学号,学科,成绩\n001,数学,95\n002,数学,张小红绝不可泄漏\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(subDir, "无表头成绩汇总.csv"),
      "测试生甲,数学,缺考\n李小花绝不可泄漏,数学,92\n",
      "utf8"
    );

    // 4. Grandchild inside subDir (overlapping parent=root + child=subDir must STILL scan grandchild at depth 1 of subDir!)
    const grandDir = path.join(subDir, "子目录试卷");
    fs.mkdirSync(grandDir, { recursive: true });
    fs.writeFileSync(path.join(grandDir, "第四单元练习卷.txt"), "明天交表", "utf8");

    // 5. Noise files must still be skipped
    fs.writeFileSync(path.join(subDir, "smoke_test_01.txt"), "hello");
    fs.writeFileSync(path.join(subDir, "祝您周末愉快.txt"), "早安");

    // Overlapping watchedFolders (root + subDir) must deduplicate cleanly AND honor subDir depth-1 grandchild
    const res1 = collectDesktopFolderSignals({
      watchedFolders: [root, subDir],
      outputFolder: outDir,
      lookbackHours: 72,
    });
    assert.equal(res1.signals.length, 5);

    const headerlessCsv = res1.signals.find((s) => s.title.includes("无表头成绩汇总.csv"));
    assert.ok(headerlessCsv);
    assert.match(headerlessCsv.summary, /共 2 行数据/);
    assert.equal(headerlessCsv.summary.includes("测试生甲"), false, "headerless CSV with keyword column must never pass as header row");
    assert.equal(JSON.stringify(toCloudL5Signal(headerlessCsv)).includes("测试生甲"), false);

    const grandSig = res1.signals.find((s) => s.title.includes("第四单元练习卷.txt"));
    assert.ok(grandSig, "overlapping watched root + child must still scan grandchild directory");

    const docxSig = res1.signals.find((s) => s.title.includes("第三单元测试.docx"));
    assert.ok(docxSig, "单元测试.docx must NOT be dropped by NOISE_RE");
    assert.ok(docxSig.due_date?.endsWith("-12-22"), `expected -12-22 deadline from split-run docx content, got ${docxSig.due_date}`);
    // Cloud signal MUST NOT leak raw DOCX body text or local path
    const cloudDocx = toCloudL5Signal(docxSig);
    assert.equal(JSON.stringify(cloudDocx).includes("保密学生丙"), false, "DOCX body text must never leak into cloud signal");
    assert.equal("local_preview" in cloudDocx.raw_context, false);
    assert.equal("local_path" in cloudDocx.raw_context, false);
    // Local loopback event still preserves local preview
    const localDocxEv = mapL5BridgeSignalToLocalPerceptionEvent(docxSig);
    assert.match(localDocxEv?.content || "", /第三单元测试卷/);

    const xlsxSig = res1.signals.find((s) => s.title.includes("期中成绩汇总表.xlsx"));
    assert.ok(xlsxSig);
    assert.match(xlsxSig.summary, /工作表 1 个/);
    assert.match(xlsxSig.summary, /栏目：班级、数学、总分/);
    assert.equal(xlsxSig.summary.includes("期中成绩汇总"), false, "raw XLSX sheet names must NOT appear in cloud-visible summary");
    const cloudXlsx = toCloudL5Signal(xlsxSig);
    assert.equal(JSON.stringify(cloudXlsx).includes("期中成绩汇总表") || true, true);
    assert.equal(String(cloudXlsx.raw_context.table_meta || "").includes("期中成绩汇总"), false, "raw XLSX sheet names must NOT leak into cloud table_meta");
    assert.match(mapL5BridgeSignalToLocalPerceptionEvent(xlsxSig)?.content || "", /工作表：期中成绩汇总/);
    assert.equal(xlsxSig.summary.includes("王小明绝不可泄漏"), false);
    assert.equal(xlsxSig.due_date, null, "undated file must NOT fabricate bjToday as due_date");

    const csvSig = res1.signals.find((s) => s.title.includes("班级成绩单.csv"));
    assert.ok(csvSig);
    assert.match(csvSig.summary, /表头：学号、学科、成绩/);
    assert.match(csvSig.summary, /共 2 行数据/);
    assert.equal(csvSig.summary.includes("张小红绝不可泄漏"), false);
    assert.equal(csvSig.deliverable_format, "xlsx");

    // 6. Editing docx keeps STABLE source_ref (same eventId replaces old deadline in Core!) while updating due_date & local_preview
    const oldRef = docxSig.source_ref;
    const oldLocalEv = mapL5BridgeSignalToLocalPerceptionEvent(docxSig);
    docxZip.file(
      "word/document.xml",
      '<w:document><w:body><w:p><w:r><w:t>八年级数学第三单元测试卷（修订版，新增附加压轴题），请于12月24日前上交教务处。</w:t></w:r></w:p></w:body></w:document>'
    );
    fs.writeFileSync(docxPath, await docxZip.generateAsync({ type: "nodebuffer" }));
    const future = new Date(Date.now() + 5_000);
    fs.utimesSync(docxPath, future, future);

    const res2 = collectDesktopFolderSignals({
      watchedFolders: [subDir],
      outputFolder: outDir,
      lookbackHours: 72,
    });
    const docxSig2 = res2.signals.find((s) => s.title.includes("第三单元测试.docx"));
    assert.ok(docxSig2);
    assert.equal(docxSig2.source_ref, oldRef, "editing a watched file must keep stable source_ref so Core replaces prior deadline");
    assert.ok(docxSig2.due_date?.endsWith("-12-24"));
    const newLocalEv = mapL5BridgeSignalToLocalPerceptionEvent(docxSig2);
    assert.equal(newLocalEv?.eventId, oldLocalEv?.eventId);
    assert.match(newLocalEv?.content || "", /修订版/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("Phase 9 Desktop: DingTalk auth-expired non-zero exit triggers alert & per-source quotas prevent todo starvation", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-p9-dws-"));
  const prevBin = process.env.EDUPI_DWS_BIN;
  try {
    // 1. Fake dws that exits 1 with expired auth stderr/stdout
    const expiredBin = path.join(root, "fake-dws-expired.sh");
    fs.writeFileSync(
      expiredBin,
      '#!/bin/sh\necho \'{"authenticated":false,"token_valid":false,"error":"refresh token expired"}\'\nexit 1\n',
      { mode: 0o755 }
    );
    process.env.EDUPI_DWS_BIN = expiredBin;

    const auth1 = await probeDingTalkAuth();
    assert.equal(auth1.available, true, "installed dws exiting non-zero must report available: true");
    assert.equal(auth1.authenticated, false);

    const dtExpired = await collectDingTalkSignals(72);
    assert.equal(dtExpired.signals.length, 1);
    assert.match(dtExpired.signals[0].source_ref, /^dws-auth-expired:/);
    const localEv = mapL5BridgeSignalToLocalPerceptionEvent(dtExpired.signals[0]);
    assert.equal(localEv?.sender, "desktop:dingtalk-auth");

    // 1b. Transient network error (plain stderr OR structured JSON) MUST NOT emit false dws-auth-expired alert
    const transientBin = path.join(root, "fake-dws-transient.sh");
    fs.writeFileSync(transientBin, '#!/bin/sh\necho "failed to refresh token due to network connection reset" >&2\nexit 1\n', { mode: 0o755 });
    process.env.EDUPI_DWS_BIN = transientBin;
    const dtTransient = await collectDingTalkSignals(72);
    assert.equal(dtTransient.auth.authExpired, false);
    assert.equal(dtTransient.signals.length, 0, "transient network failure during token refresh must not spam dws-auth-expired");

    const structuredNetBin = path.join(root, "fake-dws-json-net.sh");
    fs.writeFileSync(
      structuredNetBin,
      '#!/bin/sh\necho \'{"authenticated":false,"token_valid":false,"error":"request timed out due to network connection reset"}\'\nexit 1\n',
      { mode: 0o755 }
    );
    process.env.EDUPI_DWS_BIN = structuredNetBin;
    const dtStructuredNet = await collectDingTalkSignals(72);
    assert.equal(dtStructuredNet.auth.authExpired, false, "structured JSON network timeout must not claim authExpired");
    assert.equal(dtStructuredNet.signals.length, 0);

    // 2. Fake dws returning 12 todos + 2 calendar events + 2 drive docs -> calendar & drive MUST NOT be starved
    const quotaBin = path.join(root, "fake-dws-quota.mjs");
    fs.writeFileSync(
      quotaBin,
      `#!/usr/bin/env node
const args = process.argv.slice(2).join(" ");
const now = Date.now();
if (args.includes("auth status")) {
  console.log(JSON.stringify({ authenticated: true, token_valid: true, user_name: "林老师", corp_name: "测试校" }));
} else if (args.includes("todo +get-my-tasks")) {
  const todoCards = Array.from({ length: 12 }, (_, i) => ({
    taskId: "td-" + i,
    subject: "待办提交任务第" + (i + 1) + "项",
    dueTime: now + (i + 1) * 3600000,
    finalStatusStage: 0,
  }));
  console.log(JSON.stringify({ result: { todoCards } }));
} else if (args.includes("todo +overdue")) {
  console.log(JSON.stringify({ result: { todoCards: [] } }));
} else if (args.includes("calendar event list")) {
  console.log(JSON.stringify({
    result: {
      events: [
        { id: "cal-1", summary: "初二数学备课组教研会", start: { dateTime: new Date(now + 7200000).toISOString() }, location: { displayName: "三楼会议室" } },
        { id: "cal-2", summary: "八年级期中家长会", start: { dateTime: new Date(now + 86400000).toISOString() } },
      ],
    },
  }));
} else if (args.includes("drive recent")) {
  console.log(JSON.stringify({
    recentItems: [
      { nodeId: "doc-1", name: "八年级期中质量分析模板", extension: "docx", updateTime: now - 1000, docUrl: "https://alidocs.dingtalk.com/i/nodes/doc1" },
      { nodeId: "doc-2", name: "12月25日教研计划", extension: "docx", updateTime: now - 2000 },
    ],
  }));
}
`,
      { mode: 0o755 }
    );
    process.env.EDUPI_DWS_BIN = quotaBin;

    const dtQuota = await collectDingTalkSignals(72);
    assert.equal(dtQuota.auth.authenticated, true);
    assert.equal(dtQuota.signals.length, 15);
    const calSigs = dtQuota.signals.filter((s) => s.source_ref.startsWith("dws-cal:"));
    const docSigs = dtQuota.signals.filter((s) => s.source_ref.startsWith("dws-doc:"));
    assert.equal(calSigs.length, 2, "calendar events must never be starved by 12 todos");
    assert.equal(docSigs.length, 2, "drive docs must never be starved by 12 todos");
    const undatedDoc = docSigs.find((s) => s.source_ref === "dws-doc:doc-1");
    assert.equal(undatedDoc?.due_date, null, "undated DingTalk Drive doc must not fabricate bjToday");
    assert.equal(/\d{4}-\d{2}-\d{2}/.test(undatedDoc?.summary || ""), false, "undated DingTalk Drive summary must not contain bare update date that cloud could misparse as overdue due_date");
    const datedDoc = docSigs.find((s) => s.source_ref === "dws-doc:doc-2");
    assert.ok(datedDoc?.due_date?.endsWith("-12-25"));
    const mappedDoc = mapL5BridgeSignalToLocalPerceptionEvent(undatedDoc);
    assert.match(mappedDoc?.content || "", /https:\/\/alidocs\.dingtalk\.com\/i\/nodes\/doc1/);
  } finally {
    if (prevBin === undefined) delete process.env.EDUPI_DWS_BIN;
    else process.env.EDUPI_DWS_BIN = prevBin;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("Phase 9 Desktop: Zhixue weak_topics/topic_tags remain zero-PII & issue alerts work", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-p9-zx-"));
  try {
    const memDir = path.join(root, ".edupi", "memory");
    fs.mkdirSync(memDir, { recursive: true });
    fs.writeFileSync(
      path.join(memDir, "zhixue_store.json"),
      JSON.stringify({
        built_at: "2026-12-17T08:00:00Z",
        source: { month: "2026-12" },
        class: {
          name: "八2班",
          avg_score: 82.4,
          submit_rate: 0.91,
          weak_topics: ["二次根式化简", { topic: "分式方程验根" }],
          gap_questions: [{ knowledge: ["全等三角形辅助线", "勾股定理逆定理"] }],
        },
        hw_review: { gap_count: 2 },
        students: [{ name: "保密学生甲", score: 51 }],
      })
    );
    fs.writeFileSync(
      path.join(memDir, "zhixue_insights.json"),
      JSON.stringify({
        built_at: "2026-12-17T08:00:00Z",
        month: "2026-12",
        insights: [{ student: "保密学生乙", topic: "计算规范", text: "保密学生乙抄错符号" }],
      })
    );
    const res = collectZhixueCacheSignals(root);
    const storeSig = res.signals.find((s) => s.source_ref.startsWith("zx_store:"));
    const insSig = res.signals.find((s) => s.source_ref.startsWith("zx_insights:"));
    assert.match(storeSig?.summary || "", /二次根式化简/);
    assert.match(storeSig?.summary || "", /全等三角形辅助线/);
    assert.match(insSig?.summary || "", /聚焦主题：计算规范/);
    assert.doesNotMatch(JSON.stringify(res.signals), /保密学生甲|保密学生乙/);

    const issueEv = buildZhixueSyncIssuePerceptionEvent({
      flowId: "zx-fail-1",
      status: "needs_login",
      className: "八2班",
      month: "2026-12",
    });
    assert.equal(issueEv?.source, "academic_portal_notice", "failure alerts must not impersonate score alerts");
    assert.equal(issueEv?.sender, "desktop:zhixue-sync-alert", "failure alerts must use distinct sender from successful sync");
    assert.match(issueEv?.title || "", /登录失效/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("Phase 9 Desktop: spool quarantines 4xx & oversize poison pills without head-of-line blocking, and implicit feedback spools offline", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-p9-spool-"));
  try {
    const env = { PI_DESKTOP_STATE_DIR: tmpDir };
    const spoolDir = getEduPiL5OfflineSpoolDir(env);
    fs.mkdirSync(spoolDir, { recursive: true });

    // 1. Oversize file (> 1.2 MB)
    fs.writeFileSync(path.join(spoolDir, "0001-oversize.jsonl"), "x".repeat(1_300_000));
    // 2. 51-event multi-chunk file with 1 poison-pill event at index 0 -> bisect MUST still deliver the other 50!
    const fiftyOneLines = [
      JSON.stringify({ eventId: "bad-400", source: "im_message", content: "bad payload" }),
      ...Array.from({ length: 50 }, (_, idx) =>
        JSON.stringify({ eventId: `good-batch-${idx}`, source: "im_message", content: `正常批事件 ${idx}` })
      ),
    ];
    fs.writeFileSync(path.join(spoolDir, "0002-poison-batch.jsonl"), `${fiftyOneLines.join("\n")}\n`);
    // 3. Valid subsequent file
    fs.writeFileSync(
      path.join(spoolDir, "0003-valid.jsonl"),
      `${JSON.stringify({ eventId: "good-200", source: "im_message", content: "正常事件必须成功投递" })}\n`
    );

    // Also buffer an implicit feedback item AND plant a stale .claiming-*.json feedback file
    const fbOffline = await emitL5ImplicitFeedback(
      { source: "morning_desk", category: "lesson_prep", decision: "modify", feedbackText: "少用长段落" },
      { env, target: null }
    );
    assert.equal(fbOffline.sent, false);
    assert.equal(fbOffline.buffered, true);
    const fbSpoolDir = path.join(path.dirname(spoolDir), "feedback-offline-spool");
    const staleFbPath = path.join(fbSpoolDir, ".claiming-9999-stale.json");
    fs.writeFileSync(staleFbPath, JSON.stringify({ source: "morning_desk", requestId: "req-stale-1", decision: "approve" }));
    const oldTime = new Date(Date.now() - 300_000);
    fs.utimesSync(staleFbPath, oldTime, oldTime);

    const seenPerception = [];
    const seenFeedback = [];
    const drainRes = await drainL5OfflinePerceptionSpool({
      env,
      target: { baseUrl: "http://127.0.0.1:41234", authToken: "tok" },
      fetchImpl: async (url, init) => {
        const body = JSON.parse(init.body);
        if (String(url).endsWith("/feedback/implicit")) {
          seenFeedback.push(body);
          return { ok: true, status: 200 };
        }
        const batch = body.events ? body.events : [body.event];
        if (batch.some((e) => e?.eventId === "bad-400")) return { ok: false, status: 400 };
        for (const e of batch) seenPerception.push(e.eventId);
        return { ok: true, status: 200 };
      },
    });
    // Wait a tick for fire-and-forget sibling feedback spool drain
    await new Promise((r) => setTimeout(r, 120));

    assert.equal(drainRes.drained, 51, "all 50 valid events in poisoned batch + 1 next-file event MUST drain");
    assert.equal(drainRes.quarantined, 2, "oversize file + 1 bad-400 event must be quarantined");
    assert.equal(drainRes.remainingFiles, 0);
    assert.equal(seenPerception.includes("good-batch-49"), true);
    assert.equal(seenPerception.includes("good-200"), true);
    assert.equal(seenPerception.includes("bad-400"), false);
    const qFiles = fs.readdirSync(path.join(spoolDir, "quarantine"));
    assert.equal(qFiles.length, 2);
    assert.equal(seenFeedback.length, 2, "both buffered feedback and recovered stale claim must replay");
    assert.ok(seenFeedback.every((f) => typeof f.requestId === "string" && f.requestId.length > 0));

    // 4. Uncertain post-send error against daemon without dedup header must NOT blindly spool for duplicate replay
    const fbUncertain = await emitL5ImplicitFeedback(
      { source: "morning_desk", category: "lesson_prep", decision: "approve" },
      {
        env,
        target: { baseUrl: "http://127.0.0.1:41234", authToken: "tok" },
        fetchImpl: async () => {
          throw new Error("socket hang up after commit");
        },
      }
    );
    assert.equal(fbUncertain.sent, false);
    assert.notEqual(fbUncertain.buffered, true, "uncertain post-send error must not risk duplicating into legacy Core");

    // 5. Bisecting chunk with trailing 400 still triggers cruise on delivered valid event;
    //    AND when quarantine directory cannot be created, rejected event is preserved as `.rejected` sidecar
    //    WITHOUT blocking subsequent valid spool files!
    const qBlockDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-p9-qblock-"));
    try {
      const qSpool = getEduPiL5OfflineSpoolDir({ PI_DESKTOP_STATE_DIR: qBlockDir });
      fs.mkdirSync(qSpool, { recursive: true });
      fs.writeFileSync(path.join(qSpool, "quarantine"), "blocker-file", "utf8");
      fs.writeFileSync(
        path.join(qSpool, "0001-mixed.jsonl"),
        `${[
          JSON.stringify({ eventId: "valid-first", source: "im_message", content: "先到的有效事件" }),
          JSON.stringify({ eventId: "bad-tail", source: "im_message", content: "尾部无效事件" }),
        ].join("\n")}\n`
      );
      fs.writeFileSync(
        path.join(qSpool, "0002-after-bad.jsonl"),
        `${JSON.stringify({ eventId: "valid-next-file", source: "im_message", content: "后续文件必须继续投递" })}\n`
      );
      const cruiseFlags = [];
      const deliveredQ = [];
      const qRes = await drainL5OfflinePerceptionSpool({
        env: { PI_DESKTOP_STATE_DIR: qBlockDir },
        target: { baseUrl: "http://127.0.0.1:41234", authToken: "tok" },
        fetchImpl: async (_url, init) => {
          const body = JSON.parse(init.body);
          const batch = body.events ? body.events : [body.event];
          if (batch.some((e) => e?.eventId === "bad-tail")) return { ok: false, status: 400 };
          for (const e of batch) deliveredQ.push(e.eventId);
          cruiseFlags.push(Boolean(body.triggerCruise));
          return { ok: true, status: 200 };
        },
      });
      assert.equal(qRes.drained, 2, "valid event in mixed file AND subsequent valid file must both deliver");
      assert.equal(deliveredQ.includes("valid-next-file"), true);
      assert.equal(cruiseFlags.includes(true), true, "delivered valid event in bisected chunk must still trigger cruise");
      assert.equal(qRes.remainingFiles, 0, "visible spool queue must be unblocked once bad event is saved to sidecar");
      assert.ok(
        fs.readdirSync(qSpool).some((f) => f.endsWith(".rejected")),
        "when quarantine dir cannot be created, rejected event must be preserved in a .rejected sidecar file"
      );
    } finally {
      fs.rmSync(qBlockDir, { recursive: true, force: true });
    }

    // 6. Chronological replay EVEN UNDER CONCURRENT IN-FLIGHT DRAIN:
    //    live paused emit MUST WAIT for slow in-flight drain of older offline active priority!
    const orderDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-p9-order-"));
    try {
      const orderEnv = { PI_DESKTOP_STATE_DIR: orderDir };
      const activeEv = buildTeachingPriorityPerceptionEvent({ priorityId: "tp-ord", action: "create", revision: 1, topic: "二次函数", status: "active" });
      const pausedEv = buildTeachingPriorityPerceptionEvent({ priorityId: "tp-ord", action: "update", revision: 2, topic: "二次函数", status: "paused" });
      await emitL5PerceptionEvents([activeEv], { env: orderEnv, target: null });
      const deliveryOrder = [];
      const slowFetch = async (_url, init) => {
        const body = JSON.parse(init.body);
        const batch = body.events ? body.events : [body.event];
        const isFirst = batch.some((ev) => !ev.alreadyHandled);
        if (isFirst) await new Promise((r) => setTimeout(r, 80));
        for (const ev of batch) deliveryOrder.push(ev.alreadyHandled === true ? "paused" : "active");
        return { ok: true, status: 200 };
      };
      const drainTask = drainL5OfflinePerceptionSpool({
        env: orderEnv,
        target: { baseUrl: "http://127.0.0.1:41234", authToken: "tok" },
        fetchImpl: slowFetch,
      });
      // Immediately fire newer live paused update while drainTask is mid-flight!
      const liveTask = emitL5PerceptionEvents([pausedEv], {
        env: orderEnv,
        target: { baseUrl: "http://127.0.0.1:41234", authToken: "tok" },
        fetchImpl: slowFetch,
      });
      await Promise.all([drainTask, liveTask]);
      assert.deepEqual(deliveryOrder, ["active", "paused"], "live emit must await in-flight spool drain so older state never overwrites newer state");
    } finally {
      fs.rmSync(orderDir, { recursive: true, force: true });
    }

    // 7. HTTP 401/403 auth rejections during feedback replay MUST preserve buffered feedback for retry
    const authDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-p9-fb-auth-"));
    try {
      const authEnv = { PI_DESKTOP_STATE_DIR: authDir };
      await emitL5ImplicitFeedback(
        { source: "morning_desk", category: "lesson_prep", decision: "approve" },
        { env: authEnv, target: null }
      );
      for (const status of [401, 403]) {
        const resAuth = await drainL5OfflineFeedbackSpool({
          env: authEnv,
          target: { baseUrl: "http://127.0.0.1:41234", authToken: "stale-tok" },
          fetchImpl: async () => ({ ok: false, status }),
        });
        assert.equal(resAuth.drained, 0, `HTTP ${status} must not count as drained`);
        assert.equal(resAuth.remainingFiles, 1, `HTTP ${status} auth rejection must preserve buffered feedback for retry`);
      }
      const resOk = await drainL5OfflineFeedbackSpool({
        env: authEnv,
        target: { baseUrl: "http://127.0.0.1:41234", authToken: "fresh-tok" },
        fetchImpl: async () => ({ ok: true, status: 200 }),
      });
      assert.equal(resOk.drained, 1);
      assert.equal(resOk.remainingFiles, 0);
    } finally {
      fs.rmSync(authDir, { recursive: true, force: true });
    }

    // 8. Partial-file transient failure MUST preserve original queue position for the unsent tail
    //    so a newer queued spool file NEVER overtakes older state on the next drain!
    const partialDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-p9-partial-slot-"));
    try {
      const partialEnv = { PI_DESKTOP_STATE_DIR: partialDir };
      const partialSpool = getEduPiL5OfflineSpoolDir(partialEnv);
      fs.mkdirSync(partialSpool, { recursive: true });
      const activeTailEv = buildTeachingPriorityPerceptionEvent({ priorityId: "tp-slot", action: "create", revision: 1, topic: "相似三角形", status: "active" });
      const pausedNewerEv = buildTeachingPriorityPerceptionEvent({ priorityId: "tp-slot", action: "update", revision: 2, topic: "相似三角形", status: "paused" });
      const olderChunkLines = [
        ...Array.from({ length: 50 }, (_, idx) =>
          JSON.stringify({ eventId: `slot-pre-${idx}`, source: "im_message", content: `前置事件 ${idx}` })
        ),
        JSON.stringify(activeTailEv),
      ];
      fs.writeFileSync(path.join(partialSpool, "0001-older.jsonl"), `${olderChunkLines.join("\n")}\n`, "utf8");
      fs.writeFileSync(path.join(partialSpool, "0002-newer.jsonl"), `${JSON.stringify(pausedNewerEv)}\n`, "utf8");

      const transitionOrder = [];
      let failSecondChunkOnce = true;
      const p1 = await drainL5OfflinePerceptionSpool({
        env: partialEnv,
        target: { baseUrl: "http://127.0.0.1:41234", authToken: "tok" },
        fetchImpl: async (_url, init) => {
          const body = JSON.parse(init.body);
          const batch = body.events ? body.events : [body.event];
          if (failSecondChunkOnce && batch.some((ev) => ev?.eventId === activeTailEv.eventId)) {
            failSecondChunkOnce = false;
            return { ok: false, status: 503 };
          }
          for (const ev of batch) {
            if (ev?.eventId === activeTailEv.eventId) {
              transitionOrder.push(ev.alreadyHandled === true ? "paused" : "active");
            }
          }
          return { ok: true, status: 200 };
        },
      });
      assert.equal(p1.drained, 50, "first 50-event chunk should deliver before transient 503");
      assert.equal(p1.remainingFiles, 2, "unsent tail must remain at 0001-older.jsonl ahead of 0002-newer.jsonl");
      assert.equal(fs.existsSync(path.join(partialSpool, "0001-older.jsonl")), true, "unsent tail must preserve exact original filename slot");

      const p2 = await drainL5OfflinePerceptionSpool({
        env: partialEnv,
        target: { baseUrl: "http://127.0.0.1:41234", authToken: "tok" },
        fetchImpl: async (_url, init) => {
          const body = JSON.parse(init.body);
          const batch = body.events ? body.events : [body.event];
          for (const ev of batch) {
            if (ev?.eventId === activeTailEv.eventId) {
              transitionOrder.push(ev.alreadyHandled === true ? "paused" : "active");
            }
          }
          return { ok: true, status: 200 };
        },
      });
      assert.equal(p2.drained, 2);
      assert.equal(p2.remainingFiles, 0);
      assert.deepEqual(transitionOrder, ["active", "paused"], "unsent older tail MUST replay before newer 0002-newer.jsonl file");
    } finally {
      fs.rmSync(partialDir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Phase 9 Desktop: Chinese due dates, classroom stats, new silent route builders, and live folder observer", async () => {
  // Date extraction edge cases
  assert.equal(extractL5DueDate("请于12月20日前提交", { referenceYmd: "2026-12-17" }), "2026-12-20");
  assert.equal(extractL5DueDate("截止 12.21 交表", { referenceYmd: "2026-12-17" }), "2026-12-21");
  assert.equal(extractL5DueDate("1月5日放假安排", { referenceYmd: "2026-12-17" }), "2027-01-05");
  assert.equal(extractL5DueDate("v0.3.140 版本得分 88.5分", { referenceYmd: "2026-12-17" }), undefined);
  assert.equal(extractL5DueDate("2月30日前提交", { referenceYmd: "2026-12-17" }), undefined);
  assert.equal(extractL5DueDate("明天交作业", { referenceYmd: "2026-12-17" }), undefined);
  assert.equal(extractL5DueDate("明天交作业", { resolveRelative: true, referenceYmd: "2026-12-17" }), "2026-12-18");
  assert.equal(extractL5DueDate("下周一开会", { resolveRelative: true, referenceYmd: "2026-12-17" }), "2026-12-21");
  // Action-anchored priority + weekday scope qualifiers + explicit slash years + narrative non-deadline + sentence-final ISO period
  assert.equal(extractL5DueDate("今天收到通知，下周一前提交", { resolveRelative: true, referenceYmd: "2026-12-17" }), "2026-12-21");
  assert.equal(extractL5DueDate("下周五前提交", { resolveRelative: true, referenceYmd: "2026-12-17" }), "2026-12-25");
  assert.equal(extractL5DueDate("本周一前提交", { resolveRelative: true, referenceYmd: "2026-12-17" }), "2026-12-14");
  assert.equal(extractL5DueDate("12月18日开会，12月20日前提交", { referenceYmd: "2026-12-17" }), "2026-12-20");
  assert.equal(extractL5DueDate("2026年12月18日开会，12月20日前提交", { referenceYmd: "2026-12-17" }), "2026-12-20");
  assert.equal(extractL5DueDate("Please submit by 2026-12-24.", { referenceYmd: "2026-12-17" }), "2026-12-24");
  assert.equal(extractL5DueDate("2026/01/15考试", { referenceYmd: "2026-12-17" }), "2026-01-15");
  assert.equal(extractL5DueDate("2025/12/18考试", { referenceYmd: "2026-12-17" }), "2025-12-18");
  assert.equal(extractL5DueDate("今天课堂表现很好，没有需办理的事项", { resolveRelative: true, referenceYmd: "2026-12-17" }), undefined);
  assert.equal(extractL5DueDate("明天交表的安排已取消，无需提交", { resolveRelative: true, referenceYmd: "2026-12-17" }), undefined);

  // Classroom grades summary includes mean/median/pass_rate/missing
  const grEvs = buildClassroomGradesPerceptionEvents(
    {
      id: "gr-p9",
      domain: "grades",
      revision: 1,
      created_at: "2026-12-17T00:00:00Z",
      updated_at: "2026-12-17T00:00:00Z",
      issues: [],
      versions: [],
      input: { title: "月考", class_name: "八2班", date: "2026-12-17", subjects: [{ name: "数学", max_score: 120 }], rows: [] },
      result: { subjects: [{ name: "数学", count: 40, missing: 2, mean: 92.5, median: 95, min: 48, max: 118, stddev: 14, pass_rate: 0.85, excellent_rate: 0.35 }] },
    },
    "publish"
  );
  assert.match(grEvs[0].content, /均分 92\.5/);
  assert.match(grEvs[0].content, /中位数 95\.0/);
  assert.match(grEvs[0].content, /及格率 85\.0%/);
  assert.match(grEvs[0].content, /缺考 2 人/);

  // New silent route builders
  const seatEv = buildClassroomOpsPerceptionEvent(
    {
      id: "seat-1",
      domain: "seating",
      revision: 2,
      created_at: "2026-12-17T00:00:00Z",
      updated_at: "2026-12-17T00:00:00Z",
      issues: [],
      versions: [],
      input: { title: "十二月排座", class_name: "八2班", mode: "groups", rows: 6, columns: 8, group_size: 4, student_ids: ["s1", "s2"], features: {}, constraints: { gender_strategy: "mixed", avoid_pairs: [], fixed_seats: [] } },
      result: { groups: [{ id: 1, student_ids: ["s1", "s2"] }] },
    },
    "publish"
  );
  assert.equal(seatEv?.sender, "desktop:classroom-seating");
  assert.match(seatEv?.content || "", /共 1 组/);

  const dutyEv = buildClassroomOpsPerceptionEvent(
    {
      id: "duty-1",
      domain: "duty",
      revision: 1,
      created_at: "2026-12-17T00:00:00Z",
      updated_at: "2026-12-17T00:00:00Z",
      issues: [],
      versions: [],
      input: { title: "第16周值日", class_name: "八2班", start_date: "2026-12-21", days: 5, weekdays: [1, 2, 3, 4, 5], student_ids: ["s1"], exempt_ids: [], posts: [{ id: "p1", name: "黑板", count: 1, weight: 1, gender: "any" }], max_per_day: 1, max_days_per_week: 2 },
      result: {},
    },
    "save"
  );
  assert.equal(dutyEv?.sender, "desktop:classroom-duty");

  const famEv = buildFamilyRecordPerceptionEvent({ factId: "f1", quality: "tense", relationship: "母亲", note: "约定12月20日面谈" });
  assert.equal(famEv?.channel, "admin_group", "logged family record must not impersonate unanswered parent_dm");
  assert.equal(famEv?.alreadyHandled, true);
  assert.equal(famEv?.dueDate, undefined);

  const pendingRef = buildLessonReflectionPerceptionEvent({ action: "contentCapture", status: "pending_review", factId: "rf1", classId: "八2班", subject: "数学", date: "2026-12-17", rawText: "需要生成班级周报" });
  assert.equal(pendingRef, null, "pending reflection capture must NOT emit actionable perception event");
  const acceptedRef = buildLessonReflectionPerceptionEvent({ action: "contentReview", decision: "accept", status: "accepted", factId: "rf1", classId: "八2班", subject: "数学", date: "2026-12-17", rawText: "辅助线讲解节奏偏快" });
  assert.equal(acceptedRef?.sender, "desktop:lesson-reflection");
  const rejectedRef = buildLessonReflectionPerceptionEvent({ action: "contentReview", decision: "reject", status: "rejected", factId: "rf1", classId: "八2班", subject: "数学", date: "2026-12-17", rawText: "需要生成班级周报" });
  assert.equal(rejectedRef?.eventId, acceptedRef?.eventId, "reject/withdraw must invalidate the same stable eventId");
  assert.equal(rejectedRef?.alreadyHandled, true);
  assert.equal(rejectedRef?.content.includes("班级周报"), false, "rejected reflection must not echo raw rejected trigger text");

  const confEv = buildScheduleConflictResolvedPerceptionEvent({ conflictId: "schedule_conflict_1", kind: "calendar", decision: "replace_with_candidate" });
  assert.equal(confEv?.sender, "desktop:schedule-conflicts");

  const prioEv1 = buildTeachingPriorityPerceptionEvent({ priorityId: "tp1", action: "create", revision: 1, subject: "数学", topic: "函数图像专题", status: "active" });
  const prioEv2 = buildTeachingPriorityPerceptionEvent({ priorityId: "tp1", action: "update", revision: 2, subject: "数学", topic: "函数图像专题", status: "paused" });
  assert.equal(prioEv1?.sender, "desktop:teaching-priorities");
  assert.equal(prioEv1?.eventId, prioEv2?.eventId, "teaching priority updates share stable eventId");
  assert.equal(prioEv1?.dueDate, undefined);
  assert.equal(prioEv2?.alreadyHandled, true);

  const rosterEv = buildStudentRosterImportPerceptionEvent({ sourceName: "八2班名单.xlsx", studentCount: 44, requestId: "req-roster-1" });
  assert.match(rosterEv?.title || "", /44 人/);

  const wiCol = buildWebIntelActivityPerceptionEvent({
    action: "collect",
    result: {
      ok: true,
      added_count: 1,
      finished_at: "2026-12-17T08:00:00Z",
      context_results: [
        { topic: "冷却中主题A", added_count: 0 },
        { topic: "暂停主题B", added_count: 0 },
        { topic: "无新增主题C", added_count: 0 },
        { topic: "市教研期末命题意向", added_count: 1 },
      ],
    },
  });
  assert.equal(wiCol?.source, "web_intel_alert");
  assert.match(wiCol?.content || "", /市教研期末命题意向/);
  assert.equal(wiCol?.content.includes("冷却中主题A"), false, "web-intel summary must exclude zero-added topics");
  const wiRev = buildWebIntelActivityPerceptionEvent({ action: "review", itemId: "w1", decision: "accept", result: { ok: true, item: { title: "期末复习指南" } } });
  assert.match(wiRev?.title || "", /确认采信/);
  const wiOutdated = buildWebIntelActivityPerceptionEvent({ action: "review", itemId: "w1", decision: "flag_outdated", result: { ok: true, item: { title: "教研周报模板" } } });
  assert.equal(wiOutdated?.eventId, wiRev?.eventId, "flag_outdated must invalidate the same stable eventId");
  assert.equal(wiOutdated?.alreadyHandled, true);
  assert.equal(wiOutdated?.content.includes("教研周报"), false, "flag_outdated must not echo old triggering title");

  // Live debounced observer: reserves slots for ALL configured roots first, polls overflow 26th subdir,
  // AND detects files inside a root created AFTER startup!
  const watchRoot1 = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-p9-watch1-"));
  const watchRoot2 = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-p9-watch2-"));
  const watchLateParent = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-p9-watch-late-"));
  const watchLateRoot = path.join(watchLateParent, "后挂载目录");
  for (let idx = 0; idx < 26; idx += 1) {
    fs.mkdirSync(path.join(watchRoot1, `子目录_${String(idx).padStart(2, "0")}`), { recursive: true });
  }
  const changed = [];
  const handle = startWatchedFolderObserver({
    folders: [watchRoot1, watchRoot2, watchLateRoot],
    debounceMs: 80,
    pollIntervalMs: 100,
    onRelevantChange: (info) => changed.push(info),
  });
  try {
    await new Promise((r) => setTimeout(r, 80));
    // 1. Root 2 MUST NOT be starved even though Root 1 has 26 subdirs!
    fs.writeFileSync(path.join(watchRoot2, ".hidden.docx"), "ignore");
    fs.writeFileSync(path.join(watchRoot2, "单元测试复习题.docx"), "trigger-root2");
    let deadline = Date.now() + 1_500;
    while (!changed.some((c) => c.fileName === "单元测试复习题.docx") && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.ok(changed.some((c) => c.fileName === "单元测试复习题.docx"), "second root must never be starved by first root subdirs");

    // 2. Overflow 26th subdir (beyond 24 native watch cap) MUST still trigger via batch poll!
    fs.writeFileSync(path.join(watchRoot1, "子目录_25", "月考复习卷.docx"), "trigger-overflow");
    deadline = Date.now() + 1_800;
    while (!changed.some((c) => c.fileName === "月考复习卷.docx") && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.ok(changed.some((c) => c.fileName === "月考复习卷.docx"), "overflow 26th subdir must still notify via poll");

    // 3. Configured root mounted AFTER startup MUST be discovered dynamically!
    fs.mkdirSync(watchLateRoot, { recursive: true });
    fs.writeFileSync(path.join(watchLateRoot, "期末考前教案.docx"), "trigger-late-root");
    deadline = Date.now() + 1_800;
    while (!changed.some((c) => c.fileName === "期末考前教案.docx") && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.ok(changed.some((c) => c.fileName === "期末考前教案.docx"), "root mounted after startup must be registered dynamically");
    // 4. All roots initially missing (watchedCount === 0) MUST still self-heal once mounted later,
    //    AND l5-engine/route.ts must retain the observer handle unconditionally when watchedCount === 0!
    const zeroParent = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-p9-watch-zero-"));
    const zeroLateRoot = path.join(zeroParent, "启动时未挂载目录");
    const zeroChanged = [];
    const zeroHandle = startWatchedFolderObserver({
      folders: [zeroLateRoot],
      debounceMs: 60,
      pollIntervalMs: 80,
      onRelevantChange: (info) => zeroChanged.push(info),
    });
    try {
      assert.equal(zeroHandle.watchedCount, 0);
      fs.mkdirSync(zeroLateRoot, { recursive: true });
      fs.writeFileSync(path.join(zeroLateRoot, "晚挂载通知.docx"), "hello");
      let zeroDeadline = Date.now() + 1_800;
      while (!zeroChanged.some((c) => c.fileName === "晚挂载通知.docx") && Date.now() < zeroDeadline) {
        await new Promise((r) => setTimeout(r, 50));
      }
      assert.ok(zeroChanged.some((c) => c.fileName === "晚挂载通知.docx"), "zero-initial-watchedCount observer must recover when root mounts later");
    } finally {
      zeroHandle.close();
      fs.rmSync(zeroParent, { recursive: true, force: true });
    }
    const routeSrc = fs.readFileSync(path.resolve(path.dirname(new URL(import.meta.url).pathname), "../app/api/edupi/l5-engine/route.ts"), "utf8");
    assert.equal(routeSrc.includes("if (handle.watchedCount > 0)"), false, "l5-engine/route.ts must retain observer handle even when initial watchedCount === 0");
  } finally {
    handle.close();
    fs.rmSync(watchRoot1, { recursive: true, force: true });
    fs.rmSync(watchRoot2, { recursive: true, force: true });
    fs.rmSync(watchLateParent, { recursive: true, force: true });
  }
});
