import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const {
  closeAllEduPiL5Daemons,
  ensureEduPiL5DaemonBaseUrl,
  resolveAutoSupervisedL5Config,
} = await jiti.import("./edupi-l5-daemon-supervisor.ts");

test("resolveAutoSupervisedL5Config honors explicit URL override and degrades gracefully without L5 Core", () => {
  const explicit = resolveAutoSupervisedL5Config({
    EDUPI_L5_ENGINE_URL: "http://127.0.0.1:30361/",
  });
  assert.deepEqual(explicit, { mode: "external_url", baseUrl: "http://127.0.0.1:30361" });

  const missingCore = resolveAutoSupervisedL5Config({});
  assert.equal(missingCore.mode, "unavailable");

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-l5-sup-cfg-"));
  try {
    const noEntry = resolveAutoSupervisedL5Config({
      EDUPI_CORE_ROOT: tmpDir,
      PI_DESKTOP_STATE_DIR: path.join(tmpDir, "state"),
    });
    assert.equal(noEntry.mode, "unavailable");
    assert.equal(noEntry.reason, "l5_engine_not_in_core");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("ensureEduPiL5DaemonBaseUrl auto-spawns real loopback L5 daemon, deduplicates startups, and shuts down cleanly", async (t) => {
  const candidateCore = process.env.EDUPI_L5_TEST_CORE_ROOT || "";
  if (
    !candidateCore ||
    !fs.existsSync(path.join(candidateCore, "packages", "l5-engine", "src", "l5_daemon_host.ts"))
  ) {
    t.skip("EDUPI_L5_TEST_CORE_ROOT not provided");
    return;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-l5-sup-live-"));
  try {
    const dataRoot = path.join(tmpDir, "data-root");
    const stateRoot = path.join(tmpDir, "desktop-state");
    fs.mkdirSync(path.join(dataRoot, ".edupi", "memory"), { recursive: true });
    fs.mkdirSync(stateRoot, { recursive: true });
    fs.writeFileSync(
      path.join(dataRoot, ".edupi", "memory", "calendar.json"),
      JSON.stringify({ events: [{ id: "ev-1", date: "2026-12-09", title: "初二(3)班家长会" }] })
    );

    const env = {
      ...process.env,
      EDUPI_L5_ENGINE_URL: "",
      EDUPI_L5_CORE_ROOT: candidateCore,
      EDUPI_DATA_ROOT: dataRoot,
      PI_DESKTOP_STATE_DIR: stateRoot,
      EDUPI_L5_DISABLE_AUTO_MODEL: "1",
    };

    const [url1, url2] = await Promise.all([
      ensureEduPiL5DaemonBaseUrl(env),
      ensureEduPiL5DaemonBaseUrl(env),
    ]);
    assert.ok(url1 && url1.startsWith("http://127.0.0.1:"));
    assert.equal(url1, url2, "Concurrent startups must share one supervised daemon");

    const health = await fetch(`${url1}/health`).then((r) => r.json());
    assert.equal(health.ok, true);
    assert.equal(health.service, "edupi-l5-engine");
    assert.equal(health.external_send, false);
  } finally {
    await closeAllEduPiL5Daemons();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
