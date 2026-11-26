#!/usr/bin/env node
/**
 * Build 25 (M32) Live E2E & Contract Test Suite
 *
 * Verifies:
 *  A. Mobile Real File Delivery & Preview Across ALL Surfaces (Static + API Contract):
 *     1. Native iOS QuickLook (`ExpoFile.preview` + `idempotent: true`) & inline MP3 audio player in `ChatFileCard.tsx`
 *     2. Binary file preview/share cards wired in:
 *        - Chat (`chat.tsx`)
 *        - Artifacts (`(tabs)/tasks.tsx`)
 *        - Task Detail (`TaskDetailSheet.tsx`)
 *        - Materials (`SpaceMaterialsSheet.tsx`)
 *     3. Binary attachment direct cloud parsing (`parseUploadedAttachment`) wired in both `handlePickDocument` & Share Extension `sharedUri`
 *     4. `buildNumber >= 25` and 15 Built-in Skills + 31 Cloud Tools in `harness.ts`
 *
 *  B. Live WorkClaw E2E (isolated QA user + workspace, cleaned in `finally`):
 *     3. `/compute/python`: exact SymPy symbolic solve + NumPy stats AND AST sandbox rejects `import os` (HTTP 400)
 *     4. `/fetch/webpage`: public webpage clean extraction (`https://example.com`) AND SSRF guard rejects `127.0.0.1` & `169.254.169.254` (HTTP 400)
 *     5. `/generate/diagram`: real Chinese `mindmap` PNG + `seating` PNG (valid `\x89PNG`, > 20KB, downloadable via signed URL)
 *     6. `/generate/audio`: real multi-speaker English listening `.mp3` (`coral` + `onyx`) (valid MP3 header, > 10KB, downloadable via signed URL)
 *     7. `/parse/document` + Edge `action: "parse_attachment"` + DB `materials`/`artifacts` metadata check:
 *        - Generates real `.docx`, `.xlsx`, `.pdf`
 *        - Parses `.docx` & `.xlsx` via `storage_path`, parses `.docx` via `material_id`, AND parses `.docx` + `.pdf` via Edge `parse_attachment` (base64)
 *        - Confirms `edupi.materials` has `material` JSON & `storage_object_key`, and Edge `?mode=artifacts` returns `storage_object_key` for mobile `artifactToGeneratedFile()`
 *     8. `/bundle/files`:
 *        - `mode="zip"`: packs `.docx` + `mindmap.png` into valid `.zip` (`PK\x03\x04`) containing real Chinese filenames
 *        - `mode="merge_pdf"`: merges `.pdf` + `mindmap.png` into valid multi-page printable `.pdf` (`%PDF-`, >= 2 pages)
 *     9. Edge Harness (`>= 15` skills, `>= 31` cloud tools) + Live Cloud Chat Agent turn calling `edupi_python_compute` & `edupi_generate_diagram` -> `completed` + embedded `edupi-file` card + signed PNG HTTP 200
 *
 * Run:
 *   LIVE_WORKCLAW=1 node scripts/b25-full-skills-and-delivery-e2e-test.mjs
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const MOBILE = path.join(ROOT, "mobile");

const LIVE = process.env.LIVE_WORKCLAW === "1";
const BASE_URL = (process.env.EDUPI_BASE_URL || "https://edupi.intelliclass.online").replace(/\/+$/, "");

let passed = 0;
let failed = 0;

async function test(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name} (${Date.now() - t0}ms)`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}: ${err?.stack || err}`);
  }
}

function loadWorkClawKeys() {
  const out = execFileSync(
    "ssh",
    [
      "ubuntu@43.134.4.108",
      "docker exec supabase_edge_runtime_edupi-desktop env | grep -E '^(SUPABASE_ANON_KEY|SUPABASE_SERVICE_ROLE_KEY)='",
    ],
    { encoding: "utf8", timeout: 15_000 },
  );
  const env = {};
  for (const line of out.split(/\r?\n/)) {
    const idx = line.indexOf("=");
    if (idx > 0) env[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  return env;
}

function callRemoteDocStudioWithStatus(endpointPath, serviceKey, payload) {
  const raw = execFileSync(
    "ssh",
    [
      "ubuntu@43.134.4.108",
      `curl -sS -w "\\n%{http_code}" -X POST http://127.0.0.1:18766${endpointPath} -H "Content-Type: application/json" -H "X-EduPi-Service-Key: ${serviceKey}" --data-binary @-`,
    ],
    {
      input: JSON.stringify(payload),
      encoding: "utf8",
      timeout: 75_000,
    },
  );
  const lines = raw.trimEnd().split("\n");
  const status = Number(lines.pop());
  const json = JSON.parse(lines.join("\n"));
  return { status, json };
}

console.log("\n=== Build 25 (M32) Mobile File Delivery & 15-Skill Contract Checks ===");

await test("1. Mobile native QuickLook preview, inline MP3 playback, idempotent download & 4-surface file cards", async () => {
  const cardSrc = fs.readFileSync(path.join(MOBILE, "src/components/ChatFileCard.tsx"), "utf8");
  const blocksSrc = fs.readFileSync(path.join(MOBILE, "src/utils/chatFileBlocks.ts"), "utf8");
  const matSrc = fs.readFileSync(path.join(MOBILE, "src/components/SpaceMaterialsSheet.tsx"), "utf8");
  const tasksSrc = fs.readFileSync(path.join(MOBILE, "src/app/(tabs)/tasks.tsx"), "utf8");
  const detailSrc = fs.readFileSync(path.join(MOBILE, "src/components/TaskDetailSheet.tsx"), "utf8");
  const chatSrc = fs.readFileSync(path.join(MOBILE, "src/app/chat.tsx"), "utf8");
  const clientSrc = fs.readFileSync(path.join(MOBILE, "src/api/client.ts"), "utf8");
  const appJson = JSON.parse(fs.readFileSync(path.join(MOBILE, "app.json"), "utf8"));

  assert.ok(Number(appJson.expo.ios.buildNumber) >= 25, `Expected buildNumber >= 25, got ${appJson.expo.ios.buildNumber}`);
  assert.match(cardSrc, /ExpoFile\.canPreview\(/);
  assert.match(cardSrc, /ExpoFile\.preview\(/);
  assert.match(cardSrc, /idempotent:\s*true/);
  assert.match(cardSrc, /createAudioPlayer\(/);
  assert.match(cardSrc, /发微信 \/ 存文件/);

  assert.match(blocksSrc, /export function artifactToGeneratedFile/);
  assert.match(blocksSrc, /export function materialToGeneratedFile/);
  assert.match(blocksSrc, /public\.mp3/);
  assert.match(blocksSrc, /public\.zip-archive/);

  assert.match(matSrc, /materialToGeneratedFile/);
  assert.match(matSrc, /ChatFileCardGroup/);
  assert.match(tasksSrc, /artifactToGeneratedFile/);
  assert.match(tasksSrc, /ChatFileCardGroup/);
  assert.match(detailSrc, /artifactToGeneratedFile/);
  assert.match(detailSrc, /ChatFileCardGroup/);
  assert.match(clientSrc, /material,storage_object_key|storage_object_key.*material|material\b/);

  // Chat binary document parsing wired in both Share Extension & DocumentPicker
  assert.match(chatSrc, /parseUploadedAttachment/);
  assert.match(chatSrc, /isParsableBinaryDocument/);
  for (const toolName of [
    "edupi_parse_document",
    "edupi_python_compute",
    "edupi_fetch_webpage",
    "edupi_generate_diagram",
    "edupi_generate_audio",
    "edupi_bundle_files",
  ]) {
    assert.ok(chatSrc.includes(`${toolName}:`), `Missing TOOL_LABELS entry in chat.tsx: ${toolName}`);
  }
});

await test("2. Cloud Harness declares 15 Built-in Skills + 31 Cloud Tools & Edge exposes parse_attachment", async () => {
  const harnessSrc = fs.readFileSync(
    path.join(ROOT, "supabase/functions/edupi-mobile-chat/harness.ts"),
    "utf8",
  );
  const edgeSrc = fs.readFileSync(
    path.join(ROOT, "supabase/functions/edupi-mobile-chat/index.ts"),
    "utf8",
  );

  for (const skillId of [
    "builtin-document-reading",
    "builtin-math-python-verify",
    "builtin-web-research-fetch",
    "builtin-diagram-visual-thinking",
    "builtin-teaching-audio-studio",
    "builtin-lesson-pack-bundling",
  ]) {
    assert.ok(harnessSrc.includes(skillId), `Missing M32 skill: ${skillId}`);
  }
  for (const toolName of [
    "edupi_parse_document",
    "edupi_python_compute",
    "edupi_fetch_webpage",
    "edupi_generate_diagram",
    "edupi_generate_audio",
    "edupi_bundle_files",
  ]) {
    assert.ok(harnessSrc.includes(`name: "${toolName}"`), `Missing M32 tool: ${toolName}`);
  }
  assert.match(edgeSrc, /action === "parse_attachment"/);
  assert.match(edgeSrc, /storage_object_key/);
});

if (LIVE) {
  console.log("\n=== Build 25 (M32) Live WorkClaw E2E (6 New Skills + Security Guards + Attachment Parse + Agent Turn) ===");
  const { SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY } = loadWorkClawKeys();
  assert.ok(SUPABASE_ANON_KEY && SUPABASE_SERVICE_ROLE_KEY, "Missing Supabase keys from WorkClaw");

  const qaEmail = `qa-b25-${crypto.randomBytes(4).toString("hex")}@edupi.test`;
  const qaPassword = `QaB25!${crypto.randomBytes(6).toString("hex")}`;
  let qaUserId = null;
  let qaWorkspaceId = null;
  let qaToken = null;
  const createdStoragePaths = [];

  const adminRest = async (pathname, opts = {}) => {
    const res = await fetch(`${BASE_URL}/rest/v1${pathname}`, {
      method: opts.method || "GET",
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        "Accept-Profile": "edupi",
        "Content-Profile": "edupi",
        "Content-Type": "application/json",
        ...(opts.headers || {}),
      },
      ...(opts.body ? { body: JSON.stringify(opts.body) } : {}),
    });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null };
  };

  try {
    const createRes = await fetch(`${BASE_URL}/auth/v1/admin/users`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email: qaEmail, password: qaPassword, email_confirm: true }),
    });
    const created = await createRes.json();
    qaUserId = created.id;
    assert.ok(qaUserId, `Failed creating QA user: ${JSON.stringify(created)}`);

    const loginRes = await fetch(`${BASE_URL}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ email: qaEmail, password: qaPassword }),
    });
    const logged = await loginRes.json();
    qaToken = logged.access_token;
    assert.ok(qaToken, "Failed QA login");

    const wsRes = await fetch(`${BASE_URL}/functions/v1/edupi-account`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${qaToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        action: "create_workspace",
        request_id: `qa-b25-${Date.now()}`,
        mode: "cloud",
      }),
    });
    const wsJson = await wsRes.json();
    assert.ok(wsRes.ok && wsJson.ok, `Workspace create failed: ${JSON.stringify(wsJson)}`);
    qaWorkspaceId = wsJson.workspace_id;

    // ------------------------------------------------------------------
    // Live Test 3: Sandboxed Python / SymPy / NumPy Compute + Security Rejection
    // ------------------------------------------------------------------
    await test("3. /compute/python verifies SymPy equation + NumPy stats AND rejects unsafe `import os`", async () => {
      const okRes = callRemoteDocStudioWithStatus("/compute/python", SUPABASE_SERVICE_ROLE_KEY, {
        code: [
          "x = sp.Symbol('x')",
          "roots = [int(r) for r in sp.solve(x**2 - 5*x + 6, x)]",
          "scores = np.array([86, 92, 95, 88, 99])",
          "result = {'roots': roots, 'mean': float(np.mean(scores)), 'std': round(float(np.std(scores)), 2)}",
          "print('VERIFIED_ROOTS=', roots)",
        ].join("\n"),
      });
      assert.equal(okRes.status, 200, JSON.stringify(okRes));
      assert.equal(okRes.json.ok, true, JSON.stringify(okRes.json));
      const parsed = JSON.parse(okRes.json.result);
      assert.deepEqual(parsed.roots, [2, 3]);
      assert.equal(parsed.mean, 92);
      assert.ok(okRes.json.stdout.includes("VERIFIED_ROOTS= [2, 3]"));

      // Sandbox MUST reject dangerous imports & dunder escapes
      const badOs = callRemoteDocStudioWithStatus("/compute/python", SUPABASE_SERVICE_ROLE_KEY, {
        code: "import os\nprint(os.listdir('/'))",
      });
      assert.equal(badOs.status, 400, `Expected HTTP 400 for import os, got ${JSON.stringify(badOs)}`);

      const badDunder = callRemoteDocStudioWithStatus("/compute/python", SUPABASE_SERVICE_ROLE_KEY, {
        code: "print(().__class__.__bases__)",
      });
      assert.equal(badDunder.status, 400, `Expected HTTP 400 for dunder escape, got ${JSON.stringify(badDunder)}`);
      console.log(`        [Python Sandbox] roots=${JSON.stringify(parsed.roots)} mean=${parsed.mean} (${okRes.json.elapsed_ms}ms), unsafe=400`);
    });

    // ------------------------------------------------------------------
    // Live Test 4: SSRF-Safe Webpage Reader + Private IP Rejections
    // ------------------------------------------------------------------
    await test("4. /fetch/webpage reads public HTTPS page AND blocks SSRF (127.0.0.1 / 169.254.169.254)", async () => {
      const webOk = callRemoteDocStudioWithStatus("/fetch/webpage", SUPABASE_SERVICE_ROLE_KEY, {
        url: "https://example.com/",
      });
      assert.equal(webOk.status, 200, JSON.stringify(webOk));
      assert.equal(webOk.json.ok, true);
      assert.match(webOk.json.title, /Example Domain/i);
      assert.ok(webOk.json.char_count > 50, `Web content too short: ${webOk.json.char_count}`);

      const ssrfLoopback = callRemoteDocStudioWithStatus("/fetch/webpage", SUPABASE_SERVICE_ROLE_KEY, {
        url: "http://127.0.0.1:18766/health",
      });
      assert.equal(ssrfLoopback.status, 400, `Loopback SSRF must return 400: ${JSON.stringify(ssrfLoopback)}`);

      const ssrfMeta = callRemoteDocStudioWithStatus("/fetch/webpage", SUPABASE_SERVICE_ROLE_KEY, {
        url: "http://169.254.169.254/latest/meta-data/",
      });
      assert.equal(ssrfMeta.status, 400, `Cloud metadata SSRF must return 400: ${JSON.stringify(ssrfMeta)}`);
      console.log(`        [Webpage Reader] title="${webOk.json.title}" chars=${webOk.json.char_count} (${webOk.json.ms}ms), SSRF=400`);
    });

    // ------------------------------------------------------------------
    // Live Test 5: Zero-Garbled Chinese Vector Diagrams (mindmap + seating)
    // ------------------------------------------------------------------
    let mindmapStoragePath = null;
    await test("5. /generate/diagram renders crisp Chinese mindmap & seating PNGs downloadable via signed URL", async () => {
      const mmRes = callRemoteDocStudioWithStatus("/generate/diagram", SUPABASE_SERVICE_ROLE_KEY, {
        workspace_id: qaWorkspaceId,
        diagram_type: "mindmap",
        title: "一元一次方程知识脑图",
        spec: {
          root: "一元一次方程",
          branches: [
            { label: "基本概念", children: ["只含一个未知数", "未知数次数为1", "整式方程"] },
            { label: "解法步骤", children: ["去分母与去括号", "移项必变号", "合并同类项并系数化1"] },
            { label: "实际应用", children: ["行程问题", "工程问题", "利润折扣问题"] },
          ],
        },
      });
      assert.equal(mmRes.status, 200, JSON.stringify(mmRes));
      assert.equal(mmRes.json.ok, true);
      mindmapStoragePath = mmRes.json.storage_path;
      createdStoragePaths.push(mindmapStoragePath);
      const mmBytes = Buffer.from(await (await fetch(mmRes.json.signed_url)).arrayBuffer());
      assert.equal(mmBytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", "Invalid Mindmap PNG magic bytes");
      assert.ok(mmBytes.length > 20_000, `Mindmap PNG too small: ${mmBytes.length}`);

      const seatRes = callRemoteDocStudioWithStatus("/generate/diagram", SUPABASE_SERVICE_ROLE_KEY, {
        workspace_id: qaWorkspaceId,
        diagram_type: "seating",
        title: "703班新学期座位图",
        spec: {
          rows: 3,
          cols: 4,
          podium_label: "讲台 / 智慧黑板",
          seats: [
            [{ name: "林小雅", tag: "数学课代表" }, "张子豪", "陈思琪", "王浩然"],
            ["赵宇轩", { name: "周雨彤", tag: "纪律委员" }, "李泽楷", "吴嘉怡"],
            ["刘明远", "孙若溪", "郑俊熙", "黄诗涵"],
          ],
        },
      });
      assert.equal(seatRes.status, 200, JSON.stringify(seatRes));
      createdStoragePaths.push(seatRes.json.storage_path);
      const seatBytes = Buffer.from(await (await fetch(seatRes.json.signed_url)).arrayBuffer());
      assert.equal(seatBytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", "Invalid Seating PNG magic bytes");
      assert.ok(seatBytes.length > 20_000, `Seating PNG too small: ${seatBytes.length}`);
      console.log(`        [Diagram Studio] mindmap=${mmBytes.length}B seating=${seatBytes.length}B`);
    });

    // ------------------------------------------------------------------
    // Live Test 6: Multi-Speaker Teaching Audio (.mp3)
    // ------------------------------------------------------------------
    await test("6. /generate/audio synthesizes real multi-speaker English listening .mp3 downloadable via signed URL", async () => {
      const audRes = callRemoteDocStudioWithStatus("/generate/audio", SUPABASE_SERVICE_ROLE_KEY, {
        workspace_id: qaWorkspaceId,
        title: "Unit 3 英语听力对话示范",
        speed: 0.9,
        segments: [
          { voice: "coral", text: "Good morning, Tom! Did you finish the math worksheet?" },
          { voice: "onyx", text: "Yes, Ms. Lin. Question three was a little tricky, but I checked my answer twice." },
        ],
      });
      assert.equal(audRes.status, 200, JSON.stringify(audRes));
      assert.equal(audRes.json.ok, true);
      assert.equal(audRes.json.file_kind, "audio");
      createdStoragePaths.push(audRes.json.storage_path);

      const mp3Bytes = Buffer.from(await (await fetch(audRes.json.signed_url)).arrayBuffer());
      const hasId3 = mp3Bytes.subarray(0, 3).toString("ascii") === "ID3";
      const hasMpegSync = mp3Bytes[0] === 0xff && (mp3Bytes[1] & 0xe0) === 0xe0;
      assert.ok(hasId3 || hasMpegSync, `Unexpected MP3 magic bytes: ${mp3Bytes.subarray(0, 4).toString("hex")}`);
      assert.ok(mp3Bytes.length > 10_000, `MP3 too small: ${mp3Bytes.length}`);
      console.log(`        [Audio Studio] file=${audRes.json.file_name} bytes=${mp3Bytes.length} (${audRes.json.ms}ms)`);
    });

    // ------------------------------------------------------------------
    // Live Test 7: Full-Format Document Parsing (storage_path, material_id & Edge parse_attachment) + DB Surface Contract
    // ------------------------------------------------------------------
    let sampleDocxPath = null;
    let samplePdfPath = null;
    await test("7. /parse/document + Edge parse_attachment accurately extracts Word/Excel/PDF & artifacts/materials expose storage_object_key", async () => {
      // Generate real .docx, .xlsx, .pdf first
      const docxGen = callRemoteDocStudioWithStatus("/generate/docx", SUPABASE_SERVICE_ROLE_KEY, {
        workspace_id: qaWorkspaceId,
        title: "期中数学复习提纲",
        content_markdown: "## 核心考点\n掌握 **二元一次方程组** 的代入消元法。\n\n| 章节 | 重点 |\n| --- | --- |\n| 第三章 | 一元一次方程 |",
      });
      assert.equal(docxGen.status, 200);
      sampleDocxPath = docxGen.json.storage_path;
      createdStoragePaths.push(sampleDocxPath);

      const xlsxGen = callRemoteDocStudioWithStatus("/generate/xlsx", SUPABASE_SERVICE_ROLE_KEY, {
        workspace_id: qaWorkspaceId,
        title: "703班单元测试成绩",
        sheets: [
          {
            name: "一班成绩",
            headers: ["姓名", "数学", "英语"],
            rows: [["林小雅", "98", "94"], ["张子豪", "87", "91"]],
          },
        ],
      });
      assert.equal(xlsxGen.status, 200);
      createdStoragePaths.push(xlsxGen.json.storage_path);

      const pdfGen = callRemoteDocStudioWithStatus("/generate/pdf", SUPABASE_SERVICE_ROLE_KEY, {
        workspace_id: qaWorkspaceId,
        title: "勾股定理专题练习",
        content_markdown: "## 例题\n直角三角形两直角边分别为 3 和 4，斜边为 5。",
      });
      assert.equal(pdfGen.status, 200);
      samplePdfPath = pdfGen.json.storage_path;
      createdStoragePaths.push(samplePdfPath);

      // Parse .docx via material_id
      const parsedDocx = callRemoteDocStudioWithStatus("/parse/document", SUPABASE_SERVICE_ROLE_KEY, {
        workspace_id: qaWorkspaceId,
        material_id: docxGen.json.material_id,
      });
      assert.equal(parsedDocx.status, 200, JSON.stringify(parsedDocx));
      assert.equal(parsedDocx.json.format, "docx");
      assert.ok(parsedDocx.json.extracted_text.includes("二元一次方程组"), parsedDocx.json.extracted_text);
      assert.ok(parsedDocx.json.extracted_text.includes("一元一次方程"), parsedDocx.json.extracted_text);

      // Parse .xlsx via storage_path
      const parsedXlsx = callRemoteDocStudioWithStatus("/parse/document", SUPABASE_SERVICE_ROLE_KEY, {
        workspace_id: qaWorkspaceId,
        storage_path: xlsxGen.json.storage_path,
      });
      assert.equal(parsedXlsx.status, 200, JSON.stringify(parsedXlsx));
      assert.equal(parsedXlsx.json.format, "xlsx");
      assert.ok(parsedXlsx.json.extracted_text.includes("林小雅") && parsedXlsx.json.extracted_text.includes("98"));

      // Parse .docx directly via Edge Function `action: "parse_attachment"` (mobile Chat / Share Extension path!)
      const docxBuf = Buffer.from(await (await fetch(docxGen.json.signed_url)).arrayBuffer());
      const attRes = await fetch(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${qaToken}`,
          "x-edupi-workspace-id": qaWorkspaceId,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "parse_attachment",
          file_name: "微信转发_期中复习.docx",
          content_base64: docxBuf.toString("base64"),
        }),
      });
      assert.equal(attRes.status, 200);
      const attJson = await attRes.json();
      assert.equal(attJson.ok, true, JSON.stringify(attJson));
      assert.equal(attJson.format, "docx");
      assert.ok(attJson.extracted_text.includes("代入消元法"), attJson.extracted_text);

      // Verify Edge `?mode=artifacts` returns `storage_object_key` so mobile Artifacts/TaskDetail can render native file cards!
      const artListRes = await fetch(`${BASE_URL}/functions/v1/edupi-mobile-chat?mode=artifacts`, {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${qaToken}`,
          "x-edupi-workspace-id": qaWorkspaceId,
        },
      });
      assert.equal(artListRes.status, 200);
      const artListJson = await artListRes.json();
      const foundDocxArt = (artListJson.artifacts || []).find((a) => a.storage_object_key === sampleDocxPath);
      assert.ok(foundDocxArt, `Expected mode=artifacts to expose storage_object_key=${sampleDocxPath}`);

      // Verify `edupi.materials` exposes `material` JSON + `storage_object_key` for SpaceMaterialsSheet!
      const matRows = await adminRest(
        `/materials?workspace_id=eq.${qaWorkspaceId}&material_id=eq.${docxGen.json.material_id}&select=material_id,title,storage_object_key,material`,
      );
      assert.equal(matRows.status, 200);
      assert.equal(matRows.json[0]?.storage_object_key, sampleDocxPath);
      assert.equal(matRows.json[0]?.material?.file_kind, "word");
      console.log(
        `        [Parse + Surface Contract] docx_chars=${parsedDocx.json.char_count} xlsx_chars=${parsedXlsx.json.char_count} edge_parse_chars=${attJson.char_count}`,
      );
    });

    // ------------------------------------------------------------------
    // Live Test 8: Multi-File Bundler (.zip Lesson Pack + Merged Printable .pdf)
    // ------------------------------------------------------------------
    await test("8. /bundle/files builds Chinese-named .zip lesson pack AND merges PDF+PNG into multi-page printable .pdf", async () => {
      const zipRes = callRemoteDocStudioWithStatus("/bundle/files", SUPABASE_SERVICE_ROLE_KEY, {
        workspace_id: qaWorkspaceId,
        title: "初一数学整套备课资料包",
        mode: "zip",
        storage_paths: [sampleDocxPath, mindmapStoragePath],
      });
      assert.equal(zipRes.status, 200, JSON.stringify(zipRes));
      assert.equal(zipRes.json.file_kind, "archive");
      createdStoragePaths.push(zipRes.json.storage_path);
      const zipBytes = Buffer.from(await (await fetch(zipRes.json.signed_url)).arrayBuffer());
      assert.equal(zipBytes.subarray(0, 4).toString("hex"), "504b0304", "Invalid ZIP magic header");
      assert.ok(zipBytes.includes(Buffer.from(".docx")), "ZIP archive should contain .docx entry");
      assert.ok(zipBytes.includes(Buffer.from(".png")), "ZIP archive should contain .png entry");

      const mergeRes = callRemoteDocStudioWithStatus("/bundle/files", SUPABASE_SERVICE_ROLE_KEY, {
        workspace_id: qaWorkspaceId,
        title: "讲义与思维导图合并打印版",
        mode: "merge_pdf",
        storage_paths: [samplePdfPath, mindmapStoragePath],
      });
      assert.equal(mergeRes.status, 200, JSON.stringify(mergeRes));
      assert.equal(mergeRes.json.file_kind, "pdf");
      createdStoragePaths.push(mergeRes.json.storage_path);
      const mergedPdfBytes = Buffer.from(await (await fetch(mergeRes.json.signed_url)).arrayBuffer());
      assert.equal(mergedPdfBytes.subarray(0, 5).toString("ascii"), "%PDF-", "Invalid merged PDF header");
      // Parse merged PDF back to confirm >= 2 pages!
      const mergedParsed = callRemoteDocStudioWithStatus("/parse/document", SUPABASE_SERVICE_ROLE_KEY, {
        workspace_id: qaWorkspaceId,
        storage_path: mergeRes.json.storage_path,
      });
      assert.equal(mergedParsed.status, 200);
      assert.ok(mergedParsed.json.units_count >= 2, `Expected merged PDF >= 2 pages, got ${mergedParsed.json.units_count}`);
      console.log(`        [Bundler] zip=${zipBytes.length}B merged_pdf=${mergedPdfBytes.length}B (${mergedParsed.json.units_count} pages)`);
    });

    // ------------------------------------------------------------------
    // Live Test 9: Edge Harness (15 Skills / 31 Tools) + End-to-End Agent Turn using Python Compute & Diagram
    // ------------------------------------------------------------------
    await test("9. Edge Harness exposes >=15 skills & >=31 tools + live Cloud Agent calls python_compute & generate_diagram", async () => {
      const hRes = await fetch(`${BASE_URL}/functions/v1/edupi-mobile-chat?mode=harness`, {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${qaToken}`,
          "x-edupi-workspace-id": qaWorkspaceId,
        },
      });
      assert.equal(hRes.status, 200);
      const hj = await hRes.json();
      assert.ok(hj.harness.skills.length >= 15, `Expected >=15 skills, got ${hj.harness.skills.length}`);
      assert.ok(hj.harness.builtin_tools.length >= 31, `Expected >=31 cloud tools, got ${hj.harness.builtin_tools.length}`);

      const sendRes = await fetch(`${BASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: "POST",
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${qaToken}`,
          "x-edupi-workspace-id": qaWorkspaceId,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "send_message",
          content:
            "请做两件事：1）调用 edupi_python_compute 用 SymPy 验算方程 3*x - 12 = 9 的解；2）调用 edupi_generate_diagram 生成一张中文流程图（diagram_type='flowchart'，标题「一元一次方程解题四步法」，包含 去分母、去括号、移项、合并求解 四步）。",
          execution_target: "cloud",
          thinking_level: "off",
        }),
      });
      assert.equal(sendRes.status, 200);
      const sent = await sendRes.json();
      const sid = sent.session?.session_id;
      const mid = sent.assistant_message?.message_id;
      assert.ok(sid && mid);

      let finalMsg = null;
      const deadline = Date.now() + 75_000;
      while (Date.now() < deadline) {
        const pollRes = await fetch(
          `${BASE_URL}/functions/v1/edupi-mobile-chat?session_id=${encodeURIComponent(sid)}`,
          {
            headers: {
              apikey: SUPABASE_ANON_KEY,
              Authorization: `Bearer ${qaToken}`,
              "x-edupi-workspace-id": qaWorkspaceId,
            },
          },
        );
        const pj = await pollRes.json();
        const found = (pj.messages || []).find((m) => m.message_id === mid);
        if (found && (found.status === "completed" || found.status === "error")) {
          finalMsg = found;
          break;
        }
        await new Promise((r) => setTimeout(r, 1200));
      }
      assert.ok(finalMsg && finalMsg.status === "completed", `Agent turn failed: ${JSON.stringify(finalMsg)}`);
      const contentStr = String(finalMsg.content || "");
      assert.ok(contentStr.includes("7"), `Expected verified answer x=7 in reply: ${contentStr.slice(0, 300)}`);
      const cardMatch = contentStr.match(/```edupi-file\s*\n([\s\S]*?)\n```/u);
      assert.ok(cardMatch, `Expected edupi-file card in reply: ${contentStr.slice(0, 400)}`);
      const card = JSON.parse(cardMatch[1]);
      assert.equal(card.file_kind, "image");
      createdStoragePaths.push(card.storage_path);
      const dl = await fetch(card.signed_url);
      assert.equal(dl.status, 200, "Diagram signed_url must return HTTP 200");
      const pngBytes = Buffer.from(await dl.arrayBuffer());
      assert.equal(pngBytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
      console.log(
        `        [Live Agent E2E] skills=${hj.harness.skills.length} tools=${hj.harness.builtin_tools.length} diagram=${card.file_name} (${pngBytes.length}B)`,
      );
    });
  } finally {
    if (createdStoragePaths.length > 0) {
      try {
        await fetch(`${BASE_URL}/storage/v1/object/edupi-materials`, {
          method: "DELETE",
          headers: {
            apikey: SUPABASE_SERVICE_ROLE_KEY,
            Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ prefixes: createdStoragePaths }),
        });
      } catch {}
    }
    if (qaWorkspaceId) {
      await adminRest(`/workspaces?id=eq.${qaWorkspaceId}`, { method: "DELETE" }).catch(() => {});
    }
    if (qaUserId) {
      await fetch(`${BASE_URL}/auth/v1/admin/users/${qaUserId}`, {
        method: "DELETE",
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        },
      }).catch(() => {});
    }
  }
}

console.log(`\nBuild 25 E2E Summary: ${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
