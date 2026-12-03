import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Stages the pure-JS single-file L5 Engine bundle into `resources/server/l5-engine/`
 * when the pinned Core includes `scripts/build_l5_engine_bundle.mjs`.
 *
 * Gracefully no-ops for older Core commits (e.g., before packages/l5-engine landed)
 * so existing release builds never break.
 */
export async function stageL5EngineBundle(coreRoot, serverResourcesDir) {
  const builderPath = path.join(coreRoot, "scripts", "build_l5_engine_bundle.mjs");
  const entryPath = path.join(coreRoot, "packages", "l5-engine", "src", "l5_daemon_host.ts");
  if (!fs.existsSync(builderPath) || !fs.existsSync(entryPath)) {
    return { staged: false, reason: "l5_engine_not_in_core" };
  }

  const outfile = path.join(serverResourcesDir, "l5-engine", "l5_daemon_host.bundle.mjs");
  const mod = await import(pathToFileURL(builderPath).href);
  const result = await mod.buildL5EngineBundle({ coreRoot, outfile });
  return {
    staged: true,
    outfile: result.outfile,
    bytes: result.bytes,
    sha256: result.sha256,
  };
}

/**
 * Smoke-verifies the staged single-file L5 bundle by actually booting it on the
 * packaged Node 22 binary with zero `node_modules`, verifying `/health` (200) and
 * unauthenticated `/inbox` rejection (401), then shutting down cleanly.
 */
export async function verifyStagedL5EngineBundle(serverResourcesDir, nodeBinary = process.execPath) {
  const bundlePath = path.join(serverResourcesDir, "l5-engine", "l5_daemon_host.bundle.mjs");
  const stat = fs.lstatSync(bundlePath);
  if (stat.isSymbolicLink() || !stat.isFile() || stat.size < 100_000) {
    throw new Error(`Invalid staged L5 engine bundle at ${bundlePath}`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-l5-stage-verify-"));
  const stateDir = path.join(tmpDir, "state");
  const authToken = crypto.randomBytes(32).toString("hex");
  let child = null;

  try {
    child = spawn(
      nodeBinary,
      [
        "--disable-warning=ExperimentalWarning",
        bundlePath,
        "--serve",
        "--port",
        "0",
        "--state-dir",
        stateDir,
      ],
      {
        cwd: serverResourcesDir,
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          ...process.env,
          EDUPI_L5_AUTH_TOKEN: authToken,
        },
      }
    );

    let stderrBuf = "";
    child.stderr?.on("data", (chunk) => {
      stderrBuf = `${stderrBuf}${chunk.toString("utf8")}`.slice(-4096);
    });

    const baseUrl = await new Promise((resolve, reject) => {
      let stdoutBuf = "";
      const timer = setTimeout(
        () => reject(new Error(`Staged L5 bundle startup timeout; stderr=${stderrBuf}`)),
        12_000
      );
      child.stdout?.on("data", (chunk) => {
        stdoutBuf += chunk.toString("utf8");
        const lines = stdoutBuf.split(/\r?\n/);
        stdoutBuf = lines.pop() ?? "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("{")) continue;
          try {
            const msg = JSON.parse(trimmed);
            if (msg.status === "listening" && msg.service === "edupi-l5-engine" && msg.url) {
              clearTimeout(timer);
              resolve(msg.url);
              return;
            }
          } catch {
            // ignore non-JSON stdout lines
          }
        }
      });
      child.once("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`Staged L5 bundle exited prematurely (${code}); stderr=${stderrBuf}`));
      });
    });

    const healthRes = await fetch(`${baseUrl}/health`);
    if (healthRes.status !== 200) {
      throw new Error(`Staged L5 bundle /health returned HTTP ${healthRes.status}`);
    }
    const health = await healthRes.json();
    if (!health?.ok || health.service !== "edupi-l5-engine" || health.external_send !== false) {
      throw new Error(`Unexpected staged L5 bundle /health payload: ${JSON.stringify(health)}`);
    }

    const unauthInbox = await fetch(`${baseUrl}/inbox`);
    if (unauthInbox.status !== 401) {
      throw new Error(`Staged L5 bundle failed to reject unauthenticated /inbox (${unauthInbox.status})`);
    }

    return { ok: true, bundlePath, baseUrl };
  } finally {
    if (child && child.exitCode === null) {
      await new Promise((resolve) => {
        const killTimer = setTimeout(() => {
          try {
            child.kill("SIGKILL");
          } catch {
            // ignore
          }
          resolve();
        }, 2_000);
        child.once("exit", () => {
          clearTimeout(killTimer);
          resolve();
        });
        try {
          child.kill("SIGTERM");
        } catch {
          clearTimeout(killTimer);
          resolve();
        }
      });
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
