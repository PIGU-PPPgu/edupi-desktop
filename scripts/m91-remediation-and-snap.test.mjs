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

function loadEdgeModule(relPath, extraMocks = {}) {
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
    if (Object.prototype.hasOwnProperty.call(extraMocks, spec)) {
      return extraMocks[spec];
    }
    if (spec.startsWith(".")) {
      const target = path.resolve(dir, spec);
      if (fs.existsSync(target) && target.endsWith(".ts")) {
        return loadEdgeModule(path.relative(ROOT, target), extraMocks);
      }
    }
    return require(spec);
  };
  const fn = new Function("exports", "require", "module", "__filename", "__dirname", transpiled);
  fn(mod.exports, localRequire, mod, fullPath, dir);
  return mod.exports;
}

const fusionMod = loadEdgeModule("supabase/functions/edupi-mobile-chat/student-graph-fusion.ts");
const remMod = loadEdgeModule("supabase/functions/edupi-mobile-chat/student-remediation.ts");

test("M91 buildStudentRemediationPrescription extracts weak topics, avoids conflict pairs, and builds direct PDF prompt", () => {
  const fused = fusionMod.buildFusedStudentGraph({
    students: [
      { student_id: "s-1", name: "测试同学甲", class_name: "七(3)班", profile: { error_patterns: ["因式分解漏提公因式"] } },
      { student_id: "s-2", name: "测试同学乙", class_name: "七(3)班", profile: {} },
      { student_id: "s-3", name: "测试同学丙", class_name: "七(3)班", profile: {} },
    ],
    events: [
      {
        event_id: "ev-1",
        kind: "learning",
        class_name: "七(3)班",
        student_ids: ["s-1"],
        student_labels: ["测试同学甲"],
        topic: "二元一次方程组",
        summary: "代入消元符号出错，得分率偏低",
        observed_on: "2026-12-13",
      },
    ],
    zhixueSnapshots: [
      {
        snapshot_key: "zx-1",
        class_name: "七(3)班",
        subject_name: "数学",
        synced_at: "2026-12-13T08:00:00Z",
        students_json: [
          {
            studentId: "zx-1",
            name: "测试同学甲",
            averageScoreRate: 0.58,
            records: [
              { homeworkId: "hw1", title: "二元一次方程组巩固", scoreRate: 0.52, deployedAt: "2026-12-12" },
              { homeworkId: "hw2", title: "平行线性质小测", scoreRate: 0.92, deployedAt: "2026-12-10" },
            ],
          },
          {
            studentId: "zx-2",
            name: "测试同学乙",
            averageScoreRate: 0.95,
            records: [
              { homeworkId: "hw1", title: "二元一次方程组巩固", scoreRate: 0.96, deployedAt: "2026-12-12" },
            ],
          },
          {
            studentId: "zx-3",
            name: "测试同学丙",
            averageScoreRate: 0.91,
            records: [
              { homeworkId: "hw1", title: "二元一次方程组巩固", scoreRate: 0.93, deployedAt: "2026-12-12" },
            ],
          },
        ],
      },
    ],
    studios: [
      {
        kind: "seating",
        class_name: "七(3)班",
        state_json: {
          avoidPairs: [{ a: "测试同学甲", b: "测试同学乙", active: true, reason: "同桌容易讲话" }],
          buddyPairs: [{ a: "测试同学甲", b: "测试同学丙", active: true, reason: "互助讲题默契" }],
        },
      },
    ],
    recordings: [],
  });

  const prescription = remMod.buildStudentRemediationPrescription(fused, "s-1");
  assert.ok(prescription, "prescription should be generated");
  assert.equal(prescription.student_id, "s-1");
  assert.equal(prescription.urgency_level, "high");
  assert.ok(prescription.weak_topics.length >= 1, "should identify weak topics");
  assert.ok(prescription.solid_topics.some((t) => t.topic.includes("平行线")), "should recognize solid topic");
  assert.ok(prescription.avoid_peer_names.includes("测试同学乙"), "avoid peer list must contain conflict peer");
  assert.ok(prescription.safe_peer_tutor, "should find safe peer tutor");
  assert.notEqual(
    prescription.safe_peer_tutor.tutor_name,
    "测试同学乙",
    "safe_peer_tutor must NEVER pick an avoid_pair classmate",
  );
  assert.equal(prescription.safe_peer_tutor.tutor_name, "测试同学丙");
  assert.ok(prescription.remediation_pdf_prompt.includes("edupi_produce_teaching_doc"));
  assert.ok(prescription.remediation_pdf_prompt.includes("latex_pdf"));
  assert.ok(prescription.remediation_pdf_prompt.includes("测试同学甲"));
  assert.equal(remMod.buildStudentRemediationPrescription(fused, "non-existent"), null);
});

test("M91 parseHomeworkPhotoDiagnosisJson parses fenced JSON, normalizes percentage, and falls back gracefully", () => {
  const fenced = [
    "```json",
    JSON.stringify({
      subject: "数学",
      topic: "全等三角形判定",
      mastery: "weak",
      score_rate: "64%",
      error_patterns: ["误用SSA判定全等", "辅助线未写明理由"],
      summary: "判定条件遗漏夹角，需强化 SAS 与 ASA 辨析。",
      next_step_tip: "先口述五个判定公理，再重做第 3 题。",
      detected_student_name: "测试同学甲",
    }),
    "```",
  ].join("\n");

  const parsed = remMod.parseHomeworkPhotoDiagnosisJson(fenced);
  assert.equal(parsed.subject, "数学");
  assert.equal(parsed.topic, "全等三角形判定");
  assert.equal(parsed.mastery, "weak");
  assert.equal(parsed.score_rate, 0.64);
  assert.deepEqual(parsed.error_patterns, ["误用SSA判定全等", "辅助线未写明理由"]);
  assert.equal(parsed.detected_student_name, "测试同学甲");

  const fallback = remMod.parseHomeworkPhotoDiagnosisJson("无法识别", "分数混合运算错题");
  assert.equal(fallback.topic, "分数混合运算错题");
  assert.equal(fallback.mastery, "weak");
});

test("M91 analyzeAndPersistHomeworkPhotoToGraph persists learning event and merges error_patterns", async () => {
  const insertedEvents = [];
  const profileUpdates = [];

  const mockAdminDb = {
    from(table) {
      if (table === "student_profiles") {
        let eqMap = {};
        const builder = {
          select() { return builder; },
          eq(k, v) { eqMap[k] = v; return builder; },
          is() { return builder; },
          limit() {
            return Promise.resolve({
              data: [
                {
                  student_id: "s-1",
                  name: "测试同学甲",
                  class_name: "七(3)班",
                  profile: { error_patterns: ["旧错因：去括号忘变号"] },
                  revision: 3,
                },
              ],
            });
          },
          maybeSingle() {
            return Promise.resolve({
              data: {
                student_id: "s-1",
                name: "测试同学甲",
                class_name: "七(3)班",
                profile: { error_patterns: ["旧错因：去括号忘变号"] },
                revision: 3,
              },
            });
          },
          update(payload) {
            profileUpdates.push(payload);
            return {
              eq() {
                return {
                  eq() {
                    return Promise.resolve({ error: null });
                  },
                };
              },
            };
          },
        };
        return builder;
      }
      if (table === "student_events") {
        const builder = {
          select() { return builder; },
          eq() { return builder; },
          in() { return Promise.resolve({ data: [] }); },
          upsert(rows) {
            const arr = Array.isArray(rows) ? rows : [rows];
            insertedEvents.push(...arr);
            return {
              select() {
                return {
                  maybeSingle() {
                    return Promise.resolve({ data: arr[0] ?? null, error: null });
                  },
                };
              },
            };
          },
          insert(rows) {
            insertedEvents.push(...(Array.isArray(rows) ? rows : [rows]));
            return Promise.resolve({ error: null });
          },
        };
        return builder;
      }
      throw new Error(`unexpected table ${table}`);
    },
  };

  const mockFetch = async () => ({
    ok: true,
    json: async () => ({
      choices: [
        {
          message: {
            content: JSON.stringify({
              subject: "数学",
              topic: "一元一次方程去分母",
              mastery: "weak",
              score_rate: 0.55,
              error_patterns: ["漏乘常数项", "移项忘变号"],
              summary: "去分母时等号右边常数项未乘最小公倍数。",
              next_step_tip: "用荧光笔标出常数项后再统乘最小公倍数。",
              detected_student_name: "测试同学甲",
            }),
          },
        },
      ],
    }),
  });

  const out = await remMod.analyzeAndPersistHomeworkPhotoToGraph({
    adminDb: mockAdminDb,
    workspaceId: "ws-test",
    imageDataUrl: "data:image/jpeg;base64,/9j/4AAQ",
    studentId: "s-1",
    observedOn: "2026-12-14",
    visionCfg: { baseUrl: "https://mock.local/v1", apiKey: "test-key", modelId: "qwen3.8-max" },
    fetchImpl: mockFetch,
  });

  assert.equal(out.ok, true);
  assert.equal(out.matched_student?.student_id, "s-1");
  assert.equal(out.inserted_events, 1);
  assert.equal(out.updated_error_patterns, 2);
  assert.equal(insertedEvents.length, 1);
  assert.ok(insertedEvents[0].summary.includes("一元一次方程去分母"));
  assert.ok(profileUpdates.length >= 1);
  const lastProf = profileUpdates[profileUpdates.length - 1];
  assert.equal(lastProf.revision, 4);
  assert.ok(lastProf.profile.error_patterns.some((p) => p.includes("漏乘常数项")));
});

test("M91 static wiring checks across cloud, mobile UI, and Build 78 metadata", () => {
  const idx = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/index.ts"), "utf8");
  assert.ok(idx.includes('mode === "student_remediation"'));
  assert.ok(idx.includes('action === "grade_photo_to_graph"'));

  const harness = fs.readFileSync(path.join(ROOT, "supabase/functions/edupi-mobile-chat/harness.ts"), "utf8");
  assert.ok(harness.includes('"remediation"'));
  assert.ok(harness.includes("buildStudentRemediationPrescription"));

  const studentPage = fs.readFileSync(path.join(ROOT, "mobile/src/app/student/[id].tsx"), "utf8");
  assert.ok(studentPage.includes("个人学情深诊与巩固处方"));
  assert.ok(studentPage.includes("一键生成专属巩固单 PDF"));
  assert.ok(studentPage.includes("拍作业入图谱"));

  const snap = fs.readFileSync(path.join(ROOT, "mobile/src/components/QuickSnapSheet.tsx"), "utf8");
  assert.ok(snap.includes("直接识错写入学生知识图谱"));
  assert.ok(snap.includes("useGradePhotoToGraphMutation"));

  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, "mobile/app.json"), "utf8"));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 78);

  const relNotes = fs.readFileSync(path.join(ROOT, "mobile/src/utils/releaseNotes.ts"), "utf8");
  assert.ok(relNotes.includes("build_number: 78"));
});
