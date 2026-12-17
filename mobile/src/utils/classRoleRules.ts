export type TeacherClassRole =
  | 'homeroom_subject'
  | 'homeroom_only'
  | 'subject_only'
  | 'supervision_only';

export interface ClassRoleConfig {
  role: TeacherClassRole;
  subjectLabel?: string;
  manualOverride?: boolean;
  updatedAt?: string;
}

export interface ClassRoleCapabilities {
  canManageHomeroom: boolean;
  canTeachSubject: boolean;
}

export interface ClassRoleOptionMeta {
  role: TeacherClassRole;
  label: string;
  shortLabel: string;
  subtitle: string;
  supportsSubject: boolean;
  capabilities: ClassRoleCapabilities;
}

export const CLASS_ROLE_OPTIONS: readonly ClassRoleOptionMeta[] = [
  {
    role: 'homeroom_subject',
    label: '班主任兼科任',
    shortLabel: '班主任',
    subtitle: '保留早读/放学整理、全班考勤值日，并联动本学科作业与课前备课',
    supportsSubject: true,
    capabilities: { canManageHomeroom: true, canTeachSubject: true },
  },
  {
    role: 'homeroom_only',
    label: '纯班主任（非科任）',
    shortLabel: '纯班主任',
    subtitle: '专注考勤、值日、风险与家校沟通，自动隐藏单科作业与教案备课',
    supportsSubject: false,
    capabilities: { canManageHomeroom: true, canTeachSubject: false },
  },
  {
    role: 'subject_only',
    label: '仅科任老师',
    shortLabel: '仅科任',
    subtitle: '隐藏早读/放学考勤与值日提醒，聚焦课前备课、课堂速记与本学科作业',
    supportsSubject: true,
    capabilities: { canManageHomeroom: false, canTeachSubject: true },
  },
  {
    role: 'supervision_only',
    label: '仅看班 / 自习代管',
    shortLabel: '仅看班',
    subtitle: '不弹早读/放学与备课提醒，仅保留轻量的纪律加减分与突发留痕',
    supportsSubject: false,
    capabilities: { canManageHomeroom: false, canTeachSubject: false },
  },
];

export const COMMON_SUBJECT_PRESETS: readonly string[] = [
  '语文',
  '数学',
  '英语',
  '物理',
  '化学',
  '生物',
  '历史',
  '地理',
  '道法',
  '体育',
  '音乐',
  '美术',
  '信息',
];

export function getClassRoleMeta(role: TeacherClassRole): ClassRoleOptionMeta {
  return CLASS_ROLE_OPTIONS.find((o) => o.role === role) ?? CLASS_ROLE_OPTIONS[0];
}

export function getClassRoleCapabilities(role: TeacherClassRole): ClassRoleCapabilities {
  return getClassRoleMeta(role).capabilities;
}

export function formatClassRoleBadge(config: ClassRoleConfig): string {
  const meta = getClassRoleMeta(config.role);
  const subj = config.subjectLabel?.trim();
  if (meta.supportsSubject && subj) {
    return `${meta.shortLabel} · ${subj}`;
  }
  return meta.role === 'homeroom_subject' ? '班主任兼科任' : meta.shortLabel;
}

const SUPERVISION_RE = /看班|自习|值班|眼保健操|晚修/u;

function normalizeClassMatchKey(name: string | null | undefined): string {
  return String(name || '')
    .trim()
    .replace(/（.*?）|\(.*?\)/g, '')
    .replace(/班$/u, '')
    .toLowerCase();
}

export interface TimetableRoleSlotLike {
  class_name?: string | null;
  subject?: string | null;
  notes?: string | null;
}

/**
 * Pure zero-config role inference from 万事留痕 per-class role + EduPi weekly timetable.
 */
export function inferClassRole(params: {
  linked: boolean;
  isSubjectTeacher: boolean;
  className?: string | null;
  timetable: readonly TimetableRoleSlotLike[];
}): ClassRoleConfig {
  const targetKey = normalizeClassMatchKey(params.className);
  const matchedSlots = params.timetable.filter((slot) => {
    if (!targetKey) return true;
    const slotKey = normalizeClassMatchKey(slot.class_name);
    if (!slotKey) return false;
    return slotKey === targetKey || slotKey.includes(targetKey) || targetKey.includes(slotKey);
  });

  const teachingSlots = matchedSlots.filter((slot) => {
    const combined = `${slot.subject || ''} ${slot.notes || ''}`.trim();
    return Boolean(slot.subject?.trim()) && !SUPERVISION_RE.test(combined);
  });
  const supervisionSlots = matchedSlots.filter((slot) => {
    const combined = `${slot.subject || ''} ${slot.notes || ''}`.trim();
    return SUPERVISION_RE.test(combined);
  });

  const inferredSubject = teachingSlots[0]?.subject?.trim() || undefined;

  // M124 (P1): Never demote teachers to subject_only simply because optional WSLH is unlinked!
  if (!params.linked) {
    if (teachingSlots.length === 0 && supervisionSlots.length > 0) {
      return { role: 'supervision_only', manualOverride: false };
    }
    return {
      role: 'homeroom_subject',
      subjectLabel: inferredSubject,
      manualOverride: false,
    };
  }

  if (params.isSubjectTeacher) {
    if (teachingSlots.length === 0 && supervisionSlots.length > 0) {
      return { role: 'supervision_only', manualOverride: false };
    }
    return {
      role: 'subject_only',
      subjectLabel: inferredSubject,
      manualOverride: false,
    };
  }

  // Head teacher in 万事留痕
  if (params.timetable.length > 0 && targetKey) {
    if (teachingSlots.length > 0) {
      return {
        role: 'homeroom_subject',
        subjectLabel: inferredSubject,
        manualOverride: false,
      };
    }
    if (supervisionSlots.length > 0) {
      return {
        role: 'homeroom_only',
        manualOverride: false,
      };
    }
  }

  return {
    role: 'homeroom_subject',
    subjectLabel: inferredSubject,
    manualOverride: false,
  };
}
