// M146: Pure logic for Full-Screen "Podium Remote" (讲台遥控器)
//   - Smart 3-mode card-flip student picker (fair / praise / challenge) with no-repeat rounds
//   - Classroom countdown clock formatting & Dynamic Island progress math
//   - 1-tap praise & highlight tags that sync into points + student observations
// Zero React Native imports — directly testable under `node --test`.

export type PodiumCallMode = 'fair' | 'praise' | 'challenge';

export interface PodiumStudentCandidate {
  id: string;
  name: string;
  className?: string | null;
  no?: number | null;
  praiseHint?: string | null;
  challengeHint?: string | null;
}

export interface PodiumTimerPreset {
  id: string;
  label: string;
  seconds: number;
}

export interface PodiumSparkTag {
  id: string;
  label: string;
  delta: number;
  note: string;
}

export const PODIUM_TIMER_PRESETS: readonly PodiumTimerPreset[] = [
  { id: 'sprint_1m', label: '1分钟抢答', seconds: 60 },
  { id: 'discuss_3m', label: '小组讨论', seconds: 180 },
  { id: 'drill_5m', label: '限时小练', seconds: 300 },
  { id: 'quiz_10m', label: '随堂小测', seconds: 600 },
];

export const PODIUM_SPARK_TAGS: readonly PodiumSparkTag[] = [
  { id: 'idea', label: '思路很妙', delta: 2, note: '课堂发言思路清晰独到' },
  { id: 'brave', label: '主动举手', delta: 1, note: '积极举手参与课堂互动' },
  { id: 'board', label: '板演工整', delta: 2, note: '上台板演步骤规范工整' },
  { id: 'help', label: '热心助人', delta: 2, note: '小组讨论中主动帮助同学' },
];

export interface PickNextPodiumResult {
  picked: PodiumStudentCandidate | null;
  reasonBadge: string;
  nextCalledIds: string[];
  roundReset: boolean;
}

export function pickNextPodiumStudent(params: {
  students: readonly PodiumStudentCandidate[];
  mode: PodiumCallMode;
  calledIds: readonly string[];
  randomValue?: number;
}): PickNextPodiumResult {
  const all = params.students.filter((s) => s.id && s.name.trim().length > 0);
  if (all.length === 0) {
    return {
      picked: null,
      reasonBadge: '暂无名单',
      nextCalledIds: [],
      roundReset: false,
    };
  }

  const calledSet = new Set(params.calledIds);
  let remaining = all.filter((s) => !calledSet.has(s.id));
  let roundReset = false;
  let baseCalled = [...params.calledIds];

  if (remaining.length === 0) {
    remaining = [...all];
    roundReset = true;
    baseCalled = [];
  }

  const rand =
    typeof params.randomValue === 'number' && Number.isFinite(params.randomValue)
      ? Math.max(0, Math.min(0.999999, params.randomValue))
      : Math.random();

  let pool = remaining;
  let reasonBadge = '公平轮盘 · 避免连抽';

  if (params.mode === 'praise') {
    const praisePool = remaining.filter((s) => Boolean(s.praiseHint?.trim()));
    if (praisePool.length > 0) {
      pool = praisePool;
      reasonBadge = '顺手夸进步';
    } else {
      reasonBadge = '随机送鼓励';
    }
  } else if (params.mode === 'challenge') {
    const challengePool = remaining.filter((s) => Boolean(s.challengeHint?.trim()));
    if (challengePool.length > 0) {
      pool = challengePool;
      reasonBadge = '重点提问激活';
    } else {
      reasonBadge = '随机抽问挑战';
    }
  }

  const idx = Math.floor(rand * pool.length);
  const picked = pool[idx] ?? pool[0];
  return {
    picked,
    reasonBadge:
      params.mode === 'praise' && picked.praiseHint
        ? picked.praiseHint
        : params.mode === 'challenge' && picked.challengeHint
          ? picked.challengeHint
          : reasonBadge,
    nextCalledIds: [...baseCalled, picked.id],
    roundReset,
  };
}

export function formatCountdownClock(remainingSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(remainingSeconds) ? remainingSeconds : 0));
  const mm = Math.floor(safe / 60);
  const ss = safe % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function computeCountdownProgress(remainingSeconds: number, totalSeconds: number): number {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return 0;
  const elapsed = totalSeconds - Math.max(0, remainingSeconds);
  return Math.max(0, Math.min(1, Math.round((elapsed / totalSeconds) * 100) / 100));
}
