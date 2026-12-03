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
  downloadDeliverableToLocal,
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
