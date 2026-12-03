import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createJiti } from "jiti";
import {
  stageL5EngineBundle,
  verifyStagedL5EngineBundle,
} from "../scripts/l5-engine-bundle-stage.mjs";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const {
  closeAllEduPiL5Daemons,
  ensureEduPiL5DaemonTarget,
  pickTwoTierModelsForProvider,
  resolveAutoSupervisedL5Config,
  resolveTeacherL5ModelEnv,
} = await jiti.import("./edupi-l5-daemon-supervisor.ts");

test("resolveAutoSupervisedL5Config honors explicit URL, prefers packaged bundle, and degrades gracefully", () => {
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

    // Packaged server/l5-engine/l5_daemon_host.bundle.mjs takes priority over Core .ts source
    const fakeServerCwd = path.join(tmpDir, "server");
    const bundledEntry = path.join(fakeServerCwd, "l5-engine", "l5_daemon_host.bundle.mjs");
    fs.mkdirSync(path.dirname(bundledEntry), { recursive: true });
    fs.writeFileSync(bundledEntry, "// bundle\n");
    const coreTsEntry = path.join(tmpDir, "packages", "l5-engine", "src", "l5_daemon_host.ts");
    fs.mkdirSync(path.dirname(coreTsEntry), { recursive: true });
    fs.writeFileSync(coreTsEntry, "// ts\n");

    const resolved = resolveAutoSupervisedL5Config(
      {
        EDUPI_CORE_ROOT: tmpDir,
        PI_DESKTOP_STATE_DIR: path.join(tmpDir, "state"),
      },
      fakeServerCwd
    );
    assert.equal(resolved.mode, "supervised");
    assert.equal(resolved.entrypoint, bundledEntry);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("pickTwoTierModelsForProvider chooses cheaper tier for cruise scans by cost or model name hint", () => {
  const byCost = pickTwoTierModelsForProvider({
    strongModelId: "qwen-max",
    providerModels: [
      { id: "qwen-max", cost: { input: 20 } },
      { id: "qwen-turbo", cost: { input: 0.3 } },
    ],
  });
  assert.deepEqual(byCost, { cheapModelId: "qwen-turbo", strongModelId: "qwen-max" });

  const byHint = pickTwoTierModelsForProvider({
    strongModelId: "group/coding-l2",
    providerModels: [
      { id: "text-embedding-3-small", cost: { input: 0.01 } },
      { id: "whisper-1", type: "audio", cost: { input: 0.02 } },
      { id: "gpt-5-mini", api: "openai-responses", cost: { input: 0.05 } },
      { id: "header-mini", headers: { "X-Tenant": "1" }, cost: { input: 0.05 } },
      { id: "group/coding-l2" },
      { id: "group/coding-l1" },
    ],
    providerApi: "openai-completions",
  });
  assert.deepEqual(byHint, {
    cheapModelId: "group/coding-l1",
    strongModelId: "group/coding-l2",
  });
});

test("resolveTeacherL5ModelEnv blocks openai-responses/Anthropic/literal env-var keys and supports auth.json preset fallback", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-l5-model-proto-"));
  try {
    // 1. Anthropic + openai-responses + literal ENV_VAR_NAME key (unset) -> returns {} cleanly
    const anthropicOnly = path.join(tmpDir, "anthropic-only");
    fs.mkdirSync(anthropicOnly, { recursive: true });
    fs.writeFileSync(
      path.join(anthropicOnly, "settings.json"),
      JSON.stringify({ defaultProvider: "anthropic", defaultModel: "claude-sonnet-4-5" })
    );
    fs.writeFileSync(
      path.join(anthropicOnly, "models.json"),
      JSON.stringify({
        providers: {
          anthropic: {
            api: "anthropic-messages",
            baseUrl: "https://api.anthropic.com",
            apiKey: "sk-ant-test",
            models: [{ id: "claude-sonnet-4-5" }],
          },
          openai: {
            api: "openai-responses",
            baseUrl: "https://api.openai.com/v1",
            apiKey: "sk-openai-responses-only",
            models: [{ id: "gpt-5" }],
          },
          envRefUnset: {
            api: "openai-completions",
            baseUrl: "https://api.example.com/v1",
            apiKey: "UNSET_CUSTOM_API_KEY",
            models: [{ id: "chat-model" }],
          },
          lanPlainHttp: {
            api: "openai-completions",
            baseUrl: "http://192.168.1.50:11434/v1",
            apiKey: "sk-lan-plain-http",
            models: [{ id: "qwen-local" }],
          },
          credentialedUrl: {
            api: "openai-completions",
            baseUrl: "https://user:pass@api.example.com/v1",
            apiKey: "sk-cred",
            models: [{ id: "cred-model" }],
          },
          broken: {
            api: "openai-completions",
            baseUrl: "not-a-valid-url",
            apiKey: "sk-broken",
            models: [{ id: "bad-model" }],
          },
          customHeadersProvider: {
            api: "openai-completions",
            baseUrl: "https://api.gateway.example/v1",
            apiKey: "sk-header-provider",
            headers: { "X-Org-Id": "school-1" },
            models: [{ id: "gateway-chat" }],
          },
          modelOverrideApiOnly: {
            api: "openai-completions",
            baseUrl: "https://api.override.example/v1",
            apiKey: "sk-override-only",
            models: [
              { id: "responses-only-model", api: "openai-responses" },
              { id: "header-only-model", headers: { "X-Model-Key": "secret" } },
            ],
          },
        },
      })
    );
    const res1 = await resolveTeacherL5ModelEnv({ agentDir: anthropicOnly, env: {} });
    assert.deepEqual(res1, {});

    // 2. Built-in preset (deepseek) configured solely via auth.json -> falls back cleanly!
    const authOnlyDir = path.join(tmpDir, "auth-only-preset");
    fs.mkdirSync(authOnlyDir, { recursive: true });
    fs.writeFileSync(
      path.join(authOnlyDir, "auth.json"),
      JSON.stringify({ deepseek: { type: "api_key", key: "sk-ds-builtin" } })
    );
    const resPreset = await resolveTeacherL5ModelEnv({ agentDir: authOnlyDir, env: {} });
    assert.equal(resPreset.EDUPI_L5_MODEL_BASE_URL, "https://api.deepseek.com");
    assert.equal(resPreset.EDUPI_L5_MODEL_API_KEY, "sk-ds-builtin");
    assert.equal(resPreset.EDUPI_L5_CHEAP_MODEL, "deepseek-flash");
    assert.equal(resPreset.EDUPI_L5_STRONG_MODEL, "deepseek-v4-pro");

    // 3. Anthropic primary + secondary openai-completions provider -> falls back to OpenAI-compat with 2-tier routing
    const mixedDir = path.join(tmpDir, "mixed");
    fs.mkdirSync(mixedDir, { recursive: true });
    fs.writeFileSync(
      path.join(mixedDir, "settings.json"),
      JSON.stringify({ defaultProvider: "anthropic", defaultModel: "claude-sonnet-4-5" })
    );
    fs.writeFileSync(
      path.join(mixedDir, "models.json"),
      JSON.stringify({
        providers: {
          anthropic: {
            api: "anthropic-messages",
            baseUrl: "https://api.anthropic.com",
            apiKey: "sk-ant-test",
            models: [{ id: "claude-sonnet-4-5" }],
          },
          deepseek: {
            api: "openai-completions",
            baseUrl: "https://api.deepseek.com/v1",
            models: [{ id: "deepseek-reasoner" }, { id: "deepseek-mini" }],
          },
        },
      })
    );
    fs.writeFileSync(
      path.join(mixedDir, "auth.json"),
      JSON.stringify({ deepseek: { type: "api_key", key: "sk-ds-test" } })
    );
    const res2 = await resolveTeacherL5ModelEnv({ agentDir: mixedDir, env: {} });
    assert.equal(res2.EDUPI_L5_MODEL_BASE_URL, "https://api.deepseek.com/v1");
    assert.equal(res2.EDUPI_L5_MODEL_API_KEY, "sk-ds-test");
    assert.equal(res2.EDUPI_L5_ALLOW_LOOPBACK, "false");
    assert.equal(res2.EDUPI_L5_CHEAP_MODEL, "deepseek-mini");
    assert.equal(res2.EDUPI_L5_STRONG_MODEL, "deepseek-reasoner");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("ensureEduPiL5DaemonTarget enforces per-process auth token, deduplicates startups, hot-restarts on config change, and stages pure-JS bundle", async (t) => {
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
    // 1. Verify formal single-file bundle staging AND live smoke verification (/health 200 + /inbox 401)
    const fakeServerResources = path.join(tmpDir, "resources-server");
    const staged = await stageL5EngineBundle(candidateCore, fakeServerResources);
    assert.equal(staged.staged, true);
    assert.ok(staged.bytes > 100_000);
    assert.ok(staged.sha256.startsWith("sha256:"));
    assert.ok(fs.existsSync(staged.outfile));
    const verified = await verifyStagedL5EngineBundle(fakeServerResources, process.execPath);
    assert.equal(verified.ok, true);

    const dataRoot = path.join(tmpDir, "data-root");
    const stateRoot = path.join(tmpDir, "desktop-state");
    fs.mkdirSync(path.join(dataRoot, ".edupi", "memory"), { recursive: true });
    fs.mkdirSync(stateRoot, { recursive: true });
    fs.writeFileSync(
      path.join(dataRoot, ".edupi", "memory", "calendar.json"),
      JSON.stringify({ events: [{ id: "ev-1", date: "2026-12-09", name: "初二(3)班家长会" }] })
    );

    const baseEnv = {
      ...process.env,
      EDUPI_L5_ENGINE_URL: "",
      EDUPI_L5_CORE_ROOT: candidateCore,
      EDUPI_DATA_ROOT: dataRoot,
      PI_DESKTOP_STATE_DIR: stateRoot,
      EDUPI_L5_DISABLE_AUTO_MODEL: "1",
    };

    const [t1, t2] = await Promise.all([
      ensureEduPiL5DaemonTarget(baseEnv),
      ensureEduPiL5DaemonTarget(baseEnv),
    ]);
    assert.ok(t1 && t1.baseUrl.startsWith("http://127.0.0.1:"));
    assert.ok(t1.authToken && t1.authToken.length === 64);
    assert.equal(t1.baseUrl, t2?.baseUrl, "Concurrent startups must share one supervised daemon");
    assert.equal(t1.authToken, t2?.authToken);

    // Unauthenticated /inbox must be rejected (401); authenticated /inbox succeeds (200)
    const unauth = await fetch(`${t1.baseUrl}/inbox`);
    assert.equal(unauth.status, 401);
    const authed = await fetch(`${t1.baseUrl}/inbox`, {
      headers: { "x-edupi-l5-token": t1.authToken },
    });
    assert.equal(authed.status, 200);
    const inboxJson = await authed.json();
    assert.equal(inboxJson.ok, true);
    assert.equal(inboxJson.external_send, false);

    // Config change (teacher updates model settings) triggers clean hot-restart with fresh token
    const t3 = await ensureEduPiL5DaemonTarget({
      ...baseEnv,
      EDUPI_L5_DISABLE_AUTO_MODEL: "",
      EDUPI_L5_MODEL_BASE_URL: "http://127.0.0.1:9999/v1",
      EDUPI_L5_MODEL_API_KEY: "test-key-rotated",
      EDUPI_L5_ALLOW_LOOPBACK: "true",
      EDUPI_L5_CHEAP_MODEL: "cheap-v2",
      EDUPI_L5_STRONG_MODEL: "strong-v2",
    });
    assert.ok(t3 && t3.baseUrl.startsWith("http://127.0.0.1:"));
    assert.notEqual(t3.authToken, t1.authToken, "Hot restart must mint a fresh auth token");
    const inboxAfterReload = await fetch(`${t3.baseUrl}/inbox`, {
      headers: { "x-edupi-l5-token": t3.authToken },
    }).then((r) => r.json());
    assert.equal(inboxAfterReload.modelInfo?.cheapModelId, "cheap-v2");
    assert.equal(inboxAfterReload.modelInfo?.strongModelId, "strong-v2");
  } finally {
    await closeAllEduPiL5Daemons();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
