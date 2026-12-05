import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

// Source sentinel: changing canonical mobile/cloud contracts must also update the
// Expo RN mobile pin (which replaced the legacy Swift ios/ prototype in PR #541)
// and shared Supabase cloud contract helper.
test("mobile client and cloud edge helper pin canonical contract identities", async () => {
  const [dashboardBytes, mobileContractsTs, cloudSyncText, edgeCloudContractTs] = await Promise.all([
    readFile(new URL("../contracts/edupi-mobile-dashboard-v1.json", import.meta.url)),
    readFile(new URL("../mobile/src/api/contracts.ts", import.meta.url), "utf8"),
    readFile(new URL("../contracts/edupi-cloud-sync-v1.json", import.meta.url), "utf8"),
    readFile(new URL("../supabase/functions/_shared/cloud-contract.ts", import.meta.url), "utf8"),
  ]);

  const dashboard = JSON.parse(dashboardBytes.toString("utf8"));
  const dashboardHash = `sha256:${createHash("sha256").update(dashboardBytes).digest("hex")}`;
  for (const [field, value] of [
    ["contract_id", dashboard.contract_id],
    ["contract_version", dashboard.contract_version],
    ["schema_hash", dashboardHash],
  ]) {
    assert.match(
      mobileContractsTs,
      new RegExp(`${field}:\\s*["']${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`),
      `mobile ${field} must match canonical edupi-mobile-dashboard-v1.json`,
    );
  }

  const cloudSync = JSON.parse(cloudSyncText);
  for (const field of ["contract_id", "contract_version", "schema_hash"]) {
    assert.match(
      edgeCloudContractTs,
      new RegExp(`${field}:\\s*["']${String(cloudSync[field]).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`),
      `edge cloud-contract ${field} must match canonical edupi-cloud-sync-v1.json`,
    );
  }
});
