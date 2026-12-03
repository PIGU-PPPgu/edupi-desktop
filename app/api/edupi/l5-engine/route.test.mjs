import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const { GET, POST } = await jiti.import("./route.ts");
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
  assert.throws(
    () => resolveL5EngineBaseUrl({ EDUPI_L5_ENGINE_URL: "https://evil.example.com" }),
    /loopback_only/
  );
  assert.throws(
    () => resolveL5EngineBaseUrl({ EDUPI_L5_ENGINE_URL: "http://user:pass@127.0.0.1:30361" }),
    /credentials_forbidden/
  );
});

test("GET gracefully returns offline snapshot when L5 daemon is unreachable", async () => {
  const prev = process.env.EDUPI_L5_ENGINE_URL;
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
    if (prev === undefined) delete process.env.EDUPI_L5_ENGINE_URL;
    else process.env.EDUPI_L5_ENGINE_URL = prev;
  }
});

test("GET and POST proxy cleanly to loopback L5 daemon and enforce input validation", async () => {
  const received = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const bodyText = Buffer.concat(chunks).toString("utf8");
    received.push({ method: req.method, url: req.url, body: bodyText ? JSON.parse(bodyText) : null });

    if (req.url === "/inbox") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          mode: "deterministic_local",
          pendingApprovals: [{ runId: "run-1", status: "suspended", createdAt: "2026-12-03T01:00:00Z", updatedAt: "2026-12-03T01:00:00Z", suspendPayload: { preparedCount: 2, interceptedCount: 3, readySummary: ["已备好家长会材料"], external_send: false, fact_write: false } }],
          recentCompleted: [],
          learnedPreferences: { maxParentOutlineBullets: 3, suppressExamSuggestionsFridayAfternoon: true, dismissedCategories: [], recentFeedbackNotes: [] },
          recentTraces: [{ traceId: "tr-1", spanId: "sp-1", name: "workflow run", spanType: "workflow_run", status: "success", startedAt: "2026-12-03T01:00:00Z", endedAt: "2026-12-03T01:00:01Z" }],
          external_send: false,
          fact_write: false,
        })
      );
      return;
    }
    if (req.url === "/traces/tr-1") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, trace: { traceId: "tr-1", spans: [{ traceId: "tr-1", spanId: "sp-1", name: "workflow run", spanType: "workflow_run", startedAt: "2026-12-03T01:00:00Z" }] } }));
      return;
    }
    if (req.url === "/approve") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, runId: "run-1", status: "success", learnedPreferences: { maxParentOutlineBullets: 3, suppressExamSuggestionsFridayAfternoon: true, dismissedCategories: [], recentFeedbackNotes: ["精简3条要点"] } }));
      return;
    }
    res.writeHead(404);
    res.end("{}");
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const prev = process.env.EDUPI_L5_ENGINE_URL;
  process.env.EDUPI_L5_ENGINE_URL = `http://127.0.0.1:${port}`;

  try {
    const inboxRes = await GET(makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine"));
    const inbox = await inboxRes.json();
    assert.equal(inboxRes.status, 200);
    assert.equal(inbox.connected, true);
    assert.equal(inbox.pendingApprovals.length, 1);
    assert.equal(inbox.external_send, false);

    const traceRes = await GET(makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine?traceId=tr-1"));
    const traceBody = await traceRes.json();
    assert.equal(traceRes.status, 200);
    assert.equal(traceBody.trace.spans.length, 1);

    // Reject invalid decision
    const badRes = await POST(
      makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "approve", runId: "run-1", decision: "send_now" }),
      })
    );
    assert.equal(badRes.status, 400);

    // Valid modify decision
    const okRes = await POST(
      makeRequest("http://127.0.0.1:30141/api/edupi/l5-engine", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "approve", runId: "run-1", decision: "modify", feedback: "精简3条要点" }),
      })
    );
    const okBody = await okRes.json();
    assert.equal(okRes.status, 200);
    assert.equal(okBody.ok, true);
    assert.equal(okBody.external_send, false);
    assert.equal(received.at(-1).url, "/approve");
    assert.equal(received.at(-1).body.feedback, "精简3条要点");
  } finally {
    if (prev === undefined) delete process.env.EDUPI_L5_ENGINE_URL;
    else process.env.EDUPI_L5_ENGINE_URL = prev;
    await new Promise((resolve) => server.close(resolve));
  }
});
