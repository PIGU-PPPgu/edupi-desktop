import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  parseScoreSheetText,
} from "../supabase/functions/edupi-mobile-chat/score-sheet-intake.ts";

const ROOT = path.resolve(import.meta.dirname, "..");

function readRel(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("M133: parseScoreSheetText builds 3 zero-name-leak tiered_packets and flags both low-score and >=10% drop students for remediation_cards", () => {
  const roster = [
    { student_id: "s1", name: "林致远", class_name: "703班", profile: { trajectory: [{ score_rate: 92 }, { score_rate: 90 }] } },
    { student_id: "s2", name: "陈思涵", class_name: "703班", profile: { trajectory: [{ score_rate: 90 }, { score_rate: 88 }] } },
    { student_id: "s3", name: "周明轩", class_name: "703班", profile: { trajectory: [{ score_rate: 66 }] } },
    { student_id: "s4", name: "王语桐", class_name: "703班", profile: { trajectory: [{ score_rate: 80 }] } },
  ];

  // s1 = 94 (sprint), s2 = 76 (steady BUT dropped -13% from prev avg 89 -> must be flagged!), s3 = 58 (foundation < 65), s4 = 78 (steady)
  const res = parseScoreSheetText({
    text: "林致远 94\n陈思涵 76 审题漏条件\n周明轩 58 移项忘变号\n王语桐 78",
    roster,
    defaultClassName: "703班",
    title: "一元一次方程小测",
    subject: "数学",
    maxScore: 100,
    observedOn: "2026-12-19",
  });

  assert.equal(res.stats.tiered_packets.length, 3);
  const byId = Object.fromEntries(res.stats.tiered_packets.map((t) => [t.tier_id, t]));
  assert.equal(byId.foundation.student_count, 1);
  assert.equal(byId.steady.student_count, 2);
  assert.equal(byId.sprint.student_count, 1);

  // Zero-name-leak invariant on class-wide tiered prompts
  for (const tier of res.stats.tiered_packets) {
    for (const stu of roster) {
      assert.equal(
        tier.headless_prompt.includes(stu.name),
        false,
        `tier ${tier.tier_id} prompt must not leak student name ${stu.name}`,
      );
    }
  }

  // Remediation cards must include BOTH low-score s3 (58%) AND sharp-drop s2 (76%, -13%)
  const flaggedNames = res.stats.remediation_cards.map((c) => c.student_name);
  assert.ok(flaggedNames.includes("周明轩"), "low-score student must get a remediation card");
  assert.ok(flaggedNames.includes("陈思涵"), "sharp-drop student (>=10% slide) must get a remediation card");
  assert.equal(flaggedNames.includes("林致远"), false);
  const dropCard = res.stats.remediation_cards.find((c) => c.student_name === "陈思涵");
  assert.match(dropCard.reason, /下滑/);
  assert.match(dropCard.card_prompt, /审题漏条件/);
});

test("M133: commitScoreSheetToGraph enrolls sharp-drop students as is_weakness and ScoreSheetIntakeSheet wires 3-tier + personal card headless buttons", () => {
  const cloudSrc = readRel("supabase/functions/edupi-mobile-chat/score-sheet-intake.ts");
  assert.match(cloudSrc, /correction_enrolled_count/);
  assert.match(cloudSrc, /isSharpDrop = typeof entry\.delta_pct === "number" && entry\.delta_pct <= -10/);
  assert.match(cloudSrc, /is_weakness: needsRemediation/);

  const mobileSrc = readRel("mobile/src/components/ScoreSheetIntakeSheet.tsx");
  assert.match(mobileSrc, /queryKey: \['correction-ledger', workspaceId\]/);
  assert.match(mobileSrc, /直出本层/);
  assert.match(mobileSrc, /直出巩固卡/);
  assert.match(mobileSrc, /jobKind: 'variant_practice'/);

  const appJson = JSON.parse(readRel("mobile/app.json"));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 120);
});
