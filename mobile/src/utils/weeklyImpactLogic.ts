// M151: Zero-PII Weekly Teaching Impact & Time-Saved Summary (aligned with Desktop Phase 17)
// Pure aggregate metrics — STRICTLY ZERO student names, scores, or personal identifiers.
// Zero React Native imports — directly testable under `node --test`.

export interface WeeklyImpactInput {
  completedTasksCount: number;
  materialsCount: number;
  memoriesCount: number;
  recordedClassesCount: number;
  enabledTemplatesCount: number;
}

export interface ZeroPiiWeeklyImpactSummary {
  estMinutesSaved: number;
  savedTimeLabel: string;
  headline: string;
  subline: string;
  pillars: {
    id: string;
    label: string;
    valueText: string;
  }[];
  zeroPiiGuaranteed: true;
}

export function computeZeroPiiWeeklyImpact(
  input: WeeklyImpactInput,
): ZeroPiiWeeklyImpactSummary {
  const doneTasks = Math.max(0, Math.floor(input.completedTasksCount || 0));
  const materials = Math.max(0, Math.floor(input.materialsCount || 0));
  const memories = Math.max(0, Math.floor(input.memoriesCount || 0));
  const recordings = Math.max(0, Math.floor(input.recordedClassesCount || 0));
  const templates = Math.max(0, Math.floor(input.enabledTemplatesCount || 0));

  // Conservative, transparent per-item time-saved weights (minutes)
  const estMinutesSaved =
    doneTasks * 4 +
    Math.min(materials, 40) * 3 +
    Math.min(recordings, 20) * 12 +
    Math.min(templates, 15) * 6 +
    Math.min(memories, 60) * 1;

  const hours = Math.floor(estMinutesSaved / 60);
  const mins = estMinutesSaved % 60;
  const savedTimeLabel =
    estMinutesSaved <= 0
      ? '刚刚起步'
      : hours > 0
        ? mins > 0
          ? `约 ${hours} 小时 ${mins} 分钟`
          : `约 ${hours} 小时`
        : `约 ${mins} 分钟`;

  const headline =
    estMinutesSaved >= 60
      ? `累计帮你省下 ${savedTimeLabel} 重复事务`
      : '教学资产持续沉淀，越用越省心';

  const subline =
    '仅统计零隐私个人教学资产与提效计数，不含任何学生姓名或成绩排名。';

  return {
    estMinutesSaved,
    savedTimeLabel,
    headline,
    subline,
    pillars: [
      { id: 'tasks', label: '已推任务', valueText: `${doneTasks} 项` },
      { id: 'recordings', label: '课堂实录', valueText: `${recordings} 节` },
      { id: 'templates', label: '专属版式', valueText: `${templates} 套` },
    ],
    zeroPiiGuaranteed: true,
  };
}
