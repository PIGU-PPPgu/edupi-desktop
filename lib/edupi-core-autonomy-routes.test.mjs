import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, {
  alias: {
    "@/": `${path.resolve(process.cwd())}/`,
  },
});

const coreRoot = process.env.EDUPI_CORE_ROOT;

function jsonReq(url, { method = "GET", body, host = "127.0.0.1:30141", contentType = "application/json" } = {}) {
  const headers = new Headers({ host });
  if (body !== undefined && contentType) headers.set("content-type", contentType);
  return new Request(url, {
    method,
    headers,
    ...(body !== undefined ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
  });
}

test("Core autonomy API routes enforce security guards and drive real Core L4-W, L5, and RSI v2.1 loops end-to-end", {
  skip: !coreRoot,
  timeout: 45_000,
}, async () => {
  const tmpData = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "edupi-autonomy-routes-")));
  const prevEnv = {
    EDUPI_DATA_ROOT: process.env.EDUPI_DATA_ROOT,
    EDUPI_DATA_ALLOWED_ROOT: process.env.EDUPI_DATA_ALLOWED_ROOT,
    EDUPI_CORE_ALLOWED_ROOT: process.env.EDUPI_CORE_ALLOWED_ROOT,
    PI_DESKTOP_STATE_DIR: process.env.PI_DESKTOP_STATE_DIR,
  };
  process.env.EDUPI_DATA_ROOT = tmpData;
  process.env.EDUPI_DATA_ALLOWED_ROOT = path.dirname(tmpData);
  process.env.EDUPI_CORE_ALLOWED_ROOT = path.dirname(coreRoot);
  process.env.PI_DESKTOP_STATE_DIR = path.join(tmpData, ".desktop-state");
  fs.mkdirSync(process.env.PI_DESKTOP_STATE_DIR, { recursive: true });

  const webIntelRoute = await jiti.import("../app/api/edupi/web-intel/route.ts");
  const l5Route = await jiti.import("../app/api/edupi/l5-workspace/route.ts");
  const rsiRoute = await jiti.import("../app/api/edupi/rsi/route.ts");
  const supervisor = await jiti.import("./edupi-runtime-supervisor.ts");
  const snapshot = await jiti.import("./edupi-core-snapshot.ts");

  try {
    // 1. Security checks: reject untrusted host & non-JSON POST
    const badHost = await rsiRoute.GET(jsonReq("http://127.0.0.1:30141/api/edupi/rsi", { host: "evil.example.com" }));
    assert.equal(badHost.status, 403);
    const badType = await l5Route.POST(jsonReq("http://127.0.0.1:30141/api/edupi/l5-workspace", {
      method: "POST",
      body: "plain",
      contentType: "text/plain",
    }));
    assert.equal(badType.status, 415);

    // 2. Web Intelligence live Core read
    const wiRes = await webIntelRoute.GET(jsonReq("http://127.0.0.1:30141/api/edupi/web-intel?limit=10"));
    assert.equal(wiRes.status, 200);
    const wiJson = await wiRes.json();
    assert.equal(wiJson.ok, true);
    assert.equal(wiJson.external_send, false);
    assert.ok(Array.isArray(wiJson.items));

    // 3. L5 Proactive Workspace cycle + negative feedback -> creates live reflection & prediction error
    const cycleRes = await l5Route.POST(jsonReq("http://127.0.0.1:30141/api/edupi/l5-workspace", {
      method: "POST",
      body: {
        action: "cycle",
        include_web_intel: true,
        observations: [{
          domain: "teaching_preparation",
          topic_key: "math:quadratic_functions",
          title: "下节二次函数难点待补充变式题",
          summary: "上次作业正确率偏低，建议提前准备两道阶梯变式题。",
          urgency: 0.88,
          evidence_quality: 0.9,
          evidence_ids: ["ev-obs-1", "ev-obs-2"],
          subject: "数学",
          grade_band: "初中",
        }],
      },
    }));
    assert.equal(cycleRes.status, 200);
    const cycleJson = await cycleRes.json();
    assert.equal(cycleJson.ok, true);
    assert.ok(cycleJson.workspace_size >= 1);

    const l5ReadRes = await l5Route.GET(jsonReq("http://127.0.0.1:30141/api/edupi/l5-workspace"));
    assert.equal(l5ReadRes.status, 200);
    const l5ReadJson = await l5ReadRes.json();
    assert.equal(l5ReadJson.ok, true);
    assert.ok(l5ReadJson.workspace.length >= 1);
    const predId = l5ReadJson.predictions[0]?.prediction_id ?? null;

    const fbRes = await l5Route.POST(jsonReq("http://127.0.0.1:30141/api/edupi/l5-workspace", {
      method: "POST",
      body: {
        action: "feedback",
        prediction_id: predId,
        domain: "teaching_preparation",
        topic_key: "math:quadratic_functions",
        decision: "reject",
        note: "本节已有完整讲义，暂不需要额外提醒",
      },
    }));
    assert.equal(fbRes.status, 200);
    const fbJson = await fbRes.json();
    assert.equal(fbJson.ok, true);
    assert.ok(fbJson.prediction_error.prediction_error > 0.45);

    // 4. RSI v2.1: default opt-out enforced, explicit opt-in -> distill -> live telemetry cycle -> skills -> revoke + purge
    const consentViewRes = await rsiRoute.GET(jsonReq("http://127.0.0.1:30141/api/edupi/rsi?view=consent"));
    assert.equal(consentViewRes.status, 200);
    const consentView = await consentViewRes.json();
    assert.equal(consentView.ok, true);
    assert.equal(consentView.consent.consented, false);
    assert.equal(consentView.notice.default_opt_in, false);

    const blockedDistillRes = await rsiRoute.POST(jsonReq("http://127.0.0.1:30141/api/edupi/rsi", {
      method: "POST",
      body: {
        action: "distill",
        turns: [{ intent_domain: "teaching_preparation", user_message: "请用 Markdown 表格整理，太长了" }],
      },
    }));
    assert.equal(blockedDistillRes.status, 200);
    const blockedDistill = await blockedDistillRes.json();
    assert.equal(blockedDistill.result.status, "skipped_no_consent");

    const optInRes = await rsiRoute.POST(jsonReq("http://127.0.0.1:30141/api/edupi/rsi", {
      method: "POST",
      body: {
        action: "update_consent",
        actor: "teacher-e2e",
        consented: true,
        agreement_version: consentView.notice.agreement_version,
      },
    }));
    assert.equal(optInRes.status, 200);
    assert.equal((await optInRes.json()).result.consent.consented, true);

    const distillRes = await rsiRoute.POST(jsonReq("http://127.0.0.1:30141/api/edupi/rsi", {
      method: "POST",
      body: {
        action: "distill",
        session_id: "route-test-1",
        turns: [{
          intent_domain: "teaching_preparation",
          user_message: "李明同学的教案太长了，请做成表格并附官方文件出处，电话13800138000",
        }],
      },
    }));
    assert.equal(distillRes.status, 200);
    const distillJson = await distillRes.json();
    assert.equal(distillJson.result.status, "distilled");
    assert.ok(distillJson.result.redactions_applied >= 2);

    const rsiCycleRes = await rsiRoute.POST(jsonReq("http://127.0.0.1:30141/api/edupi/rsi", {
      method: "POST",
      body: {
        action: "run_cycle",
        objective: "desktop_route_live_telemetry_cycle",
        surfaces: ["swarm_skills", "l5_weights"],
      },
    }));
    assert.equal(rsiCycleRes.status, 200);
    const rsiCycle = await rsiCycleRes.json();
    assert.equal(rsiCycle.result.status, "completed");
    assert.equal(rsiCycle.result.used_live_telemetry, true);
    assert.equal(rsiCycle.result.consented_feedback_used, true);

    const skillsViewRes = await rsiRoute.GET(jsonReq("http://127.0.0.1:30141/api/edupi/rsi?view=skills&disclosure=full&limit=10"));
    assert.equal(skillsViewRes.status, 200);
    const skillsView = await skillsViewRes.json();
    assert.equal(skillsView.ok, true);
    assert.ok(skillsView.skills.length >= 1);
    assert.ok(Array.isArray(skillsView.skills[0].procedure_steps));

    const healthViewRes = await rsiRoute.GET(jsonReq("http://127.0.0.1:30141/api/edupi/rsi?view=health"));
    assert.equal(healthViewRes.status, 200);
    const healthView = await healthViewRes.json();
    assert.equal(healthView.ok, true);
    assert.equal(healthView.label, "edupi-desktop-core-rsi");
    assert.ok(healthView.status.live_telemetry.l5_dismissal_rate > 0);

    const revokeRes = await rsiRoute.POST(jsonReq("http://127.0.0.1:30141/api/edupi/rsi", {
      method: "POST",
      body: {
        action: "update_consent",
        actor: "teacher-e2e",
        consented: false,
        purge_derived: true,
      },
    }));
    assert.equal(revokeRes.status, 200);
    const revokeJson = await revokeRes.json();
    assert.equal(revokeJson.result.consent.consented, false);
    assert.ok(revokeJson.result.purged_signals >= 1);
  } finally {
    try {
      const roots = snapshot.resolveEduPiBridgeRoots();
      const handle = await supervisor.ensureEduPiRuntime(roots);
      await handle.close();
    } catch { /* best-effort cleanup */ }
    for (const [key, value] of Object.entries(prevEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(tmpData, { recursive: true, force: true });
  }
});
