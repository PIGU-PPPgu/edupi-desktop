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
  buildSanitizedL5QuestionBankContext,
  closeAllEduPiL5Daemons,
  ensureEduPiL5DaemonTarget,
  extractForwardableL5Headers,
  pickTwoTierModelsForProvider,
  resolveAutoSupervisedL5Config,
  resolveL5BuiltinSkillsDir,
  resolveL5SciencePythonBin,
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

  // Aggregated multi-upstream gateway (e.g. magpie): never let `:free` rate-limited routes or
  // `-vl` vision models hijack cheapModelId, and prefer staying within strongModelId's namespace.
  const aggregated = pickTwoTierModelsForProvider({
    strongModelId: "group/coding-l3",
    providerModels: [
      { id: "openrouter/nvidia/nemotron-3.5-super-vl:free", cost: { input: 0, output: 0 } },
      { id: "workbuddy/hy4flash-free", cost: { input: 0, output: 0 } },
      { id: "openrouter/deepseek/deepseek-v4.1-flash", cost: { input: 0.02, output: 0.2 } },
      { id: "group/coding-free" },
      { id: "group/coding-l1", cost: { input: 0.113, output: 0.382 } },
      { id: "group/coding-l2", cost: { input: 2, output: 6 } },
      { id: "group/coding-l3", cost: { input: 5, output: 15 } },
    ],
    providerApi: "openai-completions",
  });
  assert.deepEqual(aggregated, {
    cheapModelId: "group/coding-l1",
    strongModelId: "group/coding-l3",
  });

  // Single non-namespaced provider: skip `:free` and `-vl` vision traps, choose lowest positive-priced chat text model
  const skipFreeAndVl = pickTwoTierModelsForProvider({
    strongModelId: "qwen-max",
    providerModels: [
      { id: "qwen-omni-turbo:free", cost: { input: 0, output: 0 } },
      { id: "qwen-vl-plus", cost: { input: 0.05, output: 0.1 } },
      { id: "qwen-turbo", cost: { input: 0.3, output: 0.6 } },
      { id: "qwen-max", cost: { input: 20, output: 60 } },
    ],
  });
  assert.deepEqual(skipFreeAndVl, {
    cheapModelId: "qwen-turbo",
    strongModelId: "qwen-max",
  });
});

test("extractForwardableL5Headers forwards safe headers and fails closed on forbidden or malformed headers", () => {
  assert.deepEqual(
    extractForwardableL5Headers({ "X-School-Tenant": "high-1" }, { "X-Org-Id": "school-2" }),
    { "X-School-Tenant": "high-1", "X-Org-Id": "school-2" }
  );
  assert.equal(extractForwardableL5Headers({ Cookie: "session=abc" }), null);
  assert.equal(extractForwardableL5Headers({ Authorization: "Bearer leak" }), null);
  assert.equal(extractForwardableL5Headers({ Host: "evil.example" }), null);
  assert.equal(extractForwardableL5Headers({ "X-Api-Key": "secret" }), null);
  assert.equal(extractForwardableL5Headers({ "X-Bad": "val\r\ninjected: 1" }), null);
  assert.equal(extractForwardableL5Headers({ "Invalid Name": "1" }), null);
});

test("resolveTeacherL5ModelEnv supports all 4 protocols + safe headers and reports honest fallback reasons", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-l5-model-proto-"));
  try {
    // 0. Disabled by env reports disabled_by_env explicitly
    assert.deepEqual(
      await resolveTeacherL5ModelEnv({
        agentDir: path.join(tmpDir, "missing"),
        env: { EDUPI_L5_DISABLE_AUTO_MODEL: "1" },
      }),
      { EDUPI_L5_FALLBACK_REASON: "disabled_by_env" }
    );

    // 1. Ineligible providers (unsupported protocol, unset ENV ref, LAN http, credentialed URL, broken URL, forbidden headers)
    const ineligibleDir = path.join(tmpDir, "ineligible");
    fs.mkdirSync(ineligibleDir, { recursive: true });
    fs.writeFileSync(
      path.join(ineligibleDir, "models.json"),
      JSON.stringify({
        providers: {
          bedrock: {
            api: "bedrock-converse-stream",
            baseUrl: "https://bedrock-runtime.us-east-1.amazonaws.com",
            apiKey: "sk-bedrock",
            models: [{ id: "claude-bedrock" }],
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
          forbiddenHeadersProvider: {
            api: "openai-completions",
            baseUrl: "https://api.gateway.example/v1",
            apiKey: "sk-header-provider",
            headers: { Cookie: "sid=secret", "X-Org-Id": "school-1" },
            models: [{ id: "gateway-chat" }],
          },
        },
      })
    );
    assert.deepEqual(await resolveTeacherL5ModelEnv({ agentDir: ineligibleDir, env: {} }), {
      EDUPI_L5_FALLBACK_REASON: "unsupported_custom_headers",
    });

    // 1b. OAuth-only auth.json reports oauth_provider_not_supported
    const oauthDir = path.join(tmpDir, "oauth-only");
    fs.mkdirSync(oauthDir, { recursive: true });
    fs.writeFileSync(
      path.join(oauthDir, "auth.json"),
      JSON.stringify({ openai: { type: "oauth", access: "tok-1" } })
    );
    assert.deepEqual(await resolveTeacherL5ModelEnv({ agentDir: oauthDir, env: {} }), {
      EDUPI_L5_FALLBACK_REASON: "oauth_provider_not_supported",
    });

    // 1c. Anthropic, OpenAI Responses, and Gemini native protocols all resolve cleanly!
    for (const [name, api, baseUrl, strong, cheap] of [
      ["anthropic", "anthropic-messages", "https://api.anthropic.com", "claude-sonnet-4-5", "claude-haiku-4-5"],
      ["openai", "openai-responses", "https://api.openai.com/v1", "gpt-5", "gpt-5-mini"],
      ["google", "google-generative-ai", "https://generativelanguage.googleapis.com", "gemini-2.5-pro", "gemini-2.5-flash"],
    ]) {
      const dir = path.join(tmpDir, `proto-${name}`);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        path.join(dir, "settings.json"),
        JSON.stringify({ defaultProvider: name, defaultModel: strong })
      );
      fs.writeFileSync(
        path.join(dir, "models.json"),
        JSON.stringify({
          providers: {
            [name]: {
              api,
              baseUrl,
              apiKey: `sk-${name}-test`,
              headers: { "X-School-Tenant": `tenant-${name}` },
              models: [
                { id: strong },
                { id: cheap },
                { id: "cross-proto-mini", api: "openai-completions", cost: { input: 0.001 } },
              ],
            },
          },
        })
      );
      const resolved = await resolveTeacherL5ModelEnv({ agentDir: dir, env: {} });
      assert.equal(resolved.EDUPI_L5_MODEL_API, api);
      assert.equal(resolved.EDUPI_L5_MODEL_BASE_URL, baseUrl);
      assert.equal(resolved.EDUPI_L5_MODEL_API_KEY, `sk-${name}-test`);
      assert.equal(resolved.EDUPI_L5_STRONG_MODEL, strong);
      assert.equal(
        resolved.EDUPI_L5_CHEAP_MODEL,
        cheap,
        `${name} cheap tier must not cross into openai-completions`
      );
      assert.deepEqual(JSON.parse(resolved.EDUPI_L5_MODEL_HEADERS_JSON), {
        "X-School-Tenant": `tenant-${name}`,
      });
    }

    // 2. Built-in preset (deepseek) configured solely via auth.json -> falls back cleanly!
    const authOnlyDir = path.join(tmpDir, "auth-only-preset");
    fs.mkdirSync(authOnlyDir, { recursive: true });
    fs.writeFileSync(
      path.join(authOnlyDir, "auth.json"),
      JSON.stringify({ deepseek: { type: "api_key", key: "sk-ds-builtin" } })
    );
    const resPreset = await resolveTeacherL5ModelEnv({ agentDir: authOnlyDir, env: {} });
    assert.equal(resPreset.EDUPI_L5_MODEL_API, "openai-completions");
    assert.equal(resPreset.EDUPI_L5_MODEL_BASE_URL, "https://api.deepseek.com");
    assert.equal(resPreset.EDUPI_L5_MODEL_API_KEY, "sk-ds-builtin");
    assert.equal(resPreset.EDUPI_L5_CHEAP_MODEL, "deepseek-flash");
    assert.equal(resPreset.EDUPI_L5_STRONG_MODEL, "deepseek-v4-pro");

    // 3. Anthropic primary + secondary openai-completions provider -> honors teacher's default Anthropic primary directly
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
            models: [{ id: "claude-sonnet-4-5" }, { id: "claude-haiku-4-5" }],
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
    assert.equal(res2.EDUPI_L5_MODEL_API, "anthropic-messages");
    assert.equal(res2.EDUPI_L5_MODEL_BASE_URL, "https://api.anthropic.com");
    assert.equal(res2.EDUPI_L5_MODEL_API_KEY, "sk-ant-test");
    assert.equal(res2.EDUPI_L5_ALLOW_LOOPBACK, "false");
    assert.equal(res2.EDUPI_L5_CHEAP_MODEL, "claude-haiku-4-5");
    assert.equal(res2.EDUPI_L5_STRONG_MODEL, "claude-sonnet-4-5");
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
    assert.equal(inboxJson.modelInfo?.fallbackReason, "disabled_by_env");

    // Config change (teacher updates model settings) triggers clean hot-restart with fresh token
    const t3 = await ensureEduPiL5DaemonTarget({
      ...baseEnv,
      EDUPI_L5_DISABLE_AUTO_MODEL: "",
      EDUPI_L5_MODEL_API: "anthropic-messages",
      EDUPI_L5_MODEL_HEADERS_JSON: JSON.stringify({ "X-School-Tenant": "t-1" }),
      EDUPI_L5_MODEL_BASE_URL: "http://127.0.0.1:9999",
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
    assert.equal(inboxAfterReload.modelInfo?.apiProtocol, "anthropic-messages");
    assert.equal(inboxAfterReload.modelInfo?.hasCustomHeaders, true);
    assert.equal(inboxAfterReload.modelInfo?.cheapModelId, "cheap-v2");
    assert.equal(inboxAfterReload.modelInfo?.strongModelId, "strong-v2");
    // Wave D: supervised daemon receives EDUPI_L5_SKILLS_DIR (47 built-in skills loaded)
    assert.equal(inboxAfterReload.skillCatalogSummary?.builtinCount, 47);
  } finally {
    await closeAllEduPiL5Daemons();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Wave D: resolveL5BuiltinSkillsDir skips symlink dirs and buildSanitizedL5QuestionBankContext never leaks tokens or API keys", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-l5-wd-sup-"));
  try {
    const outsideSkills = path.join(tmpDir, "outside");
    const symSkills = path.join(tmpDir, "sym-skills");
    const realSkills = path.join(tmpDir, "core", "skills");
    fs.mkdirSync(outsideSkills, { recursive: true });
    fs.mkdirSync(realSkills, { recursive: true });
    fs.symlinkSync(outsideSkills, symSkills);

    const fakeEntry = path.join(tmpDir, "core", "packages", "l5-engine", "src", "l5_daemon_host.ts");
    // Symlinked explicit EDUPI_L5_SKILLS_DIR is skipped, falling back safely to real Core skills/
    const resolved = resolveL5BuiltinSkillsDir(fakeEntry, { EDUPI_L5_SKILLS_DIR: symSkills });
    assert.equal(resolved, realSkills);

    // Packaged app sibling resources/edupi-core/skills layout
    const pkgEntry = path.join(tmpDir, "pkg", "server", "l5-engine", "l5_daemon_host.bundle.mjs");
    const pkgSkills = path.join(tmpDir, "pkg", "edupi-core", "skills");
    fs.mkdirSync(pkgSkills, { recursive: true });
    assert.equal(resolveL5BuiltinSkillsDir(pkgEntry, {}), pkgSkills);

    // Question bank connector file with sensitive OAuth tokens & API keys -> ZERO secret leakage
    const dataRoot = path.join(tmpDir, "data");
    const connDir = path.join(dataRoot, ".edupi", "connectors");
    fs.mkdirSync(connDir, { recursive: true });
    fs.writeFileSync(
      path.join(connDir, "question-banks.json"),
      JSON.stringify({
        version: 1,
        providers: {
          jyeoo: {
            provider: "jyeoo",
            authMode: "oauth",
            clientId: "secret-client-id",
            accessToken: "secret-access-token-xyz",
            refreshToken: "secret-refresh-token-xyz",
            apiKey: "secret-api-key-xyz",
            connectedAt: "2026-12-05T00:00:00Z",
            updatedAt: "2026-12-05T00:00:00Z",
            tools: [{ name: "search_questions", description: "search" }],
          },
        },
      })
    );
    const qbCtx = buildSanitizedL5QuestionBankContext(dataRoot);
    assert.ok(qbCtx);
    const serialized = JSON.stringify(qbCtx);
    assert.equal(serialized.includes("secret-"), false, serialized);
    const jyeoo = qbCtx.providers.find((p) => p.id === "jyeoo");
    assert.equal(jyeoo?.connected, true);
    assert.deepEqual(qbCtx.candidateHints, []);

    // Science venv python resolution: explicit override > ~/.edupi/science-venv/bin/python3 > graceful null
    const fakeHome = path.join(tmpDir, "home");
    assert.equal(resolveL5SciencePythonBin({}, fakeHome), null);
    assert.equal(
      resolveL5SciencePythonBin({ EDUPI_PYTHON_BIN: "/custom/python3" }, fakeHome),
      "/custom/python3"
    );
    const fakePy =
      process.platform === "win32"
        ? path.join(fakeHome, ".edupi", "science-venv", "Scripts", "python.exe")
        : path.join(fakeHome, ".edupi", "science-venv", "bin", "python3");
    fs.mkdirSync(path.dirname(fakePy), { recursive: true });
    fs.writeFileSync(fakePy, "#!/bin/sh\n");
    assert.equal(resolveL5SciencePythonBin({}, fakeHome), fakePy);
    assert.equal(resolveL5SciencePythonBin({ EDUPI_PYTHON_BIN: "   " }, fakeHome), fakePy);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
