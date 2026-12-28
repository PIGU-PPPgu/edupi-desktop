// M147: Pure logic for "1-Second Hallway/Classroom Snap-to-Spoken-Explain"
// Turns a HomeworkPhotoDiagnosis into:
//   1. 3-step student-friendly plain-Chinese spoken script (not dry academic walls!)
//   2. Pinpointed error cues
//   3. A clean twin variant exercise prompt ready for 1-tap headless PDF/Word generation
// Zero React Native imports — directly testable under `node --test`.

export interface SnapExplainDiagnosisInput {
  subject?: string | null;
  topic?: string | null;
  mastery?: string | null;
  score_rate?: number | null;
  error_patterns?: readonly string[] | null;
  summary?: string | null;
  next_step_tip?: string | null;
  detected_student_name?: string | null;
}

export interface SpokenExplainStep {
  step: 1 | 2 | 3;
  badge: string;
  spokenLine: string;
}

export interface SnapExplainGuide {
  headline: string;
  pinpointError: string;
  errorTags: string[];
  spokenSteps: SpokenExplainStep[];
  mnemonicTip: string;
  copyPlainText: string;
  variantJobTitle: string;
  variantJobPrompt: string;
}

function cleanLine(raw: string | null | undefined): string {
  return String(raw || '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildSnapSpokenExplainGuide(
  diag: SnapExplainDiagnosisInput,
  opts?: { studentName?: string | null; className?: string | null },
): SnapExplainGuide {
  const subject = cleanLine(diag.subject) || '学科';
  const topic = cleanLine(diag.topic) || '这道题的核心知识点';
  const errors = (diag.error_patterns ?? []).map((e) => cleanLine(e)).filter(Boolean);
  const summary = cleanLine(diag.summary);
  const nextTip = cleanLine(diag.next_step_tip);
  const studentName = cleanLine(opts?.studentName || diag.detected_student_name);
  const className = cleanLine(opts?.className);

  const primaryError = errors[0] || '关键条件转化或步骤符号处理';
  const headline = `${subject} · ${topic}`;

  const step1 =
    diag.mastery === 'solid'
      ? `先夸一句：你这道「${topic}」主思路已经很稳了，顺着你写的方向再把细节收紧就行。`
      : `先稳住节奏：你读题已经抓到「${topic}」的大方向了，不用整道推倒重来，咱们只修最关键的一小步。`;

  const step2 = summary
    ? `真正卡壳在这儿：${primaryError}。${summary}`
    : `真正卡壳在这儿：这一步最容易在「${primaryError}」上滑脚，先把题干里的已知条件圈出来再往下代入。`;

  const step3 = nextTip
    ? `照这招验算：${nextTip}`
    : `防踩坑口诀：写完这一步先停 3 秒，把结果代回原题条件反查一遍，符号和单位对上就稳拿分。`;

  const spokenSteps: SpokenExplainStep[] = [
    { step: 1, badge: '第 1 步 · 先定心', spokenLine: step1 },
    { step: 2, badge: '第 2 步 · 圈卡点', spokenLine: step2 },
    { step: 3, badge: '第 3 步 · 给口诀', spokenLine: step3 },
  ];

  const mnemonicTip =
    nextTip || `做「${topic}」先圈已知条件，重点防「${primaryError}」，做完 3 秒反代验算。`;

  const copyPlainText = [
    `【${headline} · 3 步口语讲评】`,
    `错因定位：${errors.length > 0 ? errors.join('；') : primaryError}`,
    ...spokenSteps.map((s) => `${s.step}. ${s.spokenLine}`),
  ].join('\n');

  const variantJobTitle = `${topic} · 同型变式巩固（1+2 题）`;
  const variantJobPrompt = [
    `请针对刚拍到的${subject}错题专题「${topic}」${className ? `（${className}）` : ''}，紧扣真实错因「${errors.join('、') || primaryError}」，生成一份极精简的 3 题同型变式热身小练（1 道保底原样换数题 + 1 道常见陷阱题 + 1 道轻微迁移题），附独立简洁参考答案与 1 句防踩坑口诀。`,
    studentName ? `（仅作教学参考，试卷正文严禁出现任何学生姓名）` : '',
    '要求：黑白省墨排版，解答题留空行、不画横线、不加解：。',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    headline,
    pinpointError: primaryError,
    errorTags: errors.length > 0 ? errors.slice(0, 4) : [primaryError],
    spokenSteps,
    mnemonicTip,
    copyPlainText,
    variantJobTitle,
    variantJobPrompt,
  };
}
