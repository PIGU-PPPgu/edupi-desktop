export type WslhAttendanceStatus = 'present' | 'late' | 'leave' | 'absent';
export type WslhRiskLevel = 'observation' | 'important' | 'urgent';
export type WslhRiskStatus = 'active' | 'monitored' | 'closed';
export type WslhTaskType = 'notice' | 'collection';
export type WslhStudentTaskStatus = 'pending' | 'confirmed' | 'submitted';
export type WslhBehaviorDirection = 'positive' | 'negative';
export type WslhFollowUpMethod = 'phone' | 'wechat' | 'dingtalk' | 'meet';

export interface WslhSessionProfile {
  teacherName: string;
  className: string;
  classId: string;
  classIds: string[];
  role: string;
}

export interface WslhPublicSession {
  authenticated: boolean;
  profile: WslhSessionProfile | null;
}

export interface WslhLoginTicket {
  ticketId: string;
  secret: string;
  qrText: string;
  qrDataUrl?: string;
  expiresAt: number | string;
  launchUrl?: string;
  launchError?: string;
}

export interface WslhAuthClassOption {
  classId: string;
  className: string;
  classCode?: string;
  role?: string;
  isSubjectTeacher?: boolean;
}

export interface WslhSubjectMembership {
  id: string;
  classId: string;
  className?: string;
  subject?: string;
  status?: string;
}

export interface WslhOrganizationMembership {
  organizationId: string;
  organizationName?: string;
  role?: string;
  roles?: string[];
  status?: string;
}

export interface WslhAuthContext {
  isRegistered?: boolean;
  openid: string;
  teacherId: string;
  teacherName: string;
  className?: string;
  classCode?: string;
  role: string;
  classIds: string[];
  classes?: WslhAuthClassOption[];
  classId: string;
  schoolName?: string;
  schoolCode?: string;
  schoolVerified?: boolean;
  subjectMemberships?: WslhSubjectMembership[];
  organizations?: WslhOrganizationMembership[];
  organizationWorkspaces?: {
    organizationId: string;
    organizationName?: string;
    hasPsychologyWorkspace?: boolean;
  }[];
  permissions: {
    canReadClass: boolean;
    canWriteTask: boolean;
    canWriteRisk: boolean;
    canWriteAttendance: boolean;
    canManageClass?: boolean;
    canManageOrganizations?: boolean;
  };
}

export interface WslhDashboardStats {
  unconfirmedNotices: number;
  unsubmittedCollections: number;
  absentToday: number;
  openFollowups: number;
  greeting: string;
}

export interface WslhStudent {
  _id: string;
  id?: string;
  name: string;
  no: number;
  seatNo?: number;
  studentNo?: string;
  gender?: string;
  tags: string[];
  parentName?: string;
  parentPhone?: string;
  parentName2?: string;
  parentPhone2?: string;
  classId?: string;
}

export interface WslhAttendanceEntry {
  studentId: string;
  name?: string;
  no?: number;
  status: WslhAttendanceStatus;
  remark?: string;
}

export interface WslhBehaviorRule {
  ruleKey: string;
  key?: string;
  label: string;
  category?: string;
  direction: WslhBehaviorDirection;
  defaultPoints: number;
  isBuiltin?: boolean;
}

export interface WslhBehaviorRecord {
  _id: string;
  id?: string;
  studentId?: string;
  studentIds?: string[];
  studentName?: string;
  studentNames?: string[];
  behaviorKey: string;
  behaviorLabel: string;
  points: number;
  fact?: string;
  occurredAt: string;
  createdAt?: string;
  status?: 'active' | 'voided';
  version?: number;
}

export interface WslhBehaviorSummary {
  totalRecords?: number;
  totalPositive?: number;
  totalNegative?: number;
  studentTotals?: {
    studentId: string;
    studentName: string;
    points: number;
    positivePoints?: number;
    negativePoints?: number;
    count?: number;
  }[];
  students?: {
    studentId: string;
    studentName: string;
    points: number;
    count?: number;
  }[];
}

export interface WslhMoment {
  _id: string;
  id?: string | number;
  author?: string;
  role?: string;
  time?: string;
  createdAt?: string;
  content: string;
  images: string[];
  tag: string;
  studentId?: string;
  studentName?: string;
  rating?: string;
}

export interface WslhRecordingItem {
  id: string;
  version: number;
  title: string;
  category?: string;
  tags: string[];
  recordedAt: string;
  createdAt?: string;
  updatedAt?: string;
  participants: string[];
  students: { id: string; name: string }[];
  durationMs: number;
  size: number;
  format: string;
  parse: {
    status: 'idle' | 'pending' | 'processing' | 'succeeded' | 'failed' | string;
    transcript?: string;
    error?: string;
  };
}

export interface WslhRecordingCapability {
  canParse: boolean;
  serviceAvailable: boolean;
  parseProvider: { id: string; label?: string } | null;
  membershipStatus: string;
}

export interface WslhHomeworkStatusOption {
  key: string;
  label: string;
  color?: string;
  bg?: string;
  icon?: string;
  behaviorPoints?: number;
}

export interface WslhHomeworkRecord {
  _id: string;
  classId: string;
  title: string;
  subject: string;
  date: string;
  deadline?: string;
  statusOptions?: WslhHomeworkStatusOption[];
  defaultStatus?: string;
  statusMap: Record<string, string>;
  remarkMap?: Record<string, string>;
  summary?: Record<string, number>;
  totalCount?: number;
  status?: 'active' | 'voided';
  version?: number;
  updatedAt?: string;
}

export interface WslhHomeworkDetail {
  record: WslhHomeworkRecord;
  details: {
    _id: string;
    name: string;
    no?: number;
    status: string;
    remark?: string;
  }[];
}

export interface WslhHomeworkBehaviorPreview {
  version: number;
  signature: string;
  groups: { key: string; label: string; points: number; studentCount: number }[];
  studentCount: number;
  includeDefault: boolean;
  defaultCount: number;
  hasApplied: boolean;
  needsSync: boolean;
}

export interface WslhRiskRecord {
  id: string;
  _id?: string;
  type: 'system' | 'manual';
  action: string;
  content?: string;
  operator: string;
  time: string;
  attachments?: { type: 'image' | 'audio'; url: string; name?: string }[];
}

export interface WslhRiskItem {
  id: string;
  _id?: string;
  studentId: string;
  studentName: string;
  studentIds?: string[];
  studentNames?: string[];
  level: WslhRiskLevel;
  type: string;
  status: WslhRiskStatus;
  title: string;
  reason: string;
  lastUpdate?: string;
  createdAt?: string;
  updatedAt?: string;
  recordCount?: number;
  records?: WslhRiskRecord[];
}

export interface WslhFollowUp {
  _id: string;
  id?: string;
  studentId: string;
  studentName: string;
  reason: string;
  status: 'open' | 'closed';
  riskLevel?: string;
  priority?: 'low' | 'medium' | 'high';
  stage?: 'new' | 'contacting' | 'observing' | 'escalated' | 'resolved';
  createdAt?: string;
  updatedAt?: string;
  nextFollowupAt?: string;
  logs: { date?: string; method: WslhFollowUpMethod; note: string }[];
}

export interface WslhClassTask {
  _id: string;
  type: WslhTaskType;
  title: string;
  desc: string;
  createdAt?: string;
  deadline?: string;
  completedCount: number;
  totalCount: number;
  riskLevel?: string;
  status: 'active' | 'archived';
}

export interface WslhClassTaskDetail {
  task: WslhClassTask;
  details: {
    studentId: string;
    _id?: string;
    name: string;
    no?: number;
    status: WslhStudentTaskStatus;
    remindCount?: number;
  }[];
}

export interface WslhNoticeTemplate {
  id: string;
  title: string;
  content: string;
  category: string;
  updatedAt: number;
  version: number;
}

export interface WslhScheduleItem {
  id: string;
  _id?: string;
  title: string;
  date: string;
  endDate?: string;
  category?: string;
  notes?: string;
  desc?: string;
}

export interface WslhStudentProfileBundle {
  student?: WslhStudent;
  attendance?: {
    total?: number;
    present?: number;
    late?: number;
    leave?: number;
    absent?: number;
    records?: { date: string; slot?: string; status: string; remark?: string }[];
  };
  behavior?: {
    totalPoints?: number;
    positivePoints?: number;
    negativePoints?: number;
    records?: WslhBehaviorRecord[];
  };
  homework?: {
    total?: number;
    submitted?: number;
    missing?: number;
    records?: { title: string; subject?: string; date?: string; status: string }[];
  };
  risks?: WslhRiskItem[];
  followups?: WslhFollowUp[];
  moments?: WslhMoment[];
  praises?: { _id?: string; fact: string; category?: string; occurredAt?: string }[];
}

export interface WslhSecondaryFeature {
  id: string;
  route: string;
  label: string;
  subtitle: string;
  icon: string;
  params?: Record<string, string>;
}

export interface WslhSecondaryFeatureGroup {
  title: string;
  items: WslhSecondaryFeature[];
}

export interface WslhPendingAction {
  actionId: string;
  kind:
    | 'behavior_points'
    | 'quick_note'
    | 'followup'
    | 'risk_record'
    | 'notice_task';
  title: string;
  summary: string;
  className?: string;
  classId?: string;
  payload: Record<string, unknown>;
}
