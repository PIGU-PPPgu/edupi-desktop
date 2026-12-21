import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const { GET, POST } = await jiti.import("./route.ts");
const { isL5EngineApiRequestAllowed } = await jiti.import("../../../../lib/edupi-l5-api-auth.ts");
const { resolveL5EngineBaseUrl } = await jiti.import("../../../../lib/edupi-l5-engine-client.ts");

function makeRequest(url, init = {}) {
  return new Request(url, {
    ...init,
    headers: {
      host: "127.0.0.1:30141",
      origin: "http://127.0.0.1:30141",
      ...(init.headers || {}),
    },
  });
}

test("resolveL5EngineBaseUrl enforces loopback-only URLs", () => {
  assert.equal(
    resolveL5EngineBaseUrl({ EDUPI_L5_ENGINE_URL: "http://127.0.0.1:30361/" }),
    "http://127.0.0.1:30361"
  );
  assert.equal(
    resolveL5EngineBaseUrl({ EDUPI_L5_ENGINE_URL: "http://[::1]:30361/" }),
    "http://[::1]:30361"
  );
  assert.throws(
    () => resolveL5EngineBaseUrl({ EDUPI_L5_ENGINE_URL: "https://evil.example.com" }),
    /loopback_only/
  );
  assert.throws(
    () => resolveL5EngineBaseUrl({ EDUPI_L5_ENGINE_URL: "http://user:pass@127.0.0.1:30361" }),
    /credentials_forbidden/
  );
});

test("isL5EngineApiRequestAllowed enforces desktop token in packaged mode and blocks LAN/cross-site in dev", () => {
  const prev = process.env.PI_DESKTOP_API_TOKEN;
  try {
    // Dev mode (no desktop token): loopback allowed, LAN IP & cross-site blocked
    delete process.env.PI_DESKTOP_API_TOKEN;
    assert.equal(
      isL5EngineApiRequestAllowed(makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine")),
      true
    );
    assert.equal(
      isL5EngineApiRequestAllowed(
        new Request("http://192.168.1.50:30141/api/edupi/l5-engine", {
          headers: { host: "192.168.1.50:30141", origin: "http://192.168.1.50:30141" },
        })
      ),
      false
    );
    assert.equal(
      isL5EngineApiRequestAllowed(
        makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", {
          headers: { "sec-fetch-site": "cross-site" },
        })
      ),
      false
    );

    // Packaged Desktop mode (PI_DESKTOP_API_TOKEN present): requires matching X-Pi-Desktop-Token
    const desktopToken = "a".repeat(64);
    process.env.PI_DESKTOP_API_TOKEN = desktopToken;
    assert.equal(
      isL5EngineApiRequestAllowed(makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine")),
      false
    );
    assert.equal(
      isL5EngineApiRequestAllowed(
        makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", {
          headers: { "x-pi-desktop-token": "wrong-token" },
        })
      ),
      false
    );
    assert.equal(
      isL5EngineApiRequestAllowed(
        makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", {
          headers: { "x-pi-desktop-token": desktopToken },
        })
      ),
      true
    );
  } finally {
    if (prev === undefined) delete process.env.PI_DESKTOP_API_TOKEN;
    else process.env.PI_DESKTOP_API_TOKEN = prev;
  }
});

test("GET gracefully returns offline snapshot when L5 daemon is unreachable", async () => {
  const prevUrl = process.env.EDUPI_L5_ENGINE_URL;
  const prevToken = process.env.PI_DESKTOP_API_TOKEN;
  delete process.env.PI_DESKTOP_API_TOKEN;
  process.env.EDUPI_L5_ENGINE_URL = "http://127.0.0.1:1";
  try {
    const res = await GET(makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine"));
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.connected, false);
    assert.equal(body.external_send, false);
    assert.equal(body.fact_write, false);
  } finally {
    if (prevUrl === undefined) delete process.env.EDUPI_L5_ENGINE_URL;
    else process.env.EDUPI_L5_ENGINE_URL = prevUrl;
    if (prevToken === undefined) delete process.env.PI_DESKTOP_API_TOKEN;
    else process.env.PI_DESKTOP_API_TOKEN = prevToken;
  }
});

test("GET and POST forward daemon auth token, enforce desktop token, and handle Unicode RFC 5987 artifact downloads", async () => {
  const received = [];
  const daemonToken = "b".repeat(64);
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const bodyText = Buffer.concat(chunks).toString("utf8");
    received.push({
      method: req.method,
      url: req.url,
      daemonToken: req.headers["x-edupi-l5-token"],
      body: bodyText ? JSON.parse(bodyText) : null,
    });

    if (req.headers["x-edupi-l5-token"] !== daemonToken) {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "unauthorized" }));
      return;
    }

    if ((req.url || "").startsWith("/inbox")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          mode: "deterministic_local",
          pendingApprovals: [
            {
              runId: "run-1",
              status: "suspended",
              createdAt: "2026-12-03T01:00:00Z",
              updatedAt: "2026-12-03T01:00:00Z",
              suspendPayload: {
                preparedCount: 2,
                interceptedCount: 3,
                primaryCategory: "parent_meeting",
                readySummary: ["已备好家长会材料"],
                readyPackDocxPath: "/tmp/l5-engine/ready-packs/家长会沟通包.docx",
                external_send: false,
                fact_write: false,
              },
            },
          ],
          recentCompleted: [],
          learnedPreferences: {
            maxParentOutlineBullets: 3,
            suppressExamSuggestionsFridayAfternoon: true,
            dismissedCategories: [],
            recentFeedbackNotes: [],
          },
          recentTraces: [
            {
              traceId: "tr-1",
              spanId: "sp-1",
              name: "workflow run",
              spanType: "workflow_run",
              status: "success",
              startedAt: "2026-12-03T01:00:00Z",
              endedAt: "2026-12-03T01:00:01Z",
            },
          ],
          external_send: false,
          fact_write: false,
        })
      );
      return;
    }
    if (req.url === "/traces/tr-1") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          trace: {
            traceId: "tr-1",
            spans: [
              {
                traceId: "tr-1",
                spanId: "sp-1",
                name: "workflow run",
                spanType: "workflow_run",
                startedAt: "2026-12-03T01:00:00Z",
              },
            ],
          },
        })
      );
      return;
    }
    if (req.url === `/artifacts/${encodeURIComponent("家长会沟通包.docx")}`) {
      res.writeHead(200, {
        "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      });
      res.end(Buffer.from("PK\x03\x04mock-docx"));
      return;
    }
    if (req.url === "/perception/ingest") {
      const parsedBody = bodyText ? JSON.parse(bodyText) : {};
      res.writeHead(200, { "content-type": "application/json" });
      if (Array.isArray(parsedBody.events)) {
        res.end(
          JSON.stringify({
            ok: true,
            accepted: parsedBody.events.length,
            deduplicated: 0,
            cruiseScheduled: parsedBody.triggerCruise !== false,
            external_send: false,
            fact_write: false,
          })
        );
      } else {
        res.end(
          JSON.stringify({
            ok: true,
            eventId: parsedBody.event?.eventId || "ev-1",
            deduplicated: false,
            cruiseScheduled: parsedBody.triggerCruise !== false,
            external_send: false,
            fact_write: false,
          })
        );
      }
      return;
    }
    if (req.url === "/approve") {
      const parsedBody = bodyText ? JSON.parse(bodyText) : {};
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          runId: "run-1",
          status: "success",
          ...(parsedBody.decision === "modify" && parsedBody.rewrite
            ? {
                rewrittenRun: {
                  runId: "run-2",
                  status: "suspended",
                  suspendPayload: {
                    revision: 2,
                    parentRunId: "run-1",
                    revisionFeedback: parsedBody.feedback,
                    readyPackDocxPath: "/etc/evil/家长会沟通包-v2.docx",
                    readyPackMarkdownPath: "/tmp/external/ready-packs/家长会沟通包-v2.md",
                  },
                },
              }
            : {}),
          learnedPreferences: {
            maxParentOutlineBullets: 3,
            suppressExamSuggestionsFridayAfternoon: true,
            dismissedCategories: ["parent_meeting"],
            recentFeedbackNotes: ["精简3条要点"],
          },
        })
      );
      return;
    }
    res.writeHead(404);
    res.end("{}");
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const prevUrl = process.env.EDUPI_L5_ENGINE_URL;
  const prevAuth = process.env.EDUPI_L5_AUTH_TOKEN;
  const prevDesktopToken = process.env.PI_DESKTOP_API_TOKEN;
  const desktopToken = "c".repeat(64);
  process.env.EDUPI_L5_ENGINE_URL = `http://127.0.0.1:${port}`;
  process.env.EDUPI_L5_AUTH_TOKEN = daemonToken;
  process.env.PI_DESKTOP_API_TOKEN = desktopToken;

  const authHeaders = { "x-pi-desktop-token": desktopToken };

  try {
    // Missing desktop token -> 403
    const unauthRes = await GET(makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine"));
    assert.equal(unauthRes.status, 403);

    const inboxRes = await GET(
      makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", { headers: authHeaders })
    );
    const inbox = await inboxRes.json();
    assert.equal(inboxRes.status, 200);
    assert.equal(inbox.connected, true);
    assert.equal(inbox.pendingApprovals.length, 1);
    assert.equal(inbox.external_send, false);
    assert.equal(received.at(-1).daemonToken, daemonToken);

    const traceRes = await GET(
      makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine?traceId=tr-1", {
        headers: authHeaders,
      })
    );
    const traceBody = await traceRes.json();
    assert.equal(traceRes.status, 200);
    assert.equal(traceBody.trace.spans.length, 1);

    // Unicode Chinese .docx filename downloads cleanly with RFC 5987 Content-Disposition
    const dlRes = await GET(
      makeRequest(
        `http://127.0.0.1:30141/api/edupi/l5-engine?artifact=${encodeURIComponent("家长会沟通包.docx")}&download=1`,
        { headers: authHeaders }
      )
    );
    assert.equal(dlRes.status, 200);
    const cd = dlRes.headers.get("content-disposition") || "";
    assert.match(cd, /filename="edupi-l5-ready-pack\.docx"/);
    assert.match(cd, /filename\*=UTF-8''/);
    assert.equal(dlRes.headers.get("x-content-type-options"), "nosniff");

    // Reject invalid decision
    const badRes = await POST(
      makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", {
        method: "POST",
        headers: { ...authHeaders, "content-type": "application/json" },
        body: JSON.stringify({ action: "approve", runId: "run-1", decision: "send_now" }),
      })
    );
    assert.equal(badRes.status, 400);

    // Valid dismiss decision forwards dismissedCategory
    const okRes = await POST(
      makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", {
        method: "POST",
        headers: { ...authHeaders, "content-type": "application/json" },
        body: JSON.stringify({
          action: "approve",
          runId: "run-1",
          decision: "dismiss",
          feedback: "",
          dismissedCategory: "parent_meeting",
        }),
      })
    );
    const okBody = await okRes.json();
    assert.equal(okRes.status, 200);
    assert.equal(okBody.ok, true);
    assert.equal(okBody.external_send, false);
    assert.equal(received.at(-1).url, "/approve");
    assert.equal(received.at(-1).body.dismissedCategory, "parent_meeting");

    // GET ?wake=1 lightweight daemon startup wake (no /inbox fetch required)
    const countBeforeWake = received.length;
    const wakeRes = await GET(
      makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine?wake=1", { headers: authHeaders })
    );
    const wakeBody = await wakeRes.json();
    assert.equal(wakeRes.status, 200);
    assert.equal(wakeBody.ok, true);
    assert.equal(wakeBody.woke, true);
    assert.equal(wakeBody.connected, true);
    assert.equal(received.length, countBeforeWake);

    // POST approve with decision=modify forwards rewrite=true and strips directory prefix on external rewrittenRun paths
    const modRes = await POST(
      makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", {
        method: "POST",
        headers: { ...authHeaders, "content-type": "application/json" },
        body: JSON.stringify({
          action: "approve",
          runId: "run-1",
          decision: "modify",
          feedback: "语气更温和，精简3条",
          rewrite: true,
        }),
      })
    );
    const modBody = await modRes.json();
    assert.equal(modRes.status, 200);
    assert.equal(modBody.ok, true);
    assert.equal(received.at(-1).body.rewrite, true);
    assert.equal(modBody.rewrittenRun?.suspendPayload?.revision, 2);
    assert.equal(
      modBody.rewrittenRun?.suspendPayload?.readyPackDocxPath,
      "家长会沟通包-v2.docx"
    );
    assert.equal(
      modBody.rewrittenRun?.suspendPayload?.readyPackMarkdownPath,
      "家长会沟通包-v2.md"
    );

    // Wave B: batch ingest validation (empty / invalid item / valid batch + triggerCruise)
    const emptyBatchRes = await POST(
      makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", {
        method: "POST",
        headers: { ...authHeaders, "content-type": "application/json" },
        body: JSON.stringify({ action: "ingest_perception", events: [] }),
      })
    );
    assert.equal(emptyBatchRes.status, 400);

    const badItemBatchRes = await POST(
      makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", {
        method: "POST",
        headers: { ...authHeaders, "content-type": "application/json" },
        body: JSON.stringify({
          action: "ingest_perception",
          events: [{ source: "unknown_source", content: "x" }],
        }),
      })
    );
    assert.equal(badItemBatchRes.status, 400);

    const okBatchRes = await POST(
      makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", {
        method: "POST",
        headers: { ...authHeaders, "content-type": "application/json" },
        body: JSON.stringify({
          action: "ingest_perception",
          triggerCruise: false,
          events: [
            { eventId: "b-1", source: "im_message", content: "钉钉通知" },
            { eventId: "b-2", source: "web_intel_alert", content: "教研动态" },
          ],
        }),
      })
    );
    const okBatchBody = await okBatchRes.json();
    assert.equal(okBatchRes.status, 200);
    assert.equal(okBatchBody.accepted, 2);
    assert.equal(okBatchBody.cruiseScheduled, false);
    assert.equal(received.at(-1).body.events.length, 2);
    assert.equal(received.at(-1).body.triggerCruise, false);
  } finally {
    if (prevUrl === undefined) delete process.env.EDUPI_L5_ENGINE_URL;
    else process.env.EDUPI_L5_ENGINE_URL = prevUrl;
    if (prevAuth === undefined) delete process.env.EDUPI_L5_AUTH_TOKEN;
    else process.env.EDUPI_L5_AUTH_TOKEN = prevAuth;
    if (prevDesktopToken === undefined) delete process.env.PI_DESKTOP_API_TOKEN;
    else process.env.PI_DESKTOP_API_TOKEN = prevDesktopToken;
    await new Promise((resolve) => server.close(resolve));
  }
});

test("Wave C: POST manage_preference validates inputs and forwards upsert/delete/restore_category to daemon /preferences", async () => {
  const received = [];
  const daemonToken = "c".repeat(64);
  const desktopToken = "d".repeat(64);
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : null;
    received.push({
      method: req.method,
      url: req.url,
      token: req.headers["x-edupi-l5-token"],
      body,
    });
    if (req.method === "POST" && req.url === "/preferences") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          learnedPreferences: {
            maxParentOutlineBullets: null,
            suppressExamSuggestionsFridayAfternoon: false,
            dismissedCategories: [],
            recentFeedbackNotes: [],
          },
          styleProfile: {
            tone: "warm_encouraging",
            structureStyle: "balanced",
            maxParentOutlineBullets: null,
            maxDmReplyChars: 120,
            forbiddenPhrases: ["冲刺"],
            preferredAngles: [],
            suppressExamSuggestionsFridayAfternoon: false,
            dismissedCategories: [],
          },
          styleMemories: [],
          external_send: false,
          fact_write: false,
        })
      );
      return;
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: false, error: "not_found" }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;

  const prevUrl = process.env.EDUPI_L5_ENGINE_URL;
  const prevAuth = process.env.EDUPI_L5_AUTH_TOKEN;
  const prevDesktopToken = process.env.PI_DESKTOP_API_TOKEN;
  process.env.EDUPI_L5_ENGINE_URL = `http://127.0.0.1:${port}`;
  process.env.EDUPI_L5_AUTH_TOKEN = daemonToken;
  process.env.PI_DESKTOP_API_TOKEN = desktopToken;
  const authHeaders = {
    "x-pi-desktop-token": desktopToken,
    "content-type": "application/json",
  };
  const sendPref = (payload) =>
    POST(
      makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ action: "manage_preference", ...payload }),
      })
    );

  try {
    // Invalid inputs rejected locally with 400 (never hitting daemon)
    assert.equal((await sendPref({ operation: "reset_all" })).status, 400);
    assert.equal((await sendPref({ operation: "upsert", kind: "unknown" })).status, 400);
    assert.equal(
      (await sendPref({ operation: "upsert", kind: "feedback_note", note: "短" })).status,
      400
    );
    assert.equal(
      (await sendPref({ operation: "upsert", kind: "feedback_note", note: "有效备注", scope: "bad_scope" })).status,
      400
    );
    assert.equal(
      (await sendPref({ operation: "upsert", kind: "max_dm_reply_chars", value: 20 })).status,
      400
    );
    assert.equal(
      (await sendPref({ operation: "upsert", kind: "max_parent_outline_bullets", value: 12 })).status,
      400
    );
    assert.equal(
      (await sendPref({ operation: "upsert", kind: "tone", value: "angry" })).status,
      400
    );
    assert.equal((await sendPref({ operation: "delete" })).status, 400);
    assert.equal((await sendPref({ operation: "delete", memoryId: -1 })).status, 400);
    assert.equal((await sendPref({ operation: "delete", memoryId: true })).status, 400);
    assert.equal((await sendPref({ operation: "delete", memoryId: [1] })).status, 400);
    assert.equal(
      (await sendPref({ operation: "delete", prefKey: "raw_feedback_note" })).status,
      400
    );
    assert.equal(
      (await sendPref({ operation: "delete", prefKey: "tone_style", prefValue: 123 })).status,
      400
    );
    assert.equal((await sendPref({ operation: "delete", prefValue: "orphan" })).status, 400);
    assert.equal(
      (await sendPref({ operation: "upsert", kind: "max_parent_outline_bullets", value: true })).status,
      400
    );
    assert.equal(
      (await sendPref({ operation: "upsert", kind: "max_dm_reply_chars", value: [120] })).status,
      400
    );
    assert.equal(
      (await sendPref({ operation: "delete", prefKey: "forbidden_phrase" })).status,
      400
    );
    assert.equal(
      (await sendPref({ operation: "restore_category", category: "bad category!" })).status,
      400
    );
    assert.equal(
      (await sendPref({ operation: "restore_category", category: "../escape" })).status,
      400
    );
    assert.equal(received.length, 0, "Invalid requests must not reach daemon");

    // Valid upsert
    const upRes = await sendPref({
      operation: "upsert",
      kind: "feedback_note",
      scope: "parent_dm_reply",
      note: "私信请更温和，控制在120字以内，不要写「冲刺」",
    });
    const upJson = await upRes.json();
    assert.equal(upRes.status, 200);
    assert.equal(upJson.external_send, false);
    assert.equal(upJson.fact_write, false);
    assert.equal(received.at(-1).url, "/preferences");
    assert.equal(received.at(-1).token, daemonToken);
    assert.deepEqual(received.at(-1).body, {
      action: "upsert",
      kind: "feedback_note",
      value: "私信请更温和，控制在120字以内，不要写「冲刺」",
      scope: "parent_dm_reply",
      note: "私信请更温和，控制在120字以内，不要写「冲刺」",
    });

    // Valid delete
    const delRes = await sendPref({
      operation: "delete",
      memoryId: 7,
      prefKey: "forbidden_phrase",
      prefValue: "冲刺",
    });
    assert.equal(delRes.status, 200);
    assert.deepEqual(received.at(-1).body, {
      action: "delete",
      memoryId: 7,
      prefKey: "forbidden_phrase",
      prefValue: "冲刺",
    });

    // Valid restore_category (both canonical Wave C and legacy persisted category identifiers)
    const rstRes = await sendPref({
      operation: "restore_category",
      category: "weekly_class_brief",
    });
    assert.equal(rstRes.status, 200);
    assert.deepEqual(received.at(-1).body, {
      action: "restore_category",
      category: "weekly_class_brief",
    });
    const rstLegacyRes = await sendPref({
      operation: "restore_category",
      category: "parent_meeting",
    });
    assert.equal(rstLegacyRes.status, 200);
    assert.deepEqual(received.at(-1).body, {
      action: "restore_category",
      category: "parent_meeting",
    });
  } finally {
    if (prevUrl === undefined) delete process.env.EDUPI_L5_ENGINE_URL;
    else process.env.EDUPI_L5_ENGINE_URL = prevUrl;
    if (prevAuth === undefined) delete process.env.EDUPI_L5_AUTH_TOKEN;
    else process.env.EDUPI_L5_AUTH_TOKEN = prevAuth;
    if (prevDesktopToken === undefined) delete process.env.PI_DESKTOP_API_TOKEN;
    else process.env.PI_DESKTOP_API_TOKEN = prevDesktopToken;
    await new Promise((resolve) => server.close(resolve));
  }
});

test("Wave D: serves .pptx/.xlsx with strict PK magic & OOXML MIME, sanitizes artifact paths, and validates zero-secret questionBankContext", async () => {
  const received = [];
  const pkHeader = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const rawBody = Buffer.concat(chunks).toString("utf8");
      received.push({ method: req.method, url: req.url, body: rawBody ? JSON.parse(rawBody) : null });
      if ((req.url || "").startsWith("/inbox")) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            ok: true,
            pendingApprovals: [
              {
                runId: "wd-r1",
                status: "suspended",
                createdAt: "2026-12-05T00:00:00Z",
                updatedAt: "2026-12-05T00:00:00Z",
                suspendPayload: {
                  workflowNotice: "备货完成",
                  teacherId: "t1",
                  preparedCount: 1,
                  interceptedCount: 0,
                  readyPackDocxPath: "/evil/outside/pack.docx",
                  readyPackPptxPath: "/evil/outside/deck.pptx",
                  readyPackXlsxPath: "/evil/outside/sheet.xlsx",
                  readyPackMarkdownPath: "/evil/outside/pack.md",
                  docxVerified: true,
                  pptxVerified: true,
                  xlsxVerified: true,
                  pptxSlideCount: 5,
                  xlsxFormulaCount: 14,
                  readySummary: ["已备好"],
                  studentOutlineBulletCounts: {},
                  gvrVerified: true,
                  external_send: false,
                  fact_write: false,
                },
              },
            ],
            recentCompleted: [],
            recentTraces: [],
            skillCatalogSummary: { totalCount: 47, builtinCount: 47, crystallizedCount: 0 },
            external_send: false,
            fact_write: false,
          })
        );
        return;
      }
      if (req.url === "/artifacts/deck.pptx" || req.url === "/artifacts/sheet.xlsx") {
        // Deliberately send hostile upstream content-type to verify Desktop forces canonical OOXML MIME
        res.writeHead(200, { "content-type": "text/html" });
        res.end(pkHeader);
        return;
      }
      if (req.url === "/artifacts/forged.pptx" || req.url === "/artifacts/forged.xlsx") {
        res.writeHead(200, { "content-type": "application/octet-stream" });
        res.end(Buffer.from("<html>not a zip</html>"));
        return;
      }
      if (req.url === "/cycle") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            ok: true,
            runId: "wd-c1",
            status: "suspended",
            suspendPayload: {
              readyPackPptxPath: "/tmp/external/out.pptx",
              readyPackXlsxPath: "/tmp/external/out.xlsx",
              readyPackDocxPath: "/tmp/external/out.docx",
              readyPackMarkdownPath: "/tmp/external/out.md",
            },
          })
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const prevUrl = process.env.EDUPI_L5_ENGINE_URL;
  const prevAuth = process.env.EDUPI_L5_AUTH_TOKEN;
  const prevDesktopToken = process.env.PI_DESKTOP_API_TOKEN;
  process.env.EDUPI_L5_ENGINE_URL = `http://127.0.0.1:${port}`;
  process.env.EDUPI_L5_AUTH_TOKEN = "wd-tok-0123456789abcdef";
  process.env.PI_DESKTOP_API_TOKEN = "desktop-wave-d-token-0123456789abcdef";
  const authHeaders = { "x-pi-desktop-token": "desktop-wave-d-token-0123456789abcdef" };

  try {
    // 1. Inbox strips directory prefixes on .pptx/.xlsx in external_url mode
    const inboxRes = await GET(makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", { headers: authHeaders }));
    assert.equal(inboxRes.status, 200);
    const inbox = await inboxRes.json();
    assert.equal(inbox.pendingApprovals[0].suspendPayload.readyPackPptxPath, "deck.pptx");
    assert.equal(inbox.pendingApprovals[0].suspendPayload.readyPackXlsxPath, "sheet.xlsx");
    assert.equal(inbox.skillCatalogSummary.builtinCount, 47);

    // 2. Canonical OOXML MIME forced (ignores hostile text/html) + nosniff + attachment filename
    const pptxRes = await GET(
      makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine?artifact=deck.pptx&download=1", { headers: authHeaders })
    );
    assert.equal(pptxRes.status, 200);
    assert.equal(
      pptxRes.headers.get("content-type"),
      "application/vnd.openxmlformats-officedocument.presentationml.presentation"
    );
    assert.equal(pptxRes.headers.get("x-content-type-options"), "nosniff");
    assert.match(pptxRes.headers.get("content-disposition") || "", /deck\.pptx/);

    const xlsxRes = await GET(
      makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine?artifact=sheet.xlsx&download=1", { headers: authHeaders })
    );
    assert.equal(xlsxRes.status, 200);
    assert.equal(
      xlsxRes.headers.get("content-type"),
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );

    // 3. Forged non-ZIP .pptx / .xlsx rejected fail-closed with 502
    const forgedPptx = await GET(
      makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine?artifact=forged.pptx", { headers: authHeaders })
    );
    assert.equal(forgedPptx.status, 502);
    const forgedXlsx = await GET(
      makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine?artifact=forged.xlsx", { headers: authHeaders })
    );
    assert.equal(forgedXlsx.status, 502);

    // 4. Invalid questionBankContext returns 400 (unknown provider or empty topic)
    for (const badCtx of [
      { providers: [{ id: "evil_bank", label: "x", connected: true }] },
      { providers: [], candidateHints: [{ providerId: "jyeoo", topic: "   ", title: "t" }] },
    ]) {
      const r = await POST(
        makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", {
          method: "POST",
          headers: { ...authHeaders, "content-type": "application/json" },
          body: JSON.stringify({ action: "run_cycle", questionBankContext: badCtx }),
        })
      );
      assert.equal(r.status, 400);
    }

    // 5. Valid questionBankContext strips unknown secret keys (accessToken/apiKey) before forwarding to daemon
    const okCyc = await POST(
      makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", {
        method: "POST",
        headers: { ...authHeaders, "content-type": "application/json" },
        body: JSON.stringify({
          action: "run_cycle",
          questionBankContext: {
            providers: [
              { id: "jyeoo", label: "菁优网", connected: true, accessToken: "SECRET_SHOULD_DROP", apiKey: "DROP" },
            ],
            candidateHints: [
              { providerId: "jyeoo", topic: "二次函数", title: "顶点式配方法", difficulty: "中等", secret: "DROP" },
            ],
          },
        }),
      })
    );
    assert.equal(okCyc.status, 200);
    const okCycBody = await okCyc.json();
    assert.equal(okCycBody.suspendPayload.readyPackPptxPath, "out.pptx");
    assert.equal(okCycBody.suspendPayload.readyPackXlsxPath, "out.xlsx");
    const forwarded = received.find((r) => r.url === "/cycle")?.body;
    assert.equal(JSON.stringify(forwarded).includes("SECRET_SHOULD_DROP"), false);
    assert.equal(JSON.stringify(forwarded).includes("DROP"), false);
    assert.equal(forwarded.questionBankContext.providers[0].id, "jyeoo");
    assert.equal(forwarded.questionBankContext.candidateHints[0].topic, "二次函数");
  } finally {
    if (prevUrl === undefined) delete process.env.EDUPI_L5_ENGINE_URL;
    else process.env.EDUPI_L5_ENGINE_URL = prevUrl;
    if (prevAuth === undefined) delete process.env.EDUPI_L5_AUTH_TOKEN;
    else process.env.EDUPI_L5_AUTH_TOKEN = prevAuth;
    if (prevDesktopToken === undefined) delete process.env.PI_DESKTOP_API_TOKEN;
    else process.env.PI_DESKTOP_API_TOKEN = prevDesktopToken;
    await new Promise((resolve) => server.close(resolve));
  }
});

test("Wave E: validates set_autonomy (hard-forbids private auto_task), update_budget, manage_chain, replay_run, manage_skill (sanitizes activeFilePath) & distill_preferences", async () => {
  const received = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const parsed = chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : null;
      received.push({ method: req.method, url: req.url, body: parsed });
      res.writeHead(200, { "content-type": "application/json" });
      if (req.method === "GET" && (req.url || "").startsWith("/inbox")) {
        res.end(
          JSON.stringify({
            ok: true,
            pendingApprovals: [],
            recentCompleted: [
              {
                runId: "r-orig",
                status: "success",
                createdAt: "2026-12-20T00:00:00Z",
                updatedAt: "2026-12-20T00:00:00Z",
                output: { preparedCount: 1, external_send: false, fact_write: false },
              },
            ],
            recentTraces: [],
            learnedPreferences: {
              maxParentOutlineBullets: null,
              suppressExamSuggestionsFridayAfternoon: false,
              dismissedCategories: [],
              recentFeedbackNotes: [],
            },
            autonomyPolicies: [
              { category: "weekly_class_brief", tier: "auto_task_low_risk", autoTaskAllowed: true, note: "", updatedAt: null },
              { category: "parent_dm_reply", tier: "prepare_draft", autoTaskAllowed: false, note: "", updatedAt: null },
            ],
            skillProposals: [
              {
                proposalId: "sp-1",
                teacherId: "t1",
                slug: "teacher-weekly-1234abcd",
                title: "周报偏好",
                category: "weekly_class_brief",
                description: "d",
                skillMarkdown: "---\nname: x\n---",
                evidenceSummary: "e",
                sourceMemoryIds: [1],
                sourceKind: "feedback_cluster",
                status: "approved",
                activeFilePath: "/Users/secret/state/crystallized-skills/teacher-weekly-1234abcd/SKILL.md",
                piiCheckPassed: true,
                createdAt: "2026-12-05T00:00:00Z",
                updatedAt: "2026-12-05T00:00:00Z",
              },
            ],
            external_send: false,
            fact_write: false,
          })
        );
        return;
      }
      if (req.url === "/replay") {
        res.end(
          JSON.stringify({
            ok: true,
            status: "suspended",
            replayedFromRunId: parsed.sourceRunId,
            suspendPayload: {
              readyPackDocxPath: "/secret/abs/rep.docx",
              readyPackPptxPath: "/secret/abs/rep.pptx",
              readyPackXlsxPath: "/secret/abs/rep.xlsx",
              readyPackMarkdownPath: "/secret/abs/rep.md",
            },
          })
        );
        return;
      }
      if (req.url === "/skills") {
        res.end(
          JSON.stringify({
            ok: true,
            proposal: {
              proposalId: "sp-1",
              slug: "teacher-weekly-1234abcd",
              status: "approved",
              activeFilePath: "/Users/secret/host/path/SKILL.md",
            },
            proposals: [],
          })
        );
        return;
      }
      res.end(JSON.stringify({ ok: true, echo: parsed }));
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const prevUrl = process.env.EDUPI_L5_ENGINE_URL;
  const prevAuth = process.env.EDUPI_L5_AUTH_TOKEN;
  const prevDesktopToken = process.env.PI_DESKTOP_API_TOKEN;
  process.env.EDUPI_L5_ENGINE_URL = `http://127.0.0.1:${port}`;
  process.env.EDUPI_L5_AUTH_TOKEN = "we-tok-0123456789abcdef";
  process.env.PI_DESKTOP_API_TOKEN = "desktop-wave-e-token-0123456789abcdef";
  const authHeaders = {
    "x-pi-desktop-token": "desktop-wave-e-token-0123456789abcdef",
    "content-type": "application/json",
  };
  const postJson = (body) =>
    POST(
      makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify(body),
      })
    );

  try {
    const inboxRes = await GET(
      makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", {
        headers: { "x-pi-desktop-token": authHeaders["x-pi-desktop-token"] },
      })
    );
    assert.equal(inboxRes.status, 200);
    const inbox = await inboxRes.json();
    assert.equal(inbox.skillProposals[0].activeFilePath, "teacher-weekly-1234abcd/SKILL.md");

    const beforeCalls = received.length;
    for (const cat of ["parent_dm_reply", "parent_meeting_pack", "admin_followup_table"]) {
      const r = await postJson({ action: "set_autonomy", category: cat, tier: "auto_task_low_risk" });
      assert.equal(r.status, 400, `${cat} must be rejected at Desktop boundary`);
    }
    assert.equal(received.length, beforeCalls, "forbidden auto_task must NOT reach daemon");

    const okAuto = await postJson({
      action: "set_autonomy",
      category: "weekly_class_brief",
      tier: "auto_task_low_risk",
    });
    assert.equal(okAuto.status, 200);
    assert.equal(received.at(-1).url, "/autonomy");

    assert.equal((await postJson({ action: "update_budget" })).status, 400);
    assert.equal((await postJson({ action: "update_budget", dailyTokenCap: 500 })).status, 400);
    assert.equal(
      (await postJson({ action: "update_budget", dailyTokenCap: 50000, monthlyTokenCap: 10000 })).status,
      400
    );
    assert.equal(
      (await postJson({ action: "update_budget", dailyTokenCap: 10000, monthlyTokenCap: 100000 })).status,
      200
    );

    assert.equal(
      (await postJson({ action: "manage_chain", operation: "skip_stage", chainId: "ch-1" })).status,
      400
    );
    assert.equal(
      (await postJson({ action: "manage_chain", operation: "suppress_chain", chainId: "ch-1" })).status,
      200
    );

    const repRes = await postJson({ action: "replay_run", sourceRunId: "r-orig" });
    assert.equal(repRes.status, 200);
    const repBody = await repRes.json();
    assert.equal(repBody.suspendPayload.readyPackDocxPath, "rep.docx");
    assert.equal(repBody.suspendPayload.readyPackPptxPath, "rep.pptx");
    assert.equal(repBody.suspendPayload.readyPackXlsxPath, "rep.xlsx");
    assert.equal(repBody.suspendPayload.readyPackMarkdownPath, "rep.md");

    assert.equal(
      (await postJson({ action: "manage_skill", operation: "propose", category: 123 })).status,
      400
    );
    assert.equal((await postJson({ action: "manage_skill", operation: "approve" })).status, 400);
    const skRes = await postJson({ action: "manage_skill", operation: "approve", proposalId: "sp-1" });
    assert.equal(skRes.status, 200);
    assert.equal((await skRes.json()).proposal.activeFilePath, "teacher-weekly-1234abcd/SKILL.md");

    assert.equal((await postJson({ action: "distill_preferences", cues: [] })).status, 400);
    assert.equal(
      (await postJson({ action: "distill_preferences", cues: ["有效偏好"], category: 42 })).status,
      400
    );
    assert.equal(
      (await postJson({ action: "distill_preferences", cues: ["周报开头先表扬全班进步"] })).status,
      200
    );
  } finally {
    if (prevUrl === undefined) delete process.env.EDUPI_L5_ENGINE_URL;
    else process.env.EDUPI_L5_ENGINE_URL = prevUrl;
    if (prevAuth === undefined) delete process.env.EDUPI_L5_AUTH_TOKEN;
    else process.env.EDUPI_L5_AUTH_TOKEN = prevAuth;
    if (prevDesktopToken === undefined) delete process.env.PI_DESKTOP_API_TOKEN;
    else process.env.PI_DESKTOP_API_TOKEN = prevDesktopToken;
    await new Promise((resolve) => server.close(resolve));
  }
});

test("Phase 12: forwards scoped /inbox query, permanentMute on dismiss only, className/subject/requestId, reset_stage, and workspaceAttentionBudget", async () => {
  const received = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const bodyText = Buffer.concat(chunks).toString("utf8");
      const parsed = bodyText ? JSON.parse(bodyText) : null;
      received.push({ method: req.method, url: req.url, body: parsed });
      res.writeHead(200, { "content-type": "application/json" });
      if (req.url && req.url.startsWith("/inbox")) {
        res.end(
          JSON.stringify({
            ok: true,
            mode: "deterministic_local",
            pendingApprovals: [
              {
                runId: "p12-run-1",
                status: "suspended",
                createdAt: "2026-12-20T01:00:00Z",
                updatedAt: "2026-12-20T01:00:00Z",
                suspendPayload: {
                  preparedCount: 1,
                  interceptedCount: 2,
                  primaryCategory: "exam_prep_review",
                  readySummary: ["已备好八年级1班物理考前复习单"],
                  urgentReminders: [
                    {
                      id: "ur-1",
                      kind: "safety_alert",
                      title: "实验安全检查提醒",
                      detail: "实验课前核对器材清单",
                      dueDate: "2026-12-21",
                    },
                  ],
                  candidateReasons: [
                    {
                      id: "cr-1",
                      sourceId: "cal-1",
                      category: "exam_prep_review",
                      title: "物理月考复习",
                      dueDate: "2026-12-22",
                      whyNow: "距物理月考仅剩 2 天",
                      evidence: ["电路错题率偏高"],
                      urgency: 0.9,
                      confidence: 0.85,
                    },
                  ],
                  interceptedSummary: [
                    { id: "ic-1", title: "闲聊消息", reason: "无明确教学动作" },
                  ],
                  deferredOverflow: [
                    {
                      id: "df-1",
                      taskKey: "tk-weekly",
                      category: "weekly_class_brief",
                      title: "班级周报",
                      dueDate: "2026-12-25",
                    },
                  ],
                  external_send: false,
                  fact_write: false,
                },
              },
            ],
            recentCompleted: [],
            learnedPreferences: {
              maxParentOutlineBullets: 3,
              suppressExamSuggestionsFridayAfternoon: false,
              dismissedCategories: [],
              recentFeedbackNotes: [],
            },
            styleMemories: [
              {
                id: 11,
                teacherId: "teacher-lin",
                scope: "exam_prep_review",
                polarity: "prefer",
                summary: "物理例题先讲受力分析",
                sourceFeedback: "物理例题先讲受力分析",
                decision: "modify",
                hitCount: 2,
                className: "八年级1班",
                subject: "物理",
                createdAt: "2026-12-20T00:00:00Z",
                updatedAt: "2026-12-20T00:00:00Z",
              },
            ],
            inboxScope: { className: "八年级1班", subject: "物理", includeAllScopes: false },
            workspaceAttentionBudget: {
              maxSurfaceNowPerDay: 6,
              usedLast24h: 2,
              remainingLast24h: 4,
              inQuietHours: false,
            },
            predictionCalibration: {
              totalPredictions: 10,
              settledCount: 8,
              meanAbsError: 0.14,
              hitRatePct: 87.5,
              byCategory: [
                { category: "exam_prep_review", settledCount: 5, meanAbsError: 0.12, hitRatePct: 90 },
              ],
            },
            recentTraces: [],
            external_send: false,
            fact_write: false,
          })
        );
        return;
      }
      res.end(JSON.stringify({ ok: true, status: "success", echo: parsed }));
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const prevUrl = process.env.EDUPI_L5_ENGINE_URL;
  const prevAuth = process.env.EDUPI_L5_AUTH_TOKEN;
  const prevDesktopToken = process.env.PI_DESKTOP_API_TOKEN;
  process.env.EDUPI_L5_ENGINE_URL = `http://127.0.0.1:${port}`;
  process.env.EDUPI_L5_AUTH_TOKEN = "p12-tok-0123456789abcdef";
  process.env.PI_DESKTOP_API_TOKEN = "desktop-p12-token-0123456789abcdef";
  const authHeaders = {
    "x-pi-desktop-token": "desktop-p12-token-0123456789abcdef",
    "content-type": "application/json",
  };
  const postJson = (body) =>
    POST(
      makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify(body),
      })
    );

  try {
    // 1. Scoped GET /inbox
    const scopedGet = await GET(
      makeRequest(
        `http://127.0.0.1:30141/api/edupi/l5-engine?className=${encodeURIComponent("八年级1班")}&subject=${encodeURIComponent("物理")}`,
        { headers: { "x-pi-desktop-token": authHeaders["x-pi-desktop-token"] } }
      )
    );
    assert.equal(scopedGet.status, 200);
    const inbox = await scopedGet.json();
    assert.equal(
      received[0].url,
      `/inbox?className=${encodeURIComponent("八年级1班")}&subject=${encodeURIComponent("物理")}`
    );
    assert.equal(inbox.workspaceAttentionBudget.remainingLast24h, 4);
    assert.equal(inbox.inboxScope.className, "八年级1班");
    assert.equal(inbox.pendingApprovals[0].suspendPayload.urgentReminders[0].kind, "safety_alert");
    assert.equal(inbox.pendingApprovals[0].suspendPayload.deferredOverflow[0].taskKey, "tk-weekly");
    assert.equal(inbox.styleMemories[0].subject, "物理");

    // 2. permanentMute validation & dismiss-only forwarding
    assert.equal(
      (await postJson({ action: "approve", runId: "p12-run-1", decision: "dismiss", permanentMute: "yes" })).status,
      400
    );
    const approveWithMute = await postJson({
      action: "approve",
      runId: "p12-run-1",
      decision: "approve",
      permanentMute: true,
    });
    assert.equal(approveWithMute.status, 200);
    assert.equal(received.at(-1).body.permanentMute, undefined, "permanentMute must NOT forward on approve");

    const dismissWithMute = await postJson({
      action: "approve",
      runId: "p12-run-1",
      decision: "dismiss",
      dismissedCategory: "exam_prep_review",
      permanentMute: true,
    });
    assert.equal(dismissWithMute.status, 200);
    assert.equal(received.at(-1).body.permanentMute, true);

    // 3. manage_preference className & subject validation + forwarding
    assert.equal(
      (await postJson({ action: "manage_preference", operation: "upsert", kind: "feedback_note", note: "测试", className: 123 })).status,
      400
    );
    const prefUpsert = await postJson({
      action: "manage_preference",
      operation: "upsert",
      kind: "feedback_note",
      note: "物理例题先画受力图",
      className: "八年级1班",
      subject: "物理",
    });
    assert.equal(prefUpsert.status, 200);
    assert.equal(received.at(-1).body.className, "八年级1班");
    assert.equal(received.at(-1).body.subject, "物理");

    // 4. record_implicit_feedback className, subject & requestId validation + forwarding
    assert.equal(
      (await postJson({ action: "record_implicit_feedback", source: "inline_edit", requestId: "x".repeat(513) })).status,
      400
    );
    const fbOk = await postJson({
      action: "record_implicit_feedback",
      source: "inline_edit",
      category: "exam_prep_review",
      className: "八年级1班",
      subject: "物理",
      requestId: "req-idem-001",
      runId: "p12-run-1",
      originalText: "原稿",
      editedText: "改稿",
      decision: "modify",
    });
    assert.equal(fbOk.status, 200);
    assert.equal(received.at(-1).body.className, "八年级1班");
    assert.equal(received.at(-1).body.subject, "物理");
    assert.equal(received.at(-1).body.requestId, "req-idem-001");

    // 5. manage_chain reset_stage requires stageKey and forwards cleanly
    assert.equal(
      (await postJson({ action: "manage_chain", operation: "reset_stage", chainId: "ch-1" })).status,
      400
    );
    const resetOk = await postJson({
      action: "manage_chain",
      operation: "reset_stage",
      chainId: "ch-1",
      stageKey: "exam_t3_review",
    });
    assert.equal(resetOk.status, 200);
    assert.equal(received.at(-1).url, "/chains");
    assert.equal(received.at(-1).body.action, "reset_stage");
    assert.equal(received.at(-1).body.stageKey, "exam_t3_review");
  } finally {
    if (prevUrl === undefined) delete process.env.EDUPI_L5_ENGINE_URL;
    else process.env.EDUPI_L5_ENGINE_URL = prevUrl;
    if (prevAuth === undefined) delete process.env.EDUPI_L5_AUTH_TOKEN;
    else process.env.EDUPI_L5_AUTH_TOKEN = prevAuth;
    if (prevDesktopToken === undefined) delete process.env.PI_DESKTOP_API_TOKEN;
    else process.env.PI_DESKTOP_API_TOKEN = prevDesktopToken;
    await new Promise((resolve) => server.close(resolve));
  }
});

test("PR #646 Codex P1 regression: GET /api/edupi/l5-engine strips explainability, urgentReminders, drafts & summary on redactedDeletedStudent payloads", async () => {
  const server = http.createServer((req, res) => {
    if (req.method === "GET" && (req.url || "").startsWith("/inbox")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          connected: true,
          pendingApprovals: [
            {
              runId: "r-redacted-1",
              status: "suspended",
              createdAt: "2026-12-20T00:00:00Z",
              updatedAt: "2026-12-20T00:00:00Z",
              suspendPayload: {
                redactedDeletedStudent: true,
                readySummary: ["已删学生赵转出旧草稿"],
                urgentReminders: [{ id: "u1", kind: "safety_alert", title: "赵转出", detail: "详情" }],
                candidateReasons: [{ id: "c1", sourceId: "s", category: "parent_dm_reply", title: "赵转出", dueDate: "2026-12-21", whyNow: "赵转出退步", evidence: ["赵转出"], urgency: 0.9, confidence: 0.9 }],
                interceptedSummary: [{ id: "i1", title: "赵转出", reason: "噪音" }],
                deferredOverflow: [{ id: "d1", taskKey: "t", category: "lesson_prep", title: "赵转出", dueDate: "2026-12-22" }],
                copyableDrafts: [{ id: "dr1", category: "parent_dm_reply", label: "赵转出", text: "赵转出家长您好", external_send: false }],
                readyPackDocxPath: "/tmp/ready-packs/leak.docx",
                external_send: false,
                fact_write: false,
              },
            },
          ],
          recentCompleted: [
            {
              runId: "r-redacted-2",
              status: "success",
              createdAt: "2026-12-19T00:00:00Z",
              updatedAt: "2026-12-19T00:00:00Z",
              output: {
                redactedDeletedStudent: true,
                urgentReminders: [{ id: "u2", kind: "safety_alert", title: "赵转出历史", detail: "详情" }],
                readyPackDocxPath: "/tmp/ready-packs/leak2.docx",
                external_send: false,
                fact_write: false,
              },
            },
          ],
          learnedPreferences: {
            maxParentOutlineBullets: null,
            suppressExamSuggestionsFridayAfternoon: false,
            dismissedCategories: [],
            recentFeedbackNotes: [],
          },
          recentTraces: [],
          external_send: false,
          fact_write: false,
        })
      );
      return;
    }
    if (req.method === "POST" && req.url === "/approve") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, status: "dismissed", external_send: false, fact_write: false }));
      return;
    }
    if (req.method === "POST" && req.url === "/replay") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, replayed: true, external_send: false, fact_write: false }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const prevUrl = process.env.EDUPI_L5_ENGINE_URL;
  const prevAuth = process.env.EDUPI_L5_AUTH_TOKEN;
  const prevDesktopToken = process.env.PI_DESKTOP_API_TOKEN;
  process.env.EDUPI_L5_ENGINE_URL = `http://127.0.0.1:${port}`;
  process.env.EDUPI_L5_AUTH_TOKEN = "p1-red-tok-0123456789abcdef";
  process.env.PI_DESKTOP_API_TOKEN = "desktop-p1-red-token-0123456789abcdef";

  try {
    const authHdrs = {
      "x-pi-desktop-token": "desktop-p1-red-token-0123456789abcdef",
      "content-type": "application/json",
    };
    const res = await GET(
      makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", {
        headers: { "x-pi-desktop-token": "desktop-p1-red-token-0123456789abcdef" },
      })
    );
    assert.equal(res.status, 200);
    const json = await res.json();
    const serialized = JSON.stringify(json);
    assert.equal(serialized.includes("赵转出"), false, "route must strip all leaked deleted-student fields");
    assert.equal(json.pendingApprovals[0].suspendPayload.redactedDeletedStudent, true);
    assert.equal(json.pendingApprovals[0].suspendPayload.candidateReasons, undefined);
    assert.equal(json.pendingApprovals[0].suspendPayload.urgentReminders, undefined);
    assert.equal(json.pendingApprovals[0].suspendPayload.copyableDrafts, undefined);
    assert.equal(json.pendingApprovals[0].suspendPayload.readyPackDocxPath, null);
    assert.equal(json.recentCompleted[0].output.urgentReminders, undefined);
    assert.equal(json.recentCompleted[0].output.readyPackDocxPath, null);

    // Server-side fail-closed guard: replay_run & approve/modify/permanentMute on redacted runs return 403; plain dismiss succeeds
    const postReq = (body) =>
      POST(
        makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", {
          method: "POST",
          headers: authHdrs,
          body: JSON.stringify(body),
        })
      );
    assert.equal((await postReq({ action: "replay_run", sourceRunId: "r-redacted-1" })).status, 403);
    assert.equal((await postReq({ action: "replay_run", sourceRunId: "r-redacted-2" })).status, 403);
    assert.equal((await postReq({ action: "approve", runId: "r-redacted-1", decision: "approve" })).status, 403);
    assert.equal((await postReq({ action: "approve", runId: "r-redacted-1", decision: "modify", feedback: "改" })).status, 403);
    assert.equal(
      (await postReq({ action: "approve", runId: "r-redacted-1", decision: "dismiss", permanentMute: true })).status,
      403
    );
    assert.equal((await postReq({ action: "approve", runId: "r-redacted-1", decision: "dismiss" })).status, 200);
    // Unlisted run outside visible inbox window must also fail closed (503) for replay/mutating approvals
    assert.equal((await postReq({ action: "replay_run", sourceRunId: "r-unlisted-old-999" })).status, 503);
    assert.equal((await postReq({ action: "approve", runId: "r-unlisted-old-999", decision: "approve" })).status, 503);
    assert.equal(
      (await postReq({ action: "approve", runId: "r-unlisted-old-999", decision: "dismiss", permanentMute: true })).status,
      503
    );
  } finally {
    if (prevUrl === undefined) delete process.env.EDUPI_L5_ENGINE_URL;
    else process.env.EDUPI_L5_ENGINE_URL = prevUrl;
    if (prevAuth === undefined) delete process.env.EDUPI_L5_AUTH_TOKEN;
    else process.env.EDUPI_L5_AUTH_TOKEN = prevAuth;
    if (prevDesktopToken === undefined) delete process.env.PI_DESKTOP_API_TOKEN;
    else process.env.PI_DESKTOP_API_TOKEN = prevDesktopToken;
    await new Promise((resolve) => server.close(resolve));
  }
});

test("PR #646 Codex P1 regression: approve/modify/permanentMute/replay fail closed with 503 when /inbox lookup is unavailable", async () => {
  let forwardedMutations = 0;
  const server = http.createServer((req, res) => {
    if (req.method === "GET" && (req.url || "").startsWith("/inbox")) {
      res.writeHead(503, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "inbox_unavailable" }));
      return;
    }
    if (req.method === "POST" && (req.url === "/approve" || req.url === "/replay")) {
      forwardedMutations += 1;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, external_send: false, fact_write: false }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const prevUrl = process.env.EDUPI_L5_ENGINE_URL;
  const prevAuth = process.env.EDUPI_L5_AUTH_TOKEN;
  const prevDesktopToken = process.env.PI_DESKTOP_API_TOKEN;
  process.env.EDUPI_L5_ENGINE_URL = `http://127.0.0.1:${port}`;
  process.env.EDUPI_L5_AUTH_TOKEN = "p1-fc-tok-0123456789abcdef";
  process.env.PI_DESKTOP_API_TOKEN = "desktop-p1-fc-token-0123456789abcdef";

  try {
    const authHdrs = {
      "x-pi-desktop-token": "desktop-p1-fc-token-0123456789abcdef",
      "content-type": "application/json",
    };
    const postReq = (body) =>
      POST(
        makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", {
          method: "POST",
          headers: authHdrs,
          body: JSON.stringify(body),
        })
      );
    assert.equal((await postReq({ action: "replay_run", sourceRunId: "r-any" })).status, 503);
    assert.equal((await postReq({ action: "approve", runId: "r-any", decision: "approve" })).status, 503);
    assert.equal((await postReq({ action: "approve", runId: "r-any", decision: "modify", feedback: "改" })).status, 503);
    assert.equal(
      (await postReq({ action: "approve", runId: "r-any", decision: "dismiss", permanentMute: true })).status,
      503
    );
    assert.equal(forwardedMutations, 0, "fail-closed 503 must never forward mutations to daemon");
    // Plain non-mutating dismiss remains permitted even if /inbox is busy
    assert.equal((await postReq({ action: "approve", runId: "r-any", decision: "dismiss" })).status, 200);
    assert.equal(forwardedMutations, 1);
  } finally {
    if (prevUrl === undefined) delete process.env.EDUPI_L5_ENGINE_URL;
    else process.env.EDUPI_L5_ENGINE_URL = prevUrl;
    if (prevAuth === undefined) delete process.env.EDUPI_L5_AUTH_TOKEN;
    else process.env.EDUPI_L5_AUTH_TOKEN = prevAuth;
    if (prevDesktopToken === undefined) delete process.env.PI_DESKTOP_API_TOKEN;
    else process.env.PI_DESKTOP_API_TOKEN = prevDesktopToken;
    await new Promise((resolve) => server.close(resolve));
  }
});

test("Phase 16: l5-engine route wires Feishu read-only status, manual sync, toggle, wake catchup, and auth-expiry reporting", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "edupi-p16-route-"));
  const cfgPath = path.join(root, "l5-bridge.json");
  const watchedDir = path.join(root, "watched");
  fs.mkdirSync(watchedDir, { recursive: true });
  fs.writeFileSync(
    cfgPath,
    JSON.stringify({
      watchedFolders: [watchedDir],
      outputFolder: path.join(root, "out"),
      dingtalkEnabled: false,
      feishuEnabled: true,
      lookbackHours: 72,
      lastSyncedAt: "2026-12-20T01:00:00.000Z",
      feishuLastSyncedAt: null,
    })
  );

  const okBin = path.join(root, "mock-lark-ok.mjs");
  fs.writeFileSync(
    okBin,
    `#!/usr/bin/env node
const joined = process.argv.slice(2).join(" ");
if (joined.startsWith("auth status")) {
  console.log(JSON.stringify({ identities: { bot: { available: true }, user: { available: true } } }));
} else if (joined.startsWith("im +chat-list")) {
  console.log(JSON.stringify({ ok: true, data: { items: [{ chat_id: "oc_p16", name: "八年级数学教研群" }] } }));
} else if (joined.startsWith("im +chat-messages-list")) {
  console.log(JSON.stringify({
    ok: true,
    data: {
      items: [{
        message_id: "m-p16-1",
        sender: { sender_type: "user" },
        create_time: "1796544000000",
        body: { content: JSON.stringify({ text: "请于 2026-12-27 前上交八年级数学期末复习计划（联系 13800138000）" }) }
      }]
    }
  }));
} else if (joined.startsWith("task +get-my-tasks")) {
  console.log(JSON.stringify({
    ok: true,
    data: { items: [{ guid: "t-p16-1", summary: "核对八年级数学月考成绩汇总表", due: { timestamp: "1796630400" } }] }
  }));
} else if (joined.startsWith("calendar +agenda")) {
  console.log(JSON.stringify({
    ok: true,
    data: { items: [{ event_id: "e-p16-1", summary: "初二数学集体备课会", start_time: { timestamp: "1796630400" } }] }
  }));
}
`,
    { mode: 0o755 }
  );

  const expiredBin = path.join(root, "mock-lark-expired.sh");
  fs.writeFileSync(
    expiredBin,
    '#!/bin/sh\necho \'{"identities":{"bot":{"available":false,"expired":true,"error":"99991663 tenant_access_token expired"},"user":{"available":false}}}\'\nexit 1\n',
    { mode: 0o755 }
  );

  const ingestedBatches = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const bodyText = Buffer.concat(chunks).toString("utf8");
    if (req.method === "GET" && (req.url || "").startsWith("/health")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.method === "GET" && (req.url || "").startsWith("/inbox")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          connected: true,
          pendingApprovals: [],
          recentCompleted: [],
          learnedPreferences: {
            maxParentOutlineBullets: null,
            suppressExamSuggestionsFridayAfternoon: false,
            dismissedCategories: [],
            recentFeedbackNotes: [],
          },
          recentTraces: [],
          external_send: false,
          fact_write: false,
        })
      );
      return;
    }
    if (req.method === "POST" && req.url === "/perception/ingest") {
      const parsed = bodyText ? JSON.parse(bodyText) : {};
      const batch = Array.isArray(parsed.events) ? parsed.events : parsed.event ? [parsed.event] : [];
      ingestedBatches.push(batch);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, accepted: batch.length, deduplicated: 0, external_send: false, fact_write: false }));
      return;
    }
    res.writeHead(404);
    res.end("{}");
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const prevUrl = process.env.EDUPI_L5_ENGINE_URL;
  const prevAuth = process.env.EDUPI_L5_AUTH_TOKEN;
  const prevDesktopToken = process.env.PI_DESKTOP_API_TOKEN;
  const prevLarkBin = process.env.EDUPI_LARK_BIN;
  const prevCfgPath = process.env.EDUPI_L5_BRIDGE_CONFIG_PATH;
  const prevAllowAuto = process.env.EDUPI_L5_ALLOW_TEST_AUTO_PERCEPTION;

  const desktopToken = "desktop-p16-token-0123456789abcdef";
  process.env.EDUPI_L5_ENGINE_URL = `http://127.0.0.1:${port}`;
  process.env.EDUPI_L5_AUTH_TOKEN = "p16-daemon-tok-0123456789abcdef";
  process.env.PI_DESKTOP_API_TOKEN = desktopToken;
  process.env.EDUPI_LARK_BIN = okBin;
  process.env.EDUPI_L5_BRIDGE_CONFIG_PATH = cfgPath;
  process.env.EDUPI_L5_ALLOW_TEST_AUTO_PERCEPTION = "1";

  const authHdrs = {
    "x-pi-desktop-token": desktopToken,
    "content-type": "application/json",
  };

  try {
    // 1. GET returns read-only feishuPerception status
    const getRes = await GET(makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", { headers: { "x-pi-desktop-token": desktopToken } }));
    assert.equal(getRes.status, 200);
    const getJson = await getRes.json();
    assert.equal(getJson.feishuPerception?.enabled, true);
    assert.equal(getJson.feishuPerception?.available, true);
    assert.equal(getJson.feishuPerception?.authenticated, true);
    assert.equal(getJson.feishuPerception?.authExpired, false);
    assert.equal(getJson.feishuPerception?.readOnly, true);
    assert.equal(
      getJson.feishuPerception?.lastSyncedAt,
      null,
      "bridge-wide lastSyncedAt from DingTalk/folder sync must not masquerade as Feishu lastSyncedAt"
    );

    // 2. POST sync_feishu_perception collects tasks/cal/IM, redacts phone, emits to /perception/ingest
    const syncRes = await POST(
      makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", {
        method: "POST",
        headers: authHdrs,
        body: JSON.stringify({ action: "sync_feishu_perception" }),
      })
    );
    assert.equal(syncRes.status, 200);
    const syncJson = await syncRes.json();
    assert.equal(syncJson.ok, true);
    assert.equal(typeof syncJson.feishuPerception?.lastSyncedAt, "string", "authenticated Feishu sync must populate feishuLastSyncedAt");
    assert.equal(syncJson.external_send, false);
    assert.equal(syncJson.fact_write, false);
    assert.equal(syncJson.collected, 3);
    assert.equal(syncJson.emitted, 3);
    assert.equal(syncJson.scanned.tasks, 1);
    assert.equal(syncJson.scanned.events, 1);
    assert.equal(syncJson.scanned.messages, 1);
    const syncedEvents = ingestedBatches.flat();
    assert.equal(syncedEvents.length, 3);
    assert.ok(syncedEvents.every((ev) => ev.sender === "desktop:l5-desk:feishu"));
    assert.equal(JSON.stringify(syncedEvents).includes("13800138000"), false, "phone PII must be redacted before ingest");

    // 3. GET ?wake=1 automatically triggers Feishu read-only perception catchup
    const prevBatchCount = ingestedBatches.length;
    const wakeRes = await GET(
      makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine?wake=1", {
        headers: { "x-pi-desktop-token": desktopToken },
      })
    );
    assert.equal(wakeRes.status, 200);
    const wakeJson = await wakeRes.json();
    assert.equal(wakeJson.catchupTriggered, true);
    const deadline = Date.now() + 3_000;
    while (ingestedBatches.length <= prevBatchCount && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 40));
    }
    assert.ok(ingestedBatches.length > prevBatchCount, "wake=1 catchup must automatically collect & emit Feishu signals");

    // 4. POST set_feishu_perception(false) disables immediately and skips sync
    const offRes = await POST(
      makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", {
        method: "POST",
        headers: authHdrs,
        body: JSON.stringify({ action: "set_feishu_perception", enabled: false }),
      })
    );
    assert.equal(offRes.status, 200);
    const offJson = await offRes.json();
    assert.equal(offJson.feishuPerception?.enabled, false);
    const skipSyncRes = await POST(
      makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", {
        method: "POST",
        headers: authHdrs,
        body: JSON.stringify({ action: "sync_feishu_perception" }),
      })
    );
    const skipSyncJson = await skipSyncRes.json();
    assert.equal(skipSyncJson.skipped, true);
    assert.equal(skipSyncJson.reason, "disabled");

    // 5. Re-enable with expired lark-cli -> GET surfaces authExpired: true & sync emits desktop:feishu-auth alert
    process.env.EDUPI_LARK_BIN = expiredBin;
    await POST(
      makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", {
        method: "POST",
        headers: authHdrs,
        body: JSON.stringify({ action: "set_feishu_perception", enabled: true }),
      })
    );
    const expGetJson = await (
      await GET(makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", { headers: { "x-pi-desktop-token": desktopToken } }))
    ).json();
    assert.equal(expGetJson.feishuPerception?.authExpired, true);
    assert.equal(expGetJson.feishuPerception?.authenticated, false);
    const expSyncJson = await (
      await POST(
        makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", {
          method: "POST",
          headers: authHdrs,
          body: JSON.stringify({ action: "sync_feishu_perception" }),
        })
      )
    ).json();
    assert.equal(expSyncJson.collected, 1);
    assert.equal(expSyncJson.emitted, 1);
    assert.ok(ingestedBatches.at(-1)?.some((ev) => ev.sender === "desktop:feishu-auth"));
  } finally {
    if (prevUrl === undefined) delete process.env.EDUPI_L5_ENGINE_URL;
    else process.env.EDUPI_L5_ENGINE_URL = prevUrl;
    if (prevAuth === undefined) delete process.env.EDUPI_L5_AUTH_TOKEN;
    else process.env.EDUPI_L5_AUTH_TOKEN = prevAuth;
    if (prevDesktopToken === undefined) delete process.env.PI_DESKTOP_API_TOKEN;
    else process.env.PI_DESKTOP_API_TOKEN = prevDesktopToken;
    if (prevLarkBin === undefined) delete process.env.EDUPI_LARK_BIN;
    else process.env.EDUPI_LARK_BIN = prevLarkBin;
    if (prevCfgPath === undefined) delete process.env.EDUPI_L5_BRIDGE_CONFIG_PATH;
    else process.env.EDUPI_L5_BRIDGE_CONFIG_PATH = prevCfgPath;
    if (prevAllowAuto === undefined) delete process.env.EDUPI_L5_ALLOW_TEST_AUTO_PERCEPTION;
    else process.env.EDUPI_L5_ALLOW_TEST_AUTO_PERCEPTION = prevAllowAuto;
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
});
