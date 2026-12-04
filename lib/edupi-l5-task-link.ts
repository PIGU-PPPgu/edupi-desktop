import fs from "node:fs";
import path from "node:path";
import { resolveEduPiBridgeRoots } from "./edupi-core-snapshot";
import {
  generatedArtifactsRequest,
  type GeneratedArtifact,
} from "./edupi-generated-artifacts";
import {
  fetchL5EngineArtifact,
  L5_ARTIFACT_FILENAME_RE,
} from "./edupi-l5-engine-client";

export const L5_APPROVED_ARTIFACTS_REL_DIR = path.posix.join(
  ".edupi",
  "output",
  "l5-ready-packs"
);

export interface LinkedL5TaskArtifact {
  artifactId: string;
  title: string;
  relativePath: string;
}

export interface RegisterApprovedL5TaskArtifactsResult {
  artifacts: LinkedL5TaskArtifact[];
  warnings: string[];
}

function ensureContainedRealDir(rootReal: string, segments: readonly string[]): string {
  let current = rootReal;
  for (const segment of segments) {
    const next = path.join(current, segment);
    let exists = false;
    try {
      const stat = fs.lstatSync(next);
      if (stat.isSymbolicLink() || !stat.isDirectory()) {
        throw new Error(`invalid_artifact_dir:${segment}`);
      }
      exists = true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") {
        throw err;
      }
    }
    if (!exists) {
      fs.mkdirSync(next, { mode: 0o755 });
    }
    const realNext = fs.realpathSync(next);
    const rel = path.relative(rootReal, realNext);
    if (!rel || rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
      throw new Error(`artifact_dir_escaped_root:${segment}`);
    }
    current = realNext;
  }
  return current;
}

function writeContainedRegularFile(destDirReal: string, fileName: string, bytes: Uint8Array): string {
  const destPath = path.join(destDirReal, fileName);
  try {
    const existing = fs.lstatSync(destPath);
    if (existing.isSymbolicLink() || !existing.isFile()) {
      throw new Error(`invalid_artifact_target:${fileName}`);
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") {
      throw err;
    }
  }
  const tmpName = `.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
  const tmpPath = path.join(destDirReal, tmpName);
  try {
    fs.writeFileSync(tmpPath, Buffer.from(bytes), { flag: "wx", mode: 0o644 });
    fs.renameSync(tmpPath, destPath);
  } catch (err) {
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup failure
    }
    throw err;
  }
  const realDest = fs.realpathSync(destPath);
  if (path.dirname(realDest) !== destDirReal) {
    throw new Error(`artifact_target_escaped:${fileName}`);
  }
  return realDest;
}

/**
 * Copy explicitly teacher-approved L5 ready-pack deliverables into the local
 * workspace `.edupi/output/l5-ready-packs/` directory (namespaced by the
 * deterministic run UUID prefix so distinct approvals never collide) and
 * register them via Core's authoritative `generated-artifacts` bridge so
 * `taskPreparedArtifacts()` exposes the same files on the linked task.
 *
 * The L5 daemon itself remains strictly `fact_write: false`.
 */
export async function registerApprovedL5TaskArtifacts(params: {
  taskId: string;
  clientUuid: string;
  artifactNames: readonly string[];
  clientOpts?: { signal?: AbortSignal; baseUrl?: string; authToken?: string };
  dataRoot?: string;
  fetchArtifact?: (
    fileName: string
  ) => Promise<{ ok: boolean; bytes?: Uint8Array; error?: string }>;
  registerArtifact?: (fields: {
    file_path: string;
    session_id: string;
    task_id: string;
  }) => Promise<{ ok: boolean; artifact?: GeneratedArtifact }>;
}): Promise<RegisterApprovedL5TaskArtifactsResult> {
  const cleanNames = Array.from(
    new Set(
      params.artifactNames
        .map((raw) => (typeof raw === "string" ? raw.trim() : ""))
        .filter(
          (name) =>
            name &&
            !name.includes("\0") &&
            !name.includes("/") &&
            !name.includes("\\") &&
            !name.includes("..") &&
            L5_ARTIFACT_FILENAME_RE.test(name)
        )
    )
  );
  if (cleanNames.length === 0) {
    return { artifacts: [], warnings: [] };
  }

  const prefix = params.clientUuid.replace(/[^a-f0-9]/gi, "").slice(0, 8) || "approved";
  const resolvedRoot = params.dataRoot || resolveEduPiBridgeRoots().dataRoot.root;
  const rootReal = fs.realpathSync(resolvedRoot);
  const destDirReal = ensureContainedRealDir(rootReal, [".edupi", "output", "l5-ready-packs"]);
  const fetcher =
    params.fetchArtifact ??
    ((name: string) => fetchL5EngineArtifact(name, params.clientOpts ?? {}));
  const registrar =
    params.registerArtifact ??
    ((fields) => generatedArtifactsRequest("register", fields));

  const sessionId = `l5-approve-${params.clientUuid}`;
  const artifacts: LinkedL5TaskArtifact[] = [];
  const warnings: string[] = [];

  for (const fileName of cleanNames) {
    try {
      const fetched = await fetcher(fileName);
      if (!fetched.ok || !fetched.bytes || fetched.bytes.byteLength === 0) {
        warnings.push(`${fileName}: ${fetched.error || "artifact_unavailable"}`);
        continue;
      }
      const uniqueName = fileName.startsWith(`${prefix}-`) ? fileName : `${prefix}-${fileName}`;
      const destPath = writeContainedRegularFile(destDirReal, uniqueName, fetched.bytes);
      const reg = await registrar({
        file_path: destPath,
        session_id: sessionId,
        task_id: params.taskId,
      });
      const relativePath =
        reg.artifact?.relative_path ||
        path.posix.join(L5_APPROVED_ARTIFACTS_REL_DIR, uniqueName);
      artifacts.push({
        artifactId: reg.artifact?.artifact_id || relativePath,
        title: reg.artifact?.title || uniqueName,
        relativePath,
      });
    } catch (err) {
      warnings.push(`${fileName}: ${err instanceof Error ? err.message : "register_failed"}`);
    }
  }

  return { artifacts, warnings };
}
