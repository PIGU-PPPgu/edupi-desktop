// M143: Pure helper to fuse M135 Longitudinal Silent-Slippers + Ebbinghaus Relapse signals
// onto the Class Roster (zero React Native imports so Node unit tests can run directly).

export interface RosterSlipperInput {
  student_id?: string | null;
  name: string;
  delta_pct: number;
  consecutive_drops?: number;
  is_middle_tier_hidden?: boolean;
}

export interface RosterLedgerItemInput {
  student_id?: string | null;
  student_name: string;
  is_relapsed?: boolean;
  retention_pct?: number;
  urgency_tier?: 'critical' | 'due' | 'fresh';
}

export interface StudentAcademicRiskBadge {
  slipDeltaPct: number | null;
  consecutiveDrops: number;
  isMiddleTierHidden: boolean;
  relapseCount: number;
  criticalRetentionPct: number | null;
  isAcademicFocus: boolean;
  primaryLabel: string | null;
  secondaryLabel: string | null;
  tone: 'danger' | 'warning' | null;
}

export interface RosterRiskIndex {
  byStudentId: Map<string, StudentAcademicRiskBadge>;
  byNormalizedName: Map<string, StudentAcademicRiskBadge>;
}

function normalizeName(name: string | null | undefined): string {
  return String(name || '')
    .trim()
    .toLowerCase();
}

function createEmptyBadge(): StudentAcademicRiskBadge {
  return {
    slipDeltaPct: null,
    consecutiveDrops: 0,
    isMiddleTierHidden: false,
    relapseCount: 0,
    criticalRetentionPct: null,
    isAcademicFocus: false,
    primaryLabel: null,
    secondaryLabel: null,
    tone: null,
  };
}

function finalizeBadge(b: StudentAcademicRiskBadge): StudentAcademicRiskBadge {
  const hasSlip = b.slipDeltaPct !== null;
  const hasRelapse = b.relapseCount > 0;
  const hasCriticalRetention = b.criticalRetentionPct !== null;
  const isAcademicFocus = hasSlip || hasRelapse || hasCriticalRetention;

  let primaryLabel: string | null = null;
  let secondaryLabel: string | null = null;
  let tone: 'danger' | 'warning' | null = null;

  if (hasSlip && hasRelapse) {
    primaryLabel = `滑坡 ${Math.round(b.slipDeltaPct!)}%`;
    secondaryLabel = `复发 ${b.relapseCount}项`;
    tone = 'danger';
  } else if (hasSlip) {
    primaryLabel = `滑坡 ${Math.round(b.slipDeltaPct!)}%`;
    tone = 'danger';
  } else if (hasRelapse) {
    primaryLabel = `复发 ${b.relapseCount}项`;
    tone = 'danger';
  } else if (hasCriticalRetention) {
    primaryLabel = `低保留 ${Math.round(b.criticalRetentionPct!)}%`;
    tone = 'warning';
  }

  return {
    ...b,
    isAcademicFocus,
    primaryLabel,
    secondaryLabel,
    tone,
  };
}

export function buildRosterAcademicRiskIndex(params: {
  slippers?: readonly RosterSlipperInput[] | null;
  ledgerItems?: readonly RosterLedgerItemInput[] | null;
}): RosterRiskIndex {
  const byStudentId = new Map<string, StudentAcademicRiskBadge>();
  const byNormalizedName = new Map<string, StudentAcademicRiskBadge>();

  const getOrCreate = (studentId?: string | null, rawName?: string | null): StudentAcademicRiskBadge => {
    const sid = String(studentId || '').trim();
    const norm = normalizeName(rawName);
    let badge = (sid ? byStudentId.get(sid) : undefined) || (norm ? byNormalizedName.get(norm) : undefined);
    if (!badge) {
      badge = createEmptyBadge();
    }
    if (sid) byStudentId.set(sid, badge);
    if (norm) byNormalizedName.set(norm, badge);
    return badge;
  };

  for (const s of params.slippers ?? []) {
    const delta = Number(s.delta_pct);
    const drops = Number(s.consecutive_drops ?? 0);
    if (!Number.isFinite(delta)) continue;
    if (delta > -8 && drops < 2) continue;
    const badge = getOrCreate(s.student_id, s.name);
    if (badge.slipDeltaPct === null || delta < badge.slipDeltaPct) {
      badge.slipDeltaPct = delta;
    }
    if (drops > badge.consecutiveDrops) {
      badge.consecutiveDrops = drops;
    }
    if (s.is_middle_tier_hidden) {
      badge.isMiddleTierHidden = true;
    }
  }

  for (const item of params.ledgerItems ?? []) {
    const isRelapsed = item.is_relapsed === true;
    const ret = typeof item.retention_pct === 'number' && Number.isFinite(item.retention_pct)
      ? item.retention_pct
      : null;
    const isCriticalRetention = ret !== null && ret <= 42;
    if (!isRelapsed && !isCriticalRetention) continue;
    const badge = getOrCreate(item.student_id, item.student_name);
    if (isRelapsed) {
      badge.relapseCount += 1;
    }
    if (isCriticalRetention && ret !== null) {
      if (badge.criticalRetentionPct === null || ret < badge.criticalRetentionPct) {
        badge.criticalRetentionPct = ret;
      }
    }
  }

  const finalizedSet = new Map<StudentAcademicRiskBadge, StudentAcademicRiskBadge>();
  const finish = (b: StudentAcademicRiskBadge) => {
    const existing = finalizedSet.get(b);
    if (existing) return existing;
    const next = finalizeBadge(b);
    finalizedSet.set(b, next);
    return next;
  };

  for (const [k, v] of byStudentId.entries()) {
    byStudentId.set(k, finish(v));
  }
  for (const [k, v] of byNormalizedName.entries()) {
    byNormalizedName.set(k, finish(v));
  }

  return { byStudentId, byNormalizedName };
}

export function lookupStudentAcademicRisk(
  index: RosterRiskIndex,
  student: { studentId?: string | null; name: string },
): StudentAcademicRiskBadge | null {
  const sid = String(student.studentId || '').trim();
  if (sid) {
    const hit = index.byStudentId.get(sid);
    if (hit?.isAcademicFocus) return hit;
  }
  const norm = normalizeName(student.name);
  if (norm) {
    const hit = index.byNormalizedName.get(norm);
    if (hit?.isAcademicFocus) return hit;
  }
  return null;
}
