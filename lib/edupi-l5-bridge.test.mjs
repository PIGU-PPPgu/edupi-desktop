import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const {
  collectDesktopFolderSignals,
  collectFeishuSignals,
  collectZhixueCacheSignals,
  downloadDeliverableToLocal,
  mapL5BridgeSignalToLocalPerceptionEvent,
  parseFeishuCalendarPayload,
  parseFeishuChatMessages,
  parseFeishuTaskPayload,
  probeFeishuAuth,
  readL5BridgeConfig,
  saveL5BridgeConfig,
  toCloudL5Signal,
} = await jiti.import("./edupi-l5-bridge.ts");

test("collectDesktopFolderSignals captures actionable files, ignores noise & output folder", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-l5-folder-test-"));
  const watchDir = path.join(root, "待交文件");
  const outDir = path.join(watchDir, "EduPi 今日待微调");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(watchDir, "七年级数学期中质量分析表.docx"), "mock-docx-bytes");
  fs.writeFileSync(path.join(watchDir, "祝您周末愉快.txt"), "祝您周末愉快");
  fs.writeFileSync(path.join(watchDir, "~$临时锁文件.docx"), "temp");
  fs.writeFileSync(path.join(outDir, "已导出成品作业.pdf"), "%PDF-1.4");

  try {
    const res = collectDesktopFolderSignals({
      watchedFolders: [watchDir],
      outputFolder: outDir,
      dingtalkEnabled: false,
      lookbackHours: 72,
      lastSyncedAt: null,
    });
    assert.equal(res.signals.length, 1);
    assert.equal(res.signals[0].source_kind, "desktop_folder");
    assert.match(res.signals[0].title, /七年级数学期中质量分析表\.docx/);
    assert.equal(res.signals[0].deliverable_format, "word_docx");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("downloadDeliverableToLocal writes bytes safely and strips path traversal", async () => {
  const outRoot = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-l5-dl-test-"));
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "application/pdf" });
    res.end(Buffer.from("%PDF-1.7\n%EduPi L5 Real Local File Test\n"));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;

  try {
    const saved = await downloadDeliverableToLocal({
      downloadUrl: `http://127.0.0.1:${port}/ready.pdf`,
      fileName: "../../evil/七3班_5.4学案.pdf",
      briefDate: "2026-12-04",
      outputFolder: outRoot,
      openAfterSave: false,
      revealInFinder: false,
    });
    assert.equal(saved.ok, true);
    assert.ok(saved.savedPath.startsWith(path.join(outRoot, "2026-12-04")));
    assert.ok(saved.savedPath.endsWith("七3班_5.4学案.pdf"));
    const bytes = fs.readFileSync(saved.savedPath, "utf8");
    assert.match(bytes, /^%PDF-1\.7/);
  } finally {
    server.close();
    fs.rmSync(outRoot, { recursive: true, force: true });
  }
});

test("Feishu payload parsers filter completed/app/noise items and toCloudL5Signal maps to manual_clip", () => {
  const tasks = parseFeishuTaskPayload({
    ok: true,
    data: {
      items: [
        { guid: "t-1", summary: "上交期中数学质量分析表", due: { timestamp: "1796544000" } },
        { guid: "t-2", summary: "已完成任务", completed_at: "1796500000" },
        { guid: "t-3", summary: "早安各位老师" },
      ],
    },
  });
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].source_kind, "feishu");
  assert.equal(tasks[0].source_ref, "lark_task:t-1");
  const cloudSig = toCloudL5Signal(tasks[0]);
  assert.equal(cloudSig.source_kind, "manual_clip");
  assert.equal(cloudSig.raw_context.provider, "feishu");
  assert.equal(cloudSig.raw_context.original_source_kind, "feishu");

  const localEv = mapL5BridgeSignalToLocalPerceptionEvent(tasks[0]);
  assert.ok(localEv);
  assert.equal(localEv.source, "im_message");
  assert.equal(localEv.sender, "desktop:l5-desk:feishu");

  const cal = parseFeishuCalendarPayload({
    ok: true,
    data: {
      items: [
        { event_id: "e-1", summary: "七年级数学教研会", start_time: { timestamp: "1796544000" } },
      ],
    },
  });
  assert.equal(cal.length, 1);
  assert.equal(cal[0].source_ref, "lark_cal:e-1");

  const msgs = parseFeishuChatMessages("oc_123", "教研群", {
    ok: true,
    data: {
      items: [
        {
          message_id: "m-1",
          sender: { sender_type: "user" },
          body: { content: JSON.stringify({ text: "@_user_1 请在 2026-12-08 前提交公开课教案" }) },
          create_time: "1796544000000",
        },
        {
          message_id: "m-2",
          sender: { sender_type: "app" },
          body: { content: JSON.stringify({ text: "机器人自动回执" }) },
        },
        {
          message_id: "m-3",
          sender: { sender_type: "user" },
          body: { content: JSON.stringify({ text: "明天提交公开课教案初稿" }) },
          create_time: "1796544000000",
        },
      ],
    },
  });
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].due_date, "2026-12-08");
  assert.equal(msgs[0].due_time, null);
  assert.doesNotMatch(msgs[0].summary, /@_user_1/);
  // Relative Chinese deadline without ISO date must stay null so cloud parser handles it instead of defaulting to create_time
  assert.equal(msgs[1].due_date, null);
  assert.equal(msgs[1].due_time, null);
  assert.ok(typeof msgs[1].raw_context.created_date === "string");
});

test("collectZhixueCacheSignals emits strictly class-level aggregates without student names", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-zx-cache-test-"));
  const memDir = path.join(root, ".edupi", "memory");
  fs.mkdirSync(memDir, { recursive: true });
  fs.writeFileSync(
    path.join(memDir, "zhixue_store.json"),
    JSON.stringify({
      built_at: "2026-11-23T08:00:00Z",
      source: { month: "2026-11" },
      class: { name: "七3班", avg_score: 86.5, submit_rate: 0.94, submit_rate_prev: 0.9, fail_count: 2 },
      hw_review: { gap_count: 3 },
      students: [{ name: "张三测试绝不可泄漏", score: 52 }],
    })
  );
  fs.writeFileSync(
    path.join(memDir, "zhixue_insights.json"),
    JSON.stringify({
      built_at: "2026-11-23T08:00:00Z",
      month: "2026-11",
      insights: [{ student: "李四测试绝不可泄漏", text: "分式方程丢分" }],
    })
  );
  const zxDir = path.join(root, ".edupi", "zhixue");
  fs.mkdirSync(zxDir, { recursive: true });
  fs.writeFileSync(
    path.join(zxDir, "sync-snapshot.json"),
    JSON.stringify({
      syncedAt: "2026-11-23T09:00:00Z",
      config: { className: "七3班", month: "2026-11" },
      reports: [{ id: "r1" }, { id: "r2" }],
      students: [{ id: "s1", name: "王五测试绝不可泄漏" }, { id: "s2", name: "赵六测试绝不可泄漏" }, { id: "s3" }],
    })
  );
  try {
    const res = collectZhixueCacheSignals(root);
    assert.equal(res.stats.storeLoaded, true);
    assert.equal(res.stats.insightsCount, 1);
    assert.equal(res.stats.snapshotLoaded, true);
    assert.equal(res.signals.length, 3);
    const snapSig = res.signals.find((s) => s.source_ref.startsWith("zx_snap:"));
    assert.ok(snapSig);
    assert.match(snapSig.title, /七3班/);
    assert.match(snapSig.summary, /报告 2 份/);
    assert.match(snapSig.summary, /学生 3 人/);
    for (const sig of res.signals) {
      assert.equal(sig.due_date, null, "offline Zhixue cache freshness date must not populate due_date");
      assert.equal(sig.raw_context.as_of_date, "2026-11-23");
    }
    const serialized = JSON.stringify(res.signals);
    assert.doesNotMatch(serialized, /张三测试绝不可泄漏|李四测试绝不可泄漏|王五测试绝不可泄漏|赵六测试绝不可泄漏/);
    const localEv = mapL5BridgeSignalToLocalPerceptionEvent(res.signals[0]);
    assert.ok(localEv);
    assert.equal(localEv.source, "zhixue_score_alert");
    assert.equal(localEv.sender, "desktop:l5-desk:zhixue-cache");
    assert.equal(toCloudL5Signal(res.signals[0]).source_kind, "zhixue");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("Phase 16: Feishu read-only perception probes auth/expiry safely, parses post rich-text, redacts PII/tokens, and respects per-channel quotas", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-p16-feishu-"));
  const prevBin = process.env.EDUPI_LARK_BIN;
  const prevCfg = process.env.EDUPI_L5_BRIDGE_CONFIG_PATH;
  const cfgPath = path.join(root, "l5-bridge-config.json");
  process.env.EDUPI_L5_BRIDGE_CONFIG_PATH = cfgPath;

  try {
    // 0. Config isolation via EDUPI_L5_BRIDGE_CONFIG_PATH (never touches real ~/.pi/agent/edupi-l5-config.json)
    const savedCfg = saveL5BridgeConfig({ watchedFolders: [root], outputFolder: root, feishuEnabled: false, dingtalkEnabled: false });
    assert.equal(savedCfg.feishuEnabled, false);
    assert.equal(readL5BridgeConfig().feishuEnabled, false);
    assert.equal(fs.existsSync(cfgPath), true);
    saveL5BridgeConfig({ feishuEnabled: true });

    // 1. Missing binary override -> available: false, authExpired: false (never falls back to host lark-cli)
    process.env.EDUPI_LARK_BIN = path.join(root, "does-not-exist-lark-cli");
    const missingAuth = await probeFeishuAuth();
    assert.equal(missingAuth.available, false);
    assert.equal(missingAuth.authenticated, false);
    assert.equal(missingAuth.authExpired, false);

    // 2. Fresh unlogged lark-cli (no expiry error) -> available: true, authExpired: false, 0 signals
    const unloggedBin = path.join(root, "fake-lark-unlogged.sh");
    fs.writeFileSync(
      unloggedBin,
      '#!/bin/sh\necho \'{"identities":{"bot":{"available":false},"user":{"available":false}}}\'\n',
      { mode: 0o755 }
    );
    process.env.EDUPI_LARK_BIN = unloggedBin;
    const unloggedRes = await collectFeishuSignals(72);
    assert.equal(unloggedRes.auth.available, true);
    assert.equal(unloggedRes.auth.authenticated, false);
    assert.equal(unloggedRes.auth.authExpired, false);
    assert.equal(unloggedRes.signals.length, 0);

    // 3. Transient network error -> authExpired: false, 0 signals
    const netErrBin = path.join(root, "fake-lark-neterr.sh");
    fs.writeFileSync(
      netErrBin,
      '#!/bin/sh\necho "request timed out due to network connection reset" >&2\nexit 1\n',
      { mode: 0o755 }
    );
    process.env.EDUPI_LARK_BIN = netErrBin;
    const netErrRes = await collectFeishuSignals(72);
    assert.equal(netErrRes.auth.available, true);
    assert.equal(netErrRes.auth.authExpired, false);
    assert.equal(netErrRes.signals.length, 0);

    // 4. Definitive token expiry -> authExpired: true + weekly deduped alert mapped to desktop:feishu-auth
    const expiredBin = path.join(root, "fake-lark-expired.sh");
    fs.writeFileSync(
      expiredBin,
      '#!/bin/sh\necho \'{"identities":{"bot":{"available":false,"expired":true,"error":"99991663 tenant_access_token expired"},"user":{"available":false}}}\'\nexit 1\n',
      { mode: 0o755 }
    );
    process.env.EDUPI_LARK_BIN = expiredBin;
    const expiredRes = await collectFeishuSignals(72);
    assert.equal(expiredRes.auth.available, true);
    assert.equal(expiredRes.auth.authenticated, false);
    assert.equal(expiredRes.auth.authExpired, true);
    assert.equal(expiredRes.auth.error?.includes("Command failed"), false, "auth.error must never leak raw execFile command/binary paths");
    assert.equal(expiredRes.auth.error?.includes(root), false, "auth.error must never leak local filesystem path");
    assert.equal(expiredRes.signals.length, 1);
    assert.match(expiredRes.signals[0].source_ref, /^lark-auth-expired:/);
    const expiredLocalEv = mapL5BridgeSignalToLocalPerceptionEvent(expiredRes.signals[0]);
    assert.equal(expiredLocalEv?.sender, "desktop:feishu-auth");
    assert.equal(expiredLocalEv?.source, "academic_portal_notice");

    // 5. Full read-only collection: post rich-text, PII/token redaction, cancelled/deleted skip, quotas & read-only CLI audit
    const invokedLog = path.join(root, "invoked.log");
    const okBin = path.join(root, "fake-lark-ok.mjs");
    fs.writeFileSync(
      okBin,
      `#!/usr/bin/env node
import fs from "node:fs";
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(invokedLog)}, args.join(" ") + "\\n");
const joined = args.join(" ");
if (joined.startsWith("auth status")) {
  console.log(JSON.stringify({ identities: { bot: { available: true }, user: { available: true } } }));
} else if (joined.startsWith("im +chat-list")) {
  console.log(JSON.stringify({ ok: true, data: { items: [{ chat_id: "oc_grade7", name: "初一数学教研组" }] } }));
} else if (joined.startsWith("im +chat-messages-list")) {
  console.log(JSON.stringify({
    ok: true,
    data: {
      items: [
        {
          message_id: "m-post-1",
          msg_type: "post",
          sender: { sender_type: "user" },
          create_time: "1796544000000",
          body: {
            content: JSON.stringify({
              zh_cn: {
                title: "教务处期末排考通知",
                content: [[
                  { tag: "at", user_id: "ou_1", user_name: "林老师" },
                  { tag: "text", text: "请于 2026-12-26 前提交初一数学期末复习学案，联系 13812345678 身份证 440301199001011234 令牌 t-g999secretTokenValue12345" }
                ]]
              }
            })
          }
        },
        {
          message_id: "m-del-1",
          deleted: true,
          sender: { sender_type: "user" },
          body: { content: JSON.stringify({ text: "已撤回的无效通知请提交" }) }
        },
        ...Array.from({ length: 6 }, (_, idx) => ({
          message_id: "m-extra-" + idx,
          sender: { sender_type: "user" },
          create_time: "1796544000000",
          body: { content: JSON.stringify({ text: "教研群补充材料通知第" + (idx + 1) + "条请汇总" }) }
        }))
      ]
    }
  }));
} else if (joined.startsWith("task +get-my-tasks")) {
  console.log(JSON.stringify({
    ok: true,
    data: {
      items: Array.from({ length: 8 }, (_, idx) => ({
        guid: "ft-" + idx,
        summary: "上交期中数学质量分析表第" + (idx + 1) + "项",
        description: idx === 0 ? "联系人 13900001111 Bearer secretBearerToken98765" : "",
        due: { timestamp: "1796544000" }
      }))
    }
  }));
} else if (joined.startsWith("calendar +agenda")) {
  console.log(JSON.stringify({
    ok: true,
    data: {
      items: [
        { event_id: "fc-cancel", status: "cancelled", summary: "已取消的教研会", start_time: { timestamp: "1796544000" } },
        ...Array.from({ length: 5 }, (_, idx) => ({
          event_id: "fc-" + idx,
          summary: "初一数学公开课磨课第" + (idx + 1) + "场",
          location: { name: "三楼教研室" },
          start_time: { timestamp: "1796544000" }
        }))
      ]
    }
  }));
}
`,
      { mode: 0o755 }
    );
    process.env.EDUPI_LARK_BIN = okBin;

    const fullRes = await collectFeishuSignals(72);
    assert.equal(fullRes.auth.authenticated, true);
    assert.equal(fullRes.auth.authExpired, false);
    assert.equal(fullRes.signals.length, 15, "must enforce MAX_FEISHU_SIGNALS=15 cap");
    const taskSigs = fullRes.signals.filter((s) => s.source_ref.startsWith("lark_task:"));
    const calSigs = fullRes.signals.filter((s) => s.source_ref.startsWith("lark_cal:"));
    const msgSigs = fullRes.signals.filter((s) => s.source_ref.startsWith("lark_msg:"));
    assert.ok(taskSigs.length >= 6, "tasks quota must hold");
    assert.ok(calSigs.length >= 4, "calendar quota must not be starved");
    assert.ok(msgSigs.length >= 4, "IM messages quota must not be starved");
    assert.equal(calSigs.some((s) => s.source_ref === "lark_cal:fc-cancel"), false, "cancelled calendar event must be skipped");
    assert.equal(msgSigs.some((s) => s.source_ref === "lark_msg:m-del-1"), false, "deleted IM message must be skipped");

    const postMsg = msgSigs.find((s) => s.source_ref === "lark_msg:m-post-1");
    assert.ok(postMsg, "Feishu post rich-text message must be parsed");
    assert.equal(postMsg.due_date, "2026-12-26");
    assert.match(postMsg.summary, /教务处期末排考通知/);
    assert.match(postMsg.summary, /\[已脱敏手机号\]/);
    assert.match(postMsg.summary, /\[已脱敏证件号\]/);
    assert.match(postMsg.summary, /\[REDACTED_TOKEN\]/);
    const serialized = JSON.stringify(fullRes.signals);
    assert.equal(serialized.includes("13812345678"), false);
    assert.equal(serialized.includes("13900001111"), false);
    assert.equal(serialized.includes("440301199001011234"), false);
    assert.equal(serialized.includes("t-g999secretTokenValue12345"), false);
    assert.equal(serialized.includes("secretBearerToken98765"), false);

    // Audit every CLI invocation was strictly read-only
    const cmds = fs.readFileSync(invokedLog, "utf8").trim().split("\n");
    assert.ok(cmds.length >= 4);
    for (const cmd of cmds) {
      assert.doesNotMatch(cmd, /\b(send|reply|create|update|delete|patch|post|write)\b/i, `unexpected non-readonly lark-cli command: ${cmd}`);
    }
  } finally {
    if (prevBin === undefined) delete process.env.EDUPI_LARK_BIN;
    else process.env.EDUPI_LARK_BIN = prevBin;
    if (prevCfg === undefined) delete process.env.EDUPI_L5_BRIDGE_CONFIG_PATH;
    else process.env.EDUPI_L5_BRIDGE_CONFIG_PATH = prevCfg;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
