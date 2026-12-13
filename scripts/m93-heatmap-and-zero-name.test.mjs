import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const require = createRequire(import.meta.url);

function loadTs() {
  for (const candidate of [
    "typescript",
    path.join(ROOT, "mobile/node_modules/typescript"),
  ]) {
    try {
      return require(candidate);
    } catch {
      // try next
    }
  }
  throw new Error("typescript module not found");
}

const ts = loadTs();

function loadTsModule(relPath) {
  const fullPath = path.join(ROOT, relPath);
  const src = fs.readFileSync(fullPath, "utf8");
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;

  const mod = { exports: {} };
  const dir = path.dirname(fullPath);
  const localRequire = (spec) => {
    if (spec.startsWith(".")) {
      const target = path.resolve(dir, spec);
      if (fs.existsSync(target) && target.endsWith(".ts")) {
        return loadTsModule(path.relative(ROOT, target));
      }
    }
    return require(spec);
  };
  const fn = new Function("exports", "require", "module", "__filename", "__dirname", transpiled);
  fn(mod.exports, localRequire, mod, fullPath, dir);
  return mod.exports;
}

const cloudFusion = loadTsModule("supabase/functions/edupi-mobile-chat/student-graph-fusion.ts");
const desktopFusion = loadTsModule("lib/edupi-student-graph-fusion.ts");

function make52StudentFixture() {
  const students = [];
  const zhixueStudents = [];
  for (let i = 1; i <= 52; i += 1) {
    const name = `合成测试生${String(i).padStart(2, "0")}`;
    students.push({ student_id: `st-${i}`, name, class_name: "七(3)班", profile: {} });
    const rateA = i <= 16 ? 0.55 : i <= 32 ? 0.78 : 0.94;
    const rateB = i <= 6 ? 0.60 : i <= 20 ? 0.79 : 0.93;
    zhixueStudents.push({
      studentId: `zx-${i}`,
      name,
      averageScoreRate: (rateA + rateB) / 2,
      records: [
        { homeworkId: "hw-1", title: "二元一次方程组应用题", scoreRate: rateA, deployedAt: "2026-12-12" },
        { homeworkId: "hw-2", title: "平行线判定与性质", scoreRate: rateB, deployedAt: "2026-12-11" },
      ],
    });
  }

  return cloudFusion.buildFusedStudentGraph({
    students,
    events: [
      {
        event_id: "ev-adv-1",
        kind: "learning",
        class_name: "七(3)班",
        student_ids: ["st-1"],
        student_labels: ["合成测试生01"],
        // Adversarial topic containing a real student name to verify hard scrubber!
        topic: "合成测试生01错题复盘专项",
        summary: "合成测试生01在去分母步骤失分",
        observed_on: "2026-12-13",
      },
    ],
    zhixueSnapshots: [
      {
        snapshot_key: "zx-52",
        class_name: "七(3)班",
        subject_name: "数学",
        synced_at: "2026-12-13T10:00:00Z",
        students_json: zhixueStudents,
      },
    ],
    studios: [
      {
        kind: "seating",
        class_name: "七(3)班",
        state_json: {
          buddyPairs: [{ a: "合成测试生45", b: "合成测试生01", active: true, reason: "互助讲题" }],
        },
      },
    ],
    recordings: [],
  });
}

test("M93 buildZeroNameClassDiagnosisDigest passes 0-name-leak hard invariant across 52 students including adversarial topic name", () => {
  const fused = make52StudentFixture();
  const knownNames = fused.student_summaries.map((s) => s.name);
  assert.equal(knownNames.length, 52);

  const digest = cloudFusion.buildZeroNameClassDiagnosisDigest(fused, { className: "七(3)班" });
  assert.equal(digest.zero_name_verified, true);
  assert.equal(digest.leaked_count, 0);
  assert.equal(digest.total_students, 52);
  assert.ok(digest.top_weak_topics.length >= 2);
  assert.equal(
    digest.top_weak_topics[0].topic,
    "二元一次方程组应用题",
    "topic with highest weak count must rank first",
  );
  assert.ok(digest.markdown.includes("零姓名脱敏版"));
  assert.ok(digest.expand_prompt.includes("严禁出现任何学生姓名"));

  // Exhaustive check: NONE of the 52 student names may appear anywhere in serialized digest
  const serialized = JSON.stringify(digest);
  for (const name of knownNames) {
    assert.equal(serialized.includes(name), false, `LEAKED student name: ${name}`);
  }
});

test("M93 Desktop lib/edupi-student-graph-fusion.ts matches Cloud heatmap ordering and zero-name safety parity", () => {
  const fused = make52StudentFixture();
  const knownNames = fused.student_summaries.map((s) => s.name);

  const cloudDigest = cloudFusion.buildZeroNameClassDiagnosisDigest(fused, { className: "七(3)班" });
  const desktopDigest = desktopFusion.buildDesktopZeroNameClassDigest(fused, { className: "七(3)班" });
  const heatmapRows = desktopFusion.buildKnowledgeHeatmapRows(fused);

  assert.equal(desktopDigest.zero_name_verified, true);
  assert.equal(desktopDigest.leaked_count, 0);
  assert.equal(desktopDigest.total_students, cloudDigest.total_students);
  assert.equal(desktopDigest.avg_class_score_rate, cloudDigest.avg_class_score_rate);
  assert.deepEqual(
    desktopDigest.top_weak_topics.map((t) => ({ topic: t.topic, weak: t.weak_count })),
    cloudDigest.top_weak_topics.map((t) => ({ topic: t.topic, weak: t.weak_count })),
  );

  assert.ok(heatmapRows.length >= 2);
  assert.ok(
    heatmapRows[0].weak_count >= heatmapRows[1].weak_count,
    "heatmap rows must sort weak_count descending",
  );

  const leakResult = desktopFusion.verifyZeroNameDigestSafety(desktopDigest, knownNames);
  assert.equal(leakResult.ok, true);
  assert.equal(leakResult.leakedCount, 0);

  // Negative check: verifyZeroNameDigestSafety MUST catch an injected student name
  const caught = desktopFusion.verifyZeroNameDigestSafety(
    { text: "表扬合成测试生05进步很大" },
    knownNames,
  );
  assert.equal(caught.ok, false);
  assert.equal(caught.leakedCount, 1);
});

test("M93 static wiring checks across cloud, mobile heatmap/digest UI, desktop lib, and Build 80 metadata", () => {
  const idx = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/index.ts"), "utf8");
  assert.ok(idx.includes('mode === "class_zero_name_digest"'));
  assert.ok(idx.includes("buildZeroNameClassDiagnosisDigest"));

  const sheet = fs.readFileSync(path.join(ROOT, "mobile/src/components/ClassGraphSheet.tsx"), "utf8");
  assert.ok(sheet.includes("热力矩阵"));
  assert.ok(sheet.includes("零姓名简报"));
  assert.ok(sheet.includes("零姓名家长会学情诊断简报"));
  assert.ok(sheet.includes("一键复制发家长群（零姓名安全版）"));
  assert.ok(sheet.includes("全班分层巩固卷 (PDF)"));

  assert.ok(fs.existsSync(path.join(ROOT, "lib/edupi-student-graph-fusion.ts")));

  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, "mobile/app.json"), "utf8"));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 80);

  const relNotes = fs.readFileSync(path.join(ROOT, "mobile/src/utils/releaseNotes.ts"), "utf8");
  assert.ok(relNotes.includes("build_number: 80"));
});
