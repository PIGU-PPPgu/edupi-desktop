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

function loadEdgeModule(relPath) {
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
        return loadEdgeModule(path.relative(ROOT, target));
      }
    }
    return require(spec);
  };
  const fn = new Function("exports", "require", "module", "__filename", "__dirname", transpiled);
  fn(mod.exports, localRequire, mod, fullPath, dir);
  return mod.exports;
}

const fusionMod = loadEdgeModule("supabase/functions/edupi-mobile-chat/student-graph-fusion.ts");
const proactiveMod = loadEdgeModule("supabase/functions/edupi-mobile-chat/agent-proactive-engine.ts");

test("M92 buildGraphDrivenMentorPairPlan pairs complementary mastery, rewards buddies, and NEVER pairs avoid_pair conflicts", () => {
  const fused = fusionMod.buildFusedStudentGraph({
    students: [
      { student_id: "s1", name: "测试甲", class_name: "703班", profile: {} },
      { student_id: "s2", name: "测试乙", class_name: "703班", profile: {} },
      { student_id: "s3", name: "测试丙", class_name: "703班", profile: {} },
      { student_id: "s4", name: "测试丁", class_name: "703班", profile: {} },
      { student_id: "s5", name: "测试戊", class_name: "703班", profile: {} },
    ],
    events: [],
    zhixueSnapshots: [
      {
        snapshot_key: "zx-m92",
        class_name: "703班",
        subject_name: "数学",
        synced_at: "2026-12-13T10:00:00Z",
        students_json: [
          {
            studentId: "z1",
            name: "测试甲",
            averageScoreRate: 0.96,
            records: [
              { homeworkId: "h1", title: "一次函数图像", scoreRate: 0.96, deployedAt: "2026-12-12" },
              { homeworkId: "h2", title: "全等三角形", scoreRate: 0.95, deployedAt: "2026-12-11" },
            ],
          },
          {
            studentId: "z2",
            name: "测试乙",
            averageScoreRate: 0.91,
            records: [
              { homeworkId: "h1", title: "一次函数图像", scoreRate: 0.92, deployedAt: "2026-12-12" },
              { homeworkId: "h2", title: "全等三角形", scoreRate: 0.90, deployedAt: "2026-12-11" },
            ],
          },
          {
            studentId: "z3",
            name: "测试丙",
            averageScoreRate: 0.54,
            records: [
              { homeworkId: "h1", title: "一次函数图像", scoreRate: 0.52, deployedAt: "2026-12-12" },
            ],
          },
          {
            studentId: "z4",
            name: "测试丁",
            averageScoreRate: 0.61,
            records: [
              { homeworkId: "h2", title: "全等三角形", scoreRate: 0.58, deployedAt: "2026-12-11" },
            ],
          },
          {
            studentId: "z5",
            name: "测试戊",
            averageScoreRate: 0.68,
            records: [
              { homeworkId: "h1", title: "一次函数图像", scoreRate: 0.65, deployedAt: "2026-12-12" },
            ],
          },
        ],
      },
    ],
    studios: [
      {
        kind: "seating",
        class_name: "703班",
        state_json: {
          avoidPairs: [{ a: "测试甲", b: "测试丙", active: true, reason: "容易互相分心" }],
          buddyPairs: [{ a: "测试乙", b: "测试丙", active: true, reason: "互助讲题默契" }],
        },
      },
    ],
    recordings: [],
  });

  const plan = fusionMod.buildGraphDrivenMentorPairPlan(fused, { className: "703班" });
  assert.equal(plan.class_name, "703班");
  assert.equal(plan.total_students, 5);
  assert.equal(plan.avoid_pairs_respected, 1);
  assert.equal(plan.groups.length, 2, "5 students should form 2 conflict-free groups (2 + 3)");
  assert.equal(plan.unpaired_names.length, 0, "odd student should attach to conflict-free group");

  // Verify hard invariant: 测试甲 and 测试丙 must NEVER appear in the same group
  for (const g of plan.groups) {
    const hasConflict = g.members.includes("测试甲") && g.members.includes("测试丙");
    assert.equal(hasConflict, false, `avoid_pair (测试甲, 测试丙) violated in ${g.groupLabel}`);
    assert.ok(g.mentors.length >= 1);
    assert.ok(g.apprentices.length >= 1);
  }
  assert.ok(plan.complementary_matches >= 1, "at least one pair should have direct complementary topic");
  assert.ok(plan.buddy_matches >= 1, "should honor buddy pair bonus");
  const allReasons = plan.groups.map((g) => g.reason).join(" | ");
  assert.equal(allReasons.includes("9600%"), false, "percentage must NEVER over-multiply 0..100 rates");
  assert.ok(allReasons.includes("96%") && allReasons.includes("61%"), "tier reason should render clean 96%/61% percentages");
});

test("M92 updateProactiveTeacherPreferences round-trips add_rule, remove_rule, mute_entity and unmute_entity", async () => {
  let savedMemory = null;
  const mockDb = {
    from(table) {
      assert.equal(table, "memories");
      const builder = {
        select() { return builder; },
        eq() { return builder; },
        is() { return builder; },
        maybeSingle() {
          return Promise.resolve({
            data: savedMemory ? { memory: savedMemory, revision: 1 } : null,
            error: null,
          });
        },
        upsert(row) {
          savedMemory = row.memory;
          return Promise.resolve({ error: null });
        },
      };
      return builder;
    },
  };

  const r1 = await proactiveMod.updateProactiveTeacherPreferences({
    adminDb: mockDb,
    workspaceId: "ws-m92",
    op: "add_rule",
    rule: "周末保持安静",
  });
  assert.equal(r1.ok, true);
  assert.ok(r1.teacher_rules.includes("周末保持安静"));

  const r2 = await proactiveMod.updateProactiveTeacherPreferences({
    adminDb: mockDb,
    workspaceId: "ws-m92",
    op: "mute_entity",
    target: "测试生甲",
    reason: "已沟通完毕",
  });
  assert.equal(r2.ok, true);
  assert.ok(r2.muted_entities.some((m) => m.target === "测试生甲"));

  const r3 = await proactiveMod.updateProactiveTeacherPreferences({
    adminDb: mockDb,
    workspaceId: "ws-m92",
    op: "unmute_entity",
    target: "测试生甲",
  });
  assert.equal(r3.ok, true);
  assert.equal(r3.muted_entities.length, 0);

  const r4 = await proactiveMod.updateProactiveTeacherPreferences({
    adminDb: mockDb,
    workspaceId: "ws-m92",
    op: "remove_rule",
    rule: "周末",
  });
  assert.equal(r4.ok, true);
  assert.equal(r4.teacher_rules.length, 0);
});

test("M92 static wiring checks across cloud endpoints, mobile UI, and Build 79 metadata", () => {
  const idx = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/index.ts"), "utf8");
  assert.ok(idx.includes('mode === "proactive_transparency"'));
  assert.ok(idx.includes('action === "proactive_rule_mutate"'));
  assert.ok(idx.includes('action === "studio_suggest_mentor_pairs"'));

  const inbox = fs.readFileSync(path.join(ROOT, "mobile/src/components/ReminderInboxSheet.tsx"), "utf8");
  assert.ok(inbox.includes("静默日记与免打扰"));
  assert.ok(inbox.includes("小派近期巡检透明日记"));
  assert.ok(inbox.includes("useProactiveTransparencyQuery"));

  const mentor = fs.readFileSync(path.join(ROOT, "mobile/src/components/MentorPairStudioView.tsx"), "utf8");
  assert.ok(mentor.includes("图谱智能结对"));
  assert.ok(mentor.includes("全班图谱智能师徒方案预览"));
  assert.ok(mentor.includes("一键应用此智能结对方案"));

  const studioScreen = fs.readFileSync(path.join(ROOT, "mobile/src/app/classroom-studio.tsx"), "utf8");
  assert.ok(studioScreen.includes("suggestGraphMentorPairsApi"));

  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, "mobile/app.json"), "utf8"));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 79);

  const relNotes = fs.readFileSync(path.join(ROOT, "mobile/src/utils/releaseNotes.ts"), "utf8");
  assert.ok(relNotes.includes("build_number: 79"));
});
