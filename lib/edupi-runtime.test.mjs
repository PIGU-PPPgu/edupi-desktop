import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";

const runtimePath = fileURLToPath(new URL("./edupi-runtime.ts", import.meta.url));
const childSource = [
  'import { createJiti } from "jiti";',
  "const jiti = createJiti(import.meta.url);",
  `const runtime = await jiti.import(${JSON.stringify(runtimePath)});`,
  "process.stdout.write(JSON.stringify({ dataRoot: runtime.EDUPI_ROOT, codeRoot: runtime.EDUPI_CODE_ROOT, extensionPaths: runtime.extensionPaths }));",
].join("\n");
const runtimeEnvKeys = ["EDUPI_CORE_ROOT", "EDUPI_DATA_ROOT", "EDUPI_PROJECT_ROOT"];

function loadRuntime(overrides = {}) {
  const env = { ...process.env };
  for (const key of runtimeEnvKeys) delete env[key];
  Object.assign(env, overrides);
  return JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", childSource], {
    cwd: process.cwd(),
    env,
    encoding: "utf8",
  }));
}

function assertExtensionPathsUnder(runtime, root) {
  const extensionsRoot = path.join(root, "extensions");
  assert.ok(runtime.extensionPaths.length > 0);
  assert.ok(runtime.extensionPaths.every((extensionPath) => extensionPath.startsWith(`${extensionsRoot}${path.sep}`)));
}

test("an aliased data root resolves to the same identity as Pi sessions", () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-runtime-alias-"));
  try {
    const target = path.join(temporary, "data"), alias = path.join(temporary, "alias");
    fs.mkdirSync(target);
    fs.symlinkSync(target, alias, process.platform === "win32" ? "junction" : "dir");
    assert.equal(loadRuntime({ EDUPI_DATA_ROOT: alias }).dataRoot, fs.realpathSync(target));
  } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
});

test("runtime roots can target independent data and Core projects", () => {
  const dataRoot = "/tmp/edupi-data-root";
  const codeRoot = "/tmp/edupi-core-root";
  const legacyRoot = "/tmp/edupi-legacy-root";
  const runtime = loadRuntime({
    EDUPI_DATA_ROOT: dataRoot,
    EDUPI_CORE_ROOT: codeRoot,
    EDUPI_PROJECT_ROOT: legacyRoot,
  });

  assert.equal(runtime.dataRoot, dataRoot);
  assert.equal(runtime.codeRoot, codeRoot);
  assertExtensionPathsUnder(runtime, codeRoot);
  assert.ok(runtime.extensionPaths.every((extensionPath) => !extensionPath.startsWith(`${dataRoot}${path.sep}`)));
});

test("legacy project-root configuration remains the shared fallback", () => {
  const legacyRoot = "/tmp/edupi-legacy-root";
  const legacyRuntime = loadRuntime({ EDUPI_PROJECT_ROOT: legacyRoot });
  assert.equal(legacyRuntime.dataRoot, legacyRoot);
  assert.equal(legacyRuntime.codeRoot, legacyRoot);
  assertExtensionPathsUnder(legacyRuntime, legacyRoot);

  const defaultRuntime = loadRuntime();
  const defaultRoot = path.resolve(process.cwd(), "../edupi");
  assert.equal(defaultRuntime.dataRoot, defaultRoot);
  assert.equal(defaultRuntime.codeRoot, defaultRoot);
  assertExtensionPathsUnder(defaultRuntime, defaultRoot);
});

test("RPC keeps desktop controls data-root-bound while extensions use the code root", async () => {
  const source = await readFile(new URL("./rpc-manager.ts", import.meta.url), "utf8");
  const startupSource = source.slice(source.indexOf("export async function startRpcSession"));

  assert.match(source, /import \{ builtinEducationSkillPaths, EDUPI_CODE_ROOT, EDUPI_ROOT, extensionPaths, prepareEducationResources \} from "\.\/edupi-runtime"/);
  assert.match(startupSource, /additionalExtensionPaths: extensionPaths/);
  assert.match(startupSource, /sessionIsEduPiDataRoot/);
  assert.match(startupSource, /sessionIsEduPiCoreRoot/);
  assert.equal((startupSource.match(/projectRoot: EDUPI_ROOT/g) ?? []).length, 6);
  assert.equal((startupSource.match(/projectRoot: EDUPI_CODE_ROOT/g) ?? []).length, 4);
  for (const root of ["EDUPI_ROOT", "EDUPI_CODE_ROOT"]) {
    assert.match(startupSource, new RegExp(`createEduPiClassroomTool\\(\\{ projectRoot: ${root} \\}\\)`));
  }
  assert.match(startupSource, /sessionIsEduPiDataRoot \? \[\.\.\.createEduPiCalendarTools\(\{ projectRoot: EDUPI_ROOT \}\)/);
  assert.match(startupSource, /sessionIsEduPiCoreRoot && !sessionIsEduPiDataRoot \? \[\.\.\.createEduPiCalendarTools\(\{ projectRoot: EDUPI_CODE_ROOT \}\)/);
  assert.doesNotMatch(startupSource, /createEduPiExternalConnectorTool/);
  assert.match(startupSource, /EDUPI_CODE_ROOT/);
});

test("Core v2 microkernel edupi_kernel.ts is resolved into extensionPaths and loaded in fresh data roots", async () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-runtime-v2-kernel-"));
  try {
    const coreRoot = path.join(temporary, "core-v2");
    const dataRoot = path.join(temporary, "fresh-teacher-data");
    const agentDir = path.join(temporary, "agent");
    fs.mkdirSync(path.join(coreRoot, "contracts"), { recursive: true });
    fs.mkdirSync(path.join(coreRoot, "extensions"), { recursive: true });
    fs.mkdirSync(dataRoot, { recursive: true });
    fs.mkdirSync(agentDir, { recursive: true });

    const kernelFile = path.join(coreRoot, "extensions", "edupi_kernel.ts");
    fs.writeFileSync(
      kernelFile,
      [
        "export default function register(pi) {",
        '  pi.on("context", async () => undefined);',
        '  pi.registerTool({ name: "edu_context_load", label: "Context", description: "test", parameters: { type: "object", properties: {} }, async execute() { return { content: [{ type: "text", text: "ok" }] }; } });',
        "}",
      ].join("\n"),
    );
    fs.writeFileSync(path.join(coreRoot, "extensions", "memory.ts"), "export default function legacy() {}\n");
    fs.writeFileSync(
      path.join(coreRoot, "contracts", "edupi-desktop-component-manifest.json"),
      JSON.stringify({ modules: [{ path: "extensions/edupi_kernel.ts" }], assets: [] }),
    );
    fs.writeFileSync(
      path.join(coreRoot, "package.json"),
      JSON.stringify({ pi: { extensions: ["./extensions/edupi_kernel.ts", "./extensions/unlisted.ts"] } }),
    );

    const runtime = loadRuntime({ EDUPI_DATA_ROOT: dataRoot, EDUPI_CORE_ROOT: coreRoot });
    assert.deepEqual(runtime.extensionPaths, [kernelFile]);

    // Manifest-only Core v2 bundle (without package.json) still resolves only edupi_kernel.ts
    fs.rmSync(path.join(coreRoot, "package.json"));
    const manifestOnlyRuntime = loadRuntime({ EDUPI_DATA_ROOT: dataRoot, EDUPI_CORE_ROOT: coreRoot });
    assert.deepEqual(manifestOnlyRuntime.extensionPaths, [kernelFile]);

    // Empty manifest loads zero extensions
    fs.writeFileSync(
      path.join(coreRoot, "contracts", "edupi-desktop-component-manifest.json"),
      JSON.stringify({ modules: [], assets: [] }),
    );
    const emptyManifestRuntime = loadRuntime({ EDUPI_DATA_ROOT: dataRoot, EDUPI_CORE_ROOT: coreRoot });
    assert.deepEqual(emptyManifestRuntime.extensionPaths, []);

    // Restore Core v2 manifest and prove createEduPiResourceLoader loads the microkernel in a fresh data root
    fs.writeFileSync(
      path.join(coreRoot, "contracts", "edupi-desktop-component-manifest.json"),
      JSON.stringify({ modules: [{ path: "extensions/edupi_kernel.ts" }], assets: [] }),
    );
    const loaderCheck = JSON.parse(execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        [
          'import { createJiti } from "jiti";',
          "const jiti = createJiti(import.meta.url);",
          `const runtime = await jiti.import(${JSON.stringify(runtimePath)});`,
          `const loader = runtime.createEduPiResourceLoader({ cwd: ${JSON.stringify(dataRoot)}, agentDir: ${JSON.stringify(agentDir)} });`,
          "await loader.reload();",
          "const ext = loader.getExtensions();",
          "const info = runtime.inspectEducationMicrokernel();",
          "process.stdout.write(JSON.stringify({",
          "  errors: ext.errors,",
          "  loadedPaths: ext.extensions.map(e => e.resolvedPath),",
          "  tools: ext.extensions.flatMap(e => [...e.tools.keys()]),",
          "  contextHooks: ext.extensions.reduce((n, e) => n + (e.handlers.get('context')?.length ?? 0), 0),",
          "  info,",
          "}));",
        ].join("\n"),
      ],
      {
        cwd: process.cwd(),
        env: { ...process.env, EDUPI_DATA_ROOT: dataRoot, EDUPI_CORE_ROOT: coreRoot },
        encoding: "utf8",
      },
    ));
    assert.deepEqual(loaderCheck.errors, []);
    assert.ok(loaderCheck.loadedPaths.map((entry) => fs.realpathSync(entry)).includes(fs.realpathSync(kernelFile)));
    assert.ok(loaderCheck.tools.includes("edu_context_load"));
    assert.equal(loaderCheck.contextHooks, 1);
    assert.equal(loaderCheck.info.registered_in_sessions, true);
    assert.equal(loaderCheck.info.extension_file_exists, true);
    assert.equal(loaderCheck.info.configured_extensions, 1);
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});

test("startRpcSession loads Core v2 edupi_kernel.ts tools and context hook in a fresh data root without project extensions", () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-rpc-v2-kernel-"));
  try {
    const dataRoot = path.join(temporary, "fresh-teacher-data");
    const agentDir = path.join(temporary, "agent");
    const sessionDir = path.join(temporary, "sessions");
    fs.mkdirSync(dataRoot, { recursive: true });
    fs.mkdirSync(agentDir, { recursive: true });
    fs.mkdirSync(sessionDir, { recursive: true });

    const realCoreRoot = process.env.EDUPI_CORE_ROOT && fs.existsSync(path.join(process.env.EDUPI_CORE_ROOT, "extensions", "edupi_kernel.ts"))
      ? process.env.EDUPI_CORE_ROOT
      : null;

    let targetCoreRoot = realCoreRoot;
    if (!targetCoreRoot) {
      targetCoreRoot = path.join(temporary, "fixture-core-v2");
      fs.mkdirSync(path.join(targetCoreRoot, "contracts"), { recursive: true });
      fs.mkdirSync(path.join(targetCoreRoot, "extensions"), { recursive: true });
      const toolIds = [
        "edu_context_load", "edu_math_verify", "edu_class_diagnose", "edu_class_optimize",
        "edu_verify_and_repair", "edu_artifact_deliver", "edu_web_research", "edu_memory_and_rsi",
      ];
      fs.writeFileSync(
        path.join(targetCoreRoot, "extensions", "edupi_kernel.ts"),
        [
          "export default function registerEduPiKernel(pi) {",
          '  pi.on("context", async () => undefined);',
          ...toolIds.map(
            (name) => `  pi.registerTool({ name: ${JSON.stringify(name)}, label: ${JSON.stringify(name)}, description: "v2 microkernel tool", parameters: { type: "object", properties: {} }, async execute() { return { content: [{ type: "text", text: "ok" }] }; } });`,
          ),
          "}",
        ].join("\n"),
      );
      fs.writeFileSync(
        path.join(targetCoreRoot, "contracts", "edupi-desktop-component-manifest.json"),
        JSON.stringify({ modules: [{ path: "extensions/edupi_kernel.ts" }], assets: [] }),
      );
      fs.writeFileSync(
        path.join(targetCoreRoot, "package.json"),
        JSON.stringify({ pi: { extensions: ["./extensions/edupi_kernel.ts"] } }),
      );
    }

    const rpcManagerPath = fileURLToPath(new URL("./rpc-manager.ts", import.meta.url));
    const coreV2Path = fileURLToPath(new URL("./edupi-core-v2.ts", import.meta.url));
    const resultFile = path.join(temporary, "rpc-kernel-result.json");
    execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        [
          'import fs from "node:fs";',
          'import { createJiti } from "jiti";',
          "const jiti = createJiti(import.meta.url);",
          `const rpc = await jiti.import(${JSON.stringify(rpcManagerPath)});`,
          `const coreV2 = await jiti.import(${JSON.stringify(coreV2Path)});`,
          `const started = await rpc.startRpcSession("v2-kernel-e2e-normal", "", ${JSON.stringify(dataRoot)}, { toolNames: ["read", "bash", "edit", "write"], isolatedSessionDir: ${JSON.stringify(sessionDir)} });`,
          "const allTools = started.session.inner.getAllTools().map(t => t.name);",
          "const activeTools = started.session.inner.getActiveToolNames();",
          "const extRes = started.session.inner.resourceLoader.getExtensions();",
          "const kernelExt = extRes.extensions.find(e => e.resolvedPath.endsWith('edupi_kernel.ts'));",
          "const contextHooks = kernelExt ? (kernelExt.handlers.get('context')?.length ?? 0) : 0;",
          "started.session.destroy();",
          `const toolFree = await rpc.startRpcSession("v2-kernel-e2e-empty", "", ${JSON.stringify(dataRoot)}, { toolNames: [], isolatedSessionDir: ${JSON.stringify(sessionDir)} });`,
          "const toolFreeActive = toolFree.session.inner.getActiveToolNames();",
          "toolFree.session.destroy();",
          "const snap = coreV2.buildDesktopCoreV2Snapshot({ skipPythonProbe: true });",
          `fs.writeFileSync(${JSON.stringify(resultFile)}, JSON.stringify({`,
          "  errors: extRes.errors,",
          "  kernelLoaded: Boolean(kernelExt),",
          "  contextHooks,",
          "  allTools,",
          "  activeTools,",
          "  toolFreeActive,",
          "  microkernel: snap.microkernel,",
          "}));",
        ].join("\n"),
      ],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          PI_CODING_AGENT_DIR: agentDir,
          EDUPI_DATA_ROOT: dataRoot,
          EDUPI_CORE_ROOT: targetCoreRoot,
          EDUPI_SAFE_MODE: "1",
        },
        encoding: "utf8",
      },
    );
    const result = JSON.parse(fs.readFileSync(resultFile, "utf8"));

    assert.deepEqual(result.errors, []);
    assert.equal(result.kernelLoaded, true);
    assert.equal(result.contextHooks, 1);
    for (const expectedTool of [
      "edu_context_load",
      "edu_math_verify",
      "edu_class_diagnose",
      "edu_class_optimize",
      "edu_verify_and_repair",
      "edu_artifact_deliver",
      "edu_web_research",
      "edu_memory_and_rsi",
    ]) {
      assert.ok(result.allTools.includes(expectedTool), `missing kernel tool ${expectedTool} in getAllTools()`);
      assert.ok(result.activeTools.includes(expectedTool), `missing kernel tool ${expectedTool} in getActiveToolNames()`);
    }
    assert.deepEqual(result.toolFreeActive, []);
    assert.equal(result.microkernel.active, true);
    assert.equal(result.microkernel.registered_in_sessions, true);
    assert.equal(result.microkernel.extension_file_exists, true);
    assert.equal(result.microkernel.configured_extensions, 1);
    assert.equal(result.microkernel.context_hooks, 1);
    assert.equal(result.microkernel.tools.length, 8);
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});
