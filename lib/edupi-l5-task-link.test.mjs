import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const { registerApprovedL5TaskArtifacts } = await jiti.import("./edupi-l5-task-link.ts");
const { taskPreparedArtifacts } = await jiti.import("./edupi-task-artifacts.ts");

test("registerApprovedL5TaskArtifacts copies deliverables safely, namespaces by approval UUID, and resolves in taskPreparedArtifacts()", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-l5-task-link-"));
  try {
    const registeredRows = [];
    const clientUuid = "12345678-1111-4111-8111-111111111111";
    const taskId = `teacher-task-${clientUuid}`;
    const blobs = new Map([
      ["家长会沟通包-v2.docx", Buffer.from("PK\x03\x04mock-docx-v2")],
      ["家长会沟通包-v2.md", Buffer.from("# 家长会沟通提纲 v2\n")],
    ]);

    const res = await registerApprovedL5TaskArtifacts({
      taskId,
      clientUuid,
      dataRoot: tmpDir,
      artifactNames: [
        "家长会沟通包-v2.docx",
        "家长会沟通包-v2.md",
        "家长会沟通包-v2.docx", // duplicate ignored
        "../escape.docx", // traversal ignored
        "script.sh", // unsupported extension ignored
      ],
      fetchArtifact: async (name) => {
        const bytes = blobs.get(name);
        return bytes ? { ok: true, bytes: new Uint8Array(bytes) } : { ok: false, error: "not_found" };
      },
      registerArtifact: async ({ file_path, session_id, task_id }) => {
        const rel = path.relative(fs.realpathSync(tmpDir), file_path).replaceAll("\\", "/");
        const row = {
          artifact_id: `art-${registeredRows.length + 1}`,
          title: path.basename(file_path),
          relative_path: rel,
          available: true,
          session_id,
          task_id,
          updated_at: new Date().toISOString(),
          size_bytes: fs.statSync(file_path).size,
        };
        registeredRows.push(row);
        return { ok: true, artifact: row };
      },
    });

    assert.deepEqual(res.warnings, []);
    assert.equal(res.artifacts.length, 2);
    assert.equal(
      res.artifacts[0].relativePath,
      ".edupi/output/l5-ready-packs/12345678-家长会沟通包-v2.docx"
    );
    assert.equal(
      res.artifacts[1].relativePath,
      ".edupi/output/l5-ready-packs/12345678-家长会沟通包-v2.md"
    );

    // Real taskPreparedArtifacts() immediately exposes both approved files for "查看任务"
    const prepared = taskPreparedArtifacts(
      { id: taskId, title: "高一(3)班家长会" },
      null,
      registeredRows,
      tmpDir
    );
    assert.equal(prepared.length, 2);
    assert.equal(prepared[0].available, true);
    assert.ok(prepared[0].path.endsWith("/.edupi/output/l5-ready-packs/12345678-家长会沟通包-v2.docx"));
    assert.ok(prepared[1].path.endsWith("/.edupi/output/l5-ready-packs/12345678-家长会沟通包-v2.md"));
    assert.equal(
      fs.readFileSync(path.join(tmpDir, res.artifacts[0].relativePath)).subarray(0, 2).toString("utf8"),
      "PK"
    );

    // Distinct approval with identical filename gets its own namespaced file without overwriting
    const res2 = await registerApprovedL5TaskArtifacts({
      taskId: "teacher-task-abcdef01-2222-4222-8222-222222222222",
      clientUuid: "abcdef01-2222-4222-8222-222222222222",
      dataRoot: tmpDir,
      artifactNames: ["家长会沟通包-v2.docx"],
      fetchArtifact: async () => ({ ok: true, bytes: new Uint8Array(Buffer.from("PK\x03\x04run-2")) }),
      registerArtifact: async ({ file_path, task_id }) => ({
        ok: true,
        artifact: {
          artifact_id: "art-run-2",
          title: path.basename(file_path),
          relative_path: path.relative(fs.realpathSync(tmpDir), file_path).replaceAll("\\", "/"),
          task_id,
        },
      }),
    });
    assert.equal(
      res2.artifacts[0].relativePath,
      ".edupi/output/l5-ready-packs/abcdef01-家长会沟通包-v2.docx"
    );
    assert.equal(
      fs.readFileSync(path.join(tmpDir, res.artifacts[0].relativePath)).toString("utf8"),
      "PK\x03\x04mock-docx-v2"
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("registerApprovedL5TaskArtifacts rejects symlinked output directories cleanly", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-l5-task-sym-"));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-l5-task-out-"));
  try {
    fs.mkdirSync(path.join(tmpDir, ".edupi", "output"), { recursive: true });
    fs.symlinkSync(outside, path.join(tmpDir, ".edupi", "output", "l5-ready-packs"));
    await assert.rejects(
      () =>
        registerApprovedL5TaskArtifacts({
          taskId: "teacher-task-1",
          clientUuid: "12345678-1111-4111-8111-111111111111",
          dataRoot: tmpDir,
          artifactNames: ["pack.docx"],
          fetchArtifact: async () => ({ ok: true, bytes: new Uint8Array([1, 2, 3]) }),
          registerArtifact: async () => ({ ok: true }),
        }),
      /invalid_artifact_dir/
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});
