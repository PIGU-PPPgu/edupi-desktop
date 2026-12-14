import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const require = createRequire(import.meta.url);

function loadTs() {
  for (const candidate of ["typescript", path.join(ROOT, "mobile/node_modules/typescript")]) {
    try {
      return require(candidate);
    } catch {
      // next
    }
  }
  throw new Error("typescript module not found");
}

const ts = loadTs();
const moduleCache = new Map();

function loadTsModule(relPath) {
  const fullPath = path.join(ROOT, relPath);
  if (moduleCache.has(fullPath)) return moduleCache.get(fullPath);
  const src = fs.readFileSync(fullPath, "utf8");
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: fullPath,
  });
  const mod = { exports: {} };
  moduleCache.set(fullPath, mod.exports);
  const localRequire = (specifier) => {
    if (specifier.startsWith(".") && specifier.endsWith(".ts")) {
      const target = path.relative(ROOT, path.resolve(path.dirname(fullPath), specifier));
      return loadTsModule(target);
    }
    return require(specifier);
  };
  const fn = new Function("exports", "require", "module", transpiled.outputText);
  fn(mod.exports, localRequire, mod);
  return mod.exports;
}

const ledgerMod = loadTsModule("supabase/functions/edupi-mobile-chat/remediation-ledger.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

const sampleFusedGraph = {
  student_summaries: [
    { student_id: "s1", name: "张明远", class_name: "703班", avg_score_rate: 62 },
    { student_id: "s2", name: "李思涵", class_name: "703班", avg_score_rate: 68 },
    { student_id: "s3", name: "王浩然", class_name: "703班", avg_score_rate: 71 },
    { student_id: "s4", name: "周雨晴", class_name: "703班", avg_score_rate: 94 },
  ],
  knowledge_items: [
    { id: "k1", student_id: "s1", student_name: "张明远", class_name: "703班", subject: "数学", topic: "去分母解方程", mastery: "weak", score_rate: 55, summary: "去分母漏乘常数项", date: "2026-12-06" },
    { id: "k2", student_id: "s2", student_name: "李思涵", class_name: "703班", subject: "数学", topic: "去分母解方程", mastery: "weak", score_rate: 60, summary: "去分母漏括号", date: "2026-12-07" },
    { id: "k3", student_id: "s1", student_name: "张明远", class_name: "703班", subject: "数学", topic: "一次函数应用", mastery: "weak", score_rate: 58, summary: "列解析式错", date: "2026-12-12" },
    { id: "k4", student_id: "s3", student_name: "王浩然", class_name: "703班", subject: "数学", topic: "几何辅助线", mastery: "weak", score_rate: 64, summary: "辅助线思路不清", date: "2026-12-05" },
  ],
  topic_summaries: [],
};

test("M99 (#4) buildCorrectionLedgerAndReforgePlan excludes resolved clearances & surfaces 7-day reforge topics", () => {
  const events = [
    // 王浩然 already cleared 几何辅助线 on 2026-12-10 (after 2026-12-05) -> MUST be excluded from pending!
    {
      event_id: "ev-pass-1",
      kind: "learning",
      student_ids: ["s3"],
      student_labels: ["王浩然"],
      topic: "几何辅助线",
      summary: "[订正过关] 王浩然 已完成「几何辅助线」错题订正复核过关",
      observed_on: "2026-12-10",
    },
  ];
  const ledger = ledgerMod.buildCorrectionLedgerAndReforgePlan({
    fusedGraph: sampleFusedGraph,
    events,
    className: "703", // cross-format alignment check!
    nowMs: Date.parse("2026-12-14T12:00:00+08:00"),
  });

  assert.equal(ledger.class_name, "703班");
  assert.equal(ledger.pending_count, 3); // s1 x2 + s2 x1 (s3 cleared!)
  assert.equal(ledger.resolved_recent_count, 1);
  assert.equal(ledger.reforge_candidates.length, 1);
  assert.equal(ledger.reforge_candidates[0].topic, "去分母解方程");
  assert.equal(ledger.reforge_candidates[0].student_count, 2);
  assert.ok(ledger.reforge_quiz_prompt.includes("去分母解方程"));
  assert.ok(!ledger.reforge_quiz_prompt.includes("张明远"));

  // Spoken batch resolution
  const picked = ledgerMod.selectCorrectionItemsToResolve({
    pendingItems: ledger.pending_items,
    spokenText: "张明远、李思涵的去分母解方程订正过关了",
  });
  assert.equal(picked.length, 2);
  assert.ok(picked.every((p) => p.topic === "去分母解方程"));
});

test("M99 (#6) buildTargetedReviewClustersAndPackets builds weakness + sprint clusters & 1-page personal mistake sheets", () => {
  const clusters = ledgerMod.buildTargetedReviewClustersAndPackets({
    fusedGraph: sampleFusedGraph,
    className: "703",
  });

  assert.equal(clusters.class_name, "703班");
  assert.equal(clusters.total_students, 4);
  assert.ok(clusters.clusters.length >= 2 && clusters.clusters.length <= 4);
  const firstCluster = clusters.clusters[0];
  assert.ok(firstCluster.title.includes("去分母解方程"));
  assert.equal(firstCluster.student_count, 2);
  assert.ok(!firstCluster.cluster_pack_prompt.includes("张明远")); // cluster sheet has zero names

  const sprint = clusters.clusters.find((c) => c.title.includes("冲刺"));
  assert.ok(sprint);
  assert.equal(sprint.student_count, 1);
  assert.equal(sprint.students[0].name, "周雨晴");

  assert.equal(clusters.personal_packets.length, 3);
  const zhangPkt = clusters.personal_packets.find((p) => p.name === "张明远");
  assert.ok(zhangPkt);
  assert.equal(zhangPkt.weak_topics.length, 2);
  assert.ok(zhangPkt.personal_sheet_prompt.includes("张明远"));
});

test("M99 static wiring checks across index.ts, mobile UI, app.json & releaseNotes.ts", () => {
  const indexTs = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/index.ts"), "utf8");
  assert.ok(indexTs.includes('mode === "correction_ledger"'));
  assert.ok(indexTs.includes('action === "correction_ledger_resolve"'));

  const classesTsx = fs.readFileSync(path.join(ROOT, "mobile/src/app/(tabs)/classes.tsx"), "utf8");
  assert.ok(classesTsx.includes("CorrectionLedgerSheet"));
  assert.ok(
    classesTsx.includes("订正与复习") || classesTsx.includes("订正回炉与考前分簇"),
  );

  const sheetTsx = fs.readFileSync(path.join(ROOT, "mobile/src/components/CorrectionLedgerSheet.tsx"), "utf8");
  assert.ok(
    sheetTsx.includes("满 5 天旧错回炉小测") || sheetTsx.includes("7 天旧错回炉小测"),
  );
  assert.ok(sheetTsx.includes("一人一卷"));

  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, "mobile/app.json"), "utf8"));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 86);

  const notesTs = fs.readFileSync(path.join(ROOT, "mobile/src/utils/releaseNotes.ts"), "utf8");
  assert.ok(notesTs.includes("build_number: 86"));
});

console.log(`\nALL M99 TESTS PASSED (${passed}/${passed})`);
