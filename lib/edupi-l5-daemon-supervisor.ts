/**
 * Formal-release supervisor for EduPi Core L5 Engine Daemon (`packages/l5-engine`).
 *
 * Lifecycle & safety guarantees:
 * - Zero manual CLI needed: when Desktop runs against a Core containing
 *   `packages/l5-engine/src/l5_daemon_host.ts`, automatically spawns & supervises
 *   a single loopback (`127.0.0.1`, ephemeral `--port 0`) daemon per stateDir.
 * - Strict writer isolation: reads `EDUPI_DATA_ROOT` strictly read-only and stores
 *   L5 SQLite / artifacts exclusively inside `PI_DESKTOP_STATE_DIR/l5-engine`.
 * - Automatic model reuse: reads the teacher's configured model & API key via
 *   Desktop's hardened `readRuntimeModelConfiguration()` (never shells out or leaks
 *   secrets to responses); safely falls back to `deterministic_local` when unconfigured.
 * - Survives Next.js HMR via `globalThis` singleton and cleans up child processes on exit.
 */

import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { resolveL5EngineBaseUrl } from "./edupi-l5-engine-client";
import { readRuntimeModelConfiguration } from "./edupi-runtime-model-config";

const STARTUP_TIMEOUT_MS = 10_000;

export type L5DaemonResolution =
  | { mode: "external_url"; baseUrl: string }
  | { mode: "supervised"; entrypoint: string; stateDir: string; dataRoot?: string }
  | { mode: "unavailable"; reason: string };

interface SupervisedEntry {
  key: string;
  startup: Promise<string | null>;
  baseUrl?: string;
  child?: ChildProcess;
}

const shared = globalThis as typeof globalThis & {
  __edupiL5DaemonEntries?: Map<string, SupervisedEntry>;
  __edupiL5DaemonExitHook?: boolean;
};

const entries = (shared.__edupiL5DaemonEntries ||= new Map<string, SupervisedEntry>());

if (!shared.__edupiL5DaemonExitHook) {
  shared.__edupiL5DaemonExitHook = true;
  process.once("exit", () => {
    for (const entry of entries.values()) {
      try {
        entry.child?.kill("SIGTERM");
      } catch {
        // ignore exit cleanup errors
      }
    }
  });
}

function isSafeRegularFile(filePath: string): boolean {
  try {
    const stat = fs.lstatSync(filePath);
    return !stat.isSymbolicLink() && stat.isFile();
  } catch {
    return false;
  }
}

export function resolveAutoSupervisedL5Config(
  env: Record<string, string | undefined> = process.env
): L5DaemonResolution {
  const explicitUrl = (env.EDUPI_L5_ENGINE_URL || "").trim();
  if (explicitUrl) {
    return { mode: "external_url", baseUrl: resolveL5EngineBaseUrl(env) };
  }

  const coreRoot = (env.EDUPI_L5_CORE_ROOT || env.EDUPI_CORE_ROOT || "").trim();
  const stateRoot = (env.PI_DESKTOP_STATE_DIR || "").trim();
  if (!coreRoot || !path.isAbsolute(coreRoot)) {
    return { mode: "unavailable", reason: "core_root_unconfigured" };
  }
  if (!stateRoot || !path.isAbsolute(stateRoot)) {
    return { mode: "unavailable", reason: "desktop_state_dir_unconfigured" };
  }

  const entrypoint = path.join(coreRoot, "packages", "l5-engine", "src", "l5_daemon_host.ts");
  if (!isSafeRegularFile(entrypoint)) {
    return { mode: "unavailable", reason: "l5_engine_not_in_core" };
  }

  const dataRootRaw = (env.EDUPI_DATA_ROOT || "").trim();
  const dataRoot = dataRootRaw && path.isAbsolute(dataRootRaw) ? dataRootRaw : undefined;

  return {
    mode: "supervised",
    entrypoint,
    stateDir: path.join(stateRoot, "l5-engine"),
    dataRoot,
  };
}

export async function resolveTeacherL5ModelEnv(params: {
  dataRoot?: string;
  env?: NodeJS.ProcessEnv;
  agentDir?: string;
}): Promise<Record<string, string>> {
  const env = params.env ?? process.env;
  if (env.EDUPI_L5_MODEL_BASE_URL && env.EDUPI_L5_MODEL_API_KEY) {
    return {
      EDUPI_L5_MODEL_BASE_URL: env.EDUPI_L5_MODEL_BASE_URL,
      EDUPI_L5_MODEL_API_KEY: env.EDUPI_L5_MODEL_API_KEY,
      ...(env.EDUPI_L5_ALLOW_LOOPBACK ? { EDUPI_L5_ALLOW_LOOPBACK: env.EDUPI_L5_ALLOW_LOOPBACK } : {}),
      ...(env.EDUPI_L5_CHEAP_MODEL ? { EDUPI_L5_CHEAP_MODEL: env.EDUPI_L5_CHEAP_MODEL } : {}),
      ...(env.EDUPI_L5_STRONG_MODEL ? { EDUPI_L5_STRONG_MODEL: env.EDUPI_L5_STRONG_MODEL } : {}),
    };
  }

  if (env.EDUPI_L5_DISABLE_AUTO_MODEL === "1") {
    return {};
  }

  try {
    const projectRoot = params.dataRoot || process.cwd();
    const agentDir = params.agentDir || getAgentDir();
    const cfg = await readRuntimeModelConfiguration({
      projectRoot,
      agentDir,
      signal: AbortSignal.timeout(1_500),
      allowLoopback: true,
    });
    const baseUrl = typeof cfg.model.baseUrl === "string" ? cfg.model.baseUrl.trim() : "";
    const modelId = typeof cfg.model.id === "string" ? cfg.model.id.trim() : "";
    if (!baseUrl || !modelId || !cfg.apiKey) return {};
    return {
      EDUPI_L5_MODEL_BASE_URL: baseUrl,
      EDUPI_L5_MODEL_API_KEY: cfg.apiKey,
      EDUPI_L5_ALLOW_LOOPBACK: cfg.allowLoopback ? "true" : "false",
      EDUPI_L5_CHEAP_MODEL: env.EDUPI_L5_CHEAP_MODEL || modelId,
      EDUPI_L5_STRONG_MODEL: env.EDUPI_L5_STRONG_MODEL || modelId,
    };
  } catch {
    return {};
  }
}

async function spawnSupervisedDaemon(
  cfg: Extract<L5DaemonResolution, { mode: "supervised" }>,
  entry: SupervisedEntry,
  env: NodeJS.ProcessEnv
): Promise<string | null> {
  const modelEnv = await resolveTeacherL5ModelEnv({ dataRoot: cfg.dataRoot, env });
  const args = [
    "--disable-warning=ExperimentalWarning",
    cfg.entrypoint,
    "--serve",
    "--port",
    "0",
    "--state-dir",
    cfg.stateDir,
    ...(cfg.dataRoot ? ["--data-root", cfg.dataRoot] : []),
  ];

  const childEnv: NodeJS.ProcessEnv = {
    PATH: env.PATH,
    HOME: env.HOME,
    TMPDIR: env.TMPDIR,
    LANG: env.LANG,
    NODE_ENV: env.NODE_ENV,
    ...modelEnv,
  };

  return await new Promise<string | null>((resolve) => {
    let settled = false;
    let buffer = "";

    const child = spawn(process.execPath, args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: childEnv,
    });
    entry.child = child;

    const finish = (url: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (url) {
        entry.baseUrl = url;
      } else {
        if (entries.get(entry.key) === entry) entries.delete(entry.key);
        try {
          child.kill("SIGTERM");
        } catch {
          // ignore
        }
      }
      resolve(url);
    };

    const timer = setTimeout(() => finish(null), STARTUP_TIMEOUT_MS);

    child.stdout?.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("{")) continue;
        try {
          const msg = JSON.parse(trimmed) as { status?: string; service?: string; url?: string };
          if (msg.status === "listening" && msg.service === "edupi-l5-engine" && msg.url) {
            const safeUrl = resolveL5EngineBaseUrl({ EDUPI_L5_ENGINE_URL: msg.url });
            finish(safeUrl);
            return;
          }
        } catch {
          // ignore non-JSON stdout lines
        }
      }
    });

    child.once("error", () => finish(null));
    child.once("exit", () => {
      if (entries.get(entry.key) === entry) entries.delete(entry.key);
      finish(null);
    });
  });
}

export async function ensureEduPiL5DaemonBaseUrl(
  env: NodeJS.ProcessEnv = process.env
): Promise<string | null> {
  const resolved = resolveAutoSupervisedL5Config(env);
  if (resolved.mode === "external_url") return resolved.baseUrl;
  if (resolved.mode === "unavailable") return null;

  const key = `${resolved.entrypoint}|${resolved.stateDir}|${resolved.dataRoot || ""}`;
  const existing = entries.get(key);
  if (existing) {
    return await existing.startup;
  }

  const entry: SupervisedEntry = { key, startup: Promise.resolve(null) };
  entries.set(key, entry);
  entry.startup = spawnSupervisedDaemon(resolved, entry, env);
  return await entry.startup;
}

export async function closeAllEduPiL5Daemons(): Promise<void> {
  const list = [...entries.values()];
  entries.clear();
  await Promise.allSettled(
    list.map(
      (entry) =>
        new Promise<void>((resolve) => {
          const child = entry.child;
          if (!child || child.exitCode !== null || child.killed) {
            resolve();
            return;
          }
          const timer = setTimeout(() => {
            try {
              child.kill("SIGKILL");
            } catch {
              // ignore
            }
            resolve();
          }, 2_000);
          child.once("exit", () => {
            clearTimeout(timer);
            resolve();
          });
          try {
            child.kill("SIGTERM");
          } catch {
            clearTimeout(timer);
            resolve();
          }
        })
    )
  );
}
