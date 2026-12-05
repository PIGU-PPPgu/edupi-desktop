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
  _id?: string;
  studentId?: string;
  name?: string;
  no?: number;
  status: WslhAttendanceStatus;
  remark?: string;
  submitted?: boolean;
  attendanceRecordId?: string;
}

export interface WslhBehaviorRule {
  key: string;
  ruleKey?: string;
  label: string;
  category?: string;
  direction: WslhBehaviorDirection;
  defaultPoints: number;
  isBuiltin?: boolean;
}

export interface WslhBehaviorStudentSnapshot {
  studentId: string;
  name: string;
  no?: number | null;
}

export interface WslhBehaviorRecord {
  _id: string;
  id?: string;
  recordId?: string;
  studentId?: string;
  studentIds?: string[];
  studentName?: string;
  studentNames?: string[];
  studentSnapshots?: WslhBehaviorStudentSnapshot[];
  behaviorKey: string;
  behaviorLabel: string;
  points: number;
  fact?: string;
  occurredAt: string;
  createdAt?: string;
  status?: 'active' | 'voided';
  version?: number;
}

export interface WslhBehaviorStudentStat {
  studentId: string;
  studentName: string;
  studentNo?: number | null;
  points: number;
  positivePoints?: number;
  negativePoints?: number;
  recordCount?: number;
  count?: number;
}

export interface WslhBehaviorSummary {
  totalPoints?: number;
  positivePoints?: number;
  negativePoints?: number;
  recordCount?: number;
  totalRecords?: number;
  totalPositive?: number;
  totalNegative?: number;
  studentStats?: WslhBehaviorStudentStat[];
  studentTotals?: WslhBehaviorStudentStat[];
  students?: WslhBehaviorStudentStat[];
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
  parseProvider: { id: string; name?: string; label?: string; model?: string } | null;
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
  month?: number;
  type?: string;
  title: string;
  date: string;
  endDate?: string;
  location?: string;
  description?: string;
  done?: boolean;
  category?: string;
  notes?: string;
  desc?: string;
}

export interface WslhStudentProfileSummary {
  riskCount?: number;
  activeRisks?: number;
  followupCount?: number;
  openFollowups?: number;
  careCount?: number;
  openCareCount?: number;
  taskTotal?: number;
  taskPending?: number;
  attendanceIssues?: number;
  momentCount?: number;
  behaviorPoints?: number;
  behaviorRecordCount?: number;
  positiveBehaviorCount?: number;
  negativeBehaviorCount?: number;
}

export interface WslhPeAttendanceSummary {
  totalSessions?: number;
  validCount?: number;
  rate?: number;
  present?: number;
  menstrual?: number;
  leave?: number;
  absent?: number;
}

export interface WslhStudentProfileBundle {
  student?: WslhStudent;
  organizationArchive?: unknown;
  // Exact flat fields returned by Headteacher-helper apiCore students.profile
  summary?: WslhStudentProfileSummary;
  behaviorRecords?: WslhBehaviorRecord[];
  attendanceRecords?: { date: string; slot?: string; status: string; remark?: string }[];
  peAttendanceRecords?: { date: string; slot?: string; status: string; remark?: string }[];
  peAttendanceSummary?: WslhPeAttendanceSummary;
  taskRecords?: { taskId: string; studentId: string; status: string }[];
  careRecords?: unknown[];
  risks?: WslhRiskItem[];
  followups?: WslhFollowUp[];
  moments?: WslhMoment[];
  praises?: { _id?: string; fact: string; category?: string; occurredAt?: string }[];
  // Optional nested compatibility fields (if future aggregator returns them)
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
    | 'notice_task'
    | 'praise'
    | 'duty_verify'
    | 'seat_swap';
  title: string;
  summary: string;
  className?: string;
  classId?: string;
  payload: Record<string, unknown>;
}

// === Tier 1 Native Homeroom Modules (Build 10) ===

export interface WslhSeatingPlanRecord {
  _id?: string;
  id?: string;
  title?: string;
  layout?: { rows?: number; cols?: number; aisleAfterCols?: number[] };
  assignments?: { studentId: string; seatNo: number }[];
  status?: 'draft' | 'applied';
  updatedAt?: string;
}

export interface WslhSeatingContext {
  students: WslhStudent[];
  plans?: WslhSeatingPlanRecord[];
  latestGrade?: { title?: string; averageScore?: number } | null;
}

export interface WslhDutyMember {
  studentId?: string;
  _id?: string;
  name: string;
  no?: number;
  task?: string;
  role?: string;
}

export interface WslhDutyToday {
  configured: boolean;
  date?: string;
  dutyMode?: 'individual' | 'group' | 'smart' | string;
  todayGroup?: {
    id?: string;
    name?: string;
    leaderName?: string;
    members?: WslhDutyMember[];
  } | null;
  todayDuty?: {
    date?: string;
    groupName?: string;
    groupId?: string;
    assignments?: { task?: string; studentId?: string; studentName?: string; name?: string }[];
    members?: WslhDutyMember[];
    students?: WslhDutyMember[];
    tasks?: string[];
  } | null;
  todayLog?: {
    _id?: string;
    date?: string;
    result?: 'qualified' | 'rework' | string;
    note?: string;
    completedAt?: string;
  } | null;
}

export interface WslhDutyScheduleItem {
  date: string;
  weekday?: string;
  groupName?: string;
  groupId?: string;
  members?: WslhDutyMember[];
  assignments?: { task?: string; studentId?: string; studentName?: string; name?: string }[];
  completed?: boolean;
  result?: string;
}

export interface WslhDutyScheduleResult {
  configured: boolean;
  weeks?: number;
  startDate?: string;
  endDate?: string;
  schedule: WslhDutyScheduleItem[];
}

export type WslhPeStatus = 'present' | 'menstrual' | 'leave' | 'absent';

export interface WslhPeSessionSummary {
  date: string;
  sessionLabel?: string;
  total: number;
  count: number;
  presentCount: number;
  statusCounts?: Record<string, number>;
}

export interface WslhPeSemesterStat {
  threshold?: number;
  totalSessions?: number;
  classRate?: number;
  warningCount?: number;
  students?: {
    studentId: string;
    studentName: string;
    no?: number;
    validCount: number;
    totalSessions: number;
    rate: number;
    absent?: number;
    leave?: number;
    menstrual?: number;
    warning?: boolean;
  }[];
}

export type WslhPraiseCategory =
  | 'learning_progress'
  | 'responsibility'
  | 'peer_help'
  | 'labor'
  | 'sports'
  | 'arts'
  | 'class_contribution';

export interface WslhPraiseRecord {
  _id: string;
  recordId?: string;
  studentIds?: string[];
  studentSnapshots?: WslhBehaviorStudentSnapshot[];
  studentNames?: string[];
  category: WslhPraiseCategory | string;
  fact: string;
  occurredAt: string;
  createdAt?: string;
  status?: 'active' | 'voided';
  version?: number;
}

export interface WslhPraiseStats {
  totalCount?: number;
  studentCount?: number;
  categoryCounts?: Record<string, number>;
  topStudents?: { studentId: string; studentName: string; count: number }[];
}

export interface WslhGradeStudentRow {
  studentId?: string;
  studentName?: string;
  name?: string;
  no?: number;
  total?: number;
  totalScore?: number;
  rank?: number;
  classRank?: number;
  scores?: Record<string, number>;
}

export interface WslhGradeImport {
  _id?: string;
  id?: string;
  importId?: string;
  title?: string;
  examName?: string;
  examDate?: string;
  date?: string;
  createdAt?: string;
  subjects?: string[];
  fullMarks?: Record<string, number>;
  studentCount?: number;
  averageTotal?: number;
  maxTotal?: number;
  minTotal?: number;
  passRate?: number;
  excellentRate?: number;
  rows?: WslhGradeStudentRow[];
  students?: WslhGradeStudentRow[];
  records?: WslhGradeStudentRow[];
}

export interface WslhShopOverview {
  activeProducts?: number;
  soldOutProducts?: number;
  lowStockProducts?: number;
  stockUnits?: number;
  pendingOrders?: number;
  deliveredOrders?: number;
  cancelledOrders?: number;
  totalPointsSpent?: number;
}

export interface WslhShopProduct {
  productId?: string;
  _id?: string;
  id?: string;
  name: string;
  description?: string;
  points: number;
  stock: number;
  active?: boolean;
  deliveredCount?: number;
}

export interface WslhShopOrder {
  orderId?: string;
  _id?: string;
  id?: string;
  studentId?: string;
  studentName?: string;
  productId?: string;
  productName?: string;
  points: number;
  status: 'pending' | 'delivered' | 'cancelled' | string;
  createdAt?: number | string;
  updatedAt?: number | string;
}

export interface WslhScanStudent {
  studentId: string;
  name: string;
  no?: number;
  points?: number;
  studentCode?: string;
}

export interface WslhClassTimetableEntry {
  dayOfWeek: number;
  lessonNo: number;
  subject: string;
  teacherName?: string;
  room?: string;
}

export interface WslhClassTimetable {
  _id?: string;
  title?: string;
  lessonCount?: number;
  entries?: WslhClassTimetableEntry[];
  periodTimes?: { lessonNo: number; startTime?: string; endTime?: string }[];
  updatedAt?: string;
}

// === L4 Proactive Heartbeat & Mobile Reminders ===

export interface WslhHeartbeatItem {
  _id: string;
  classId?: string;
  date?: string;
  type: string;
  severity?: 'high' | 'medium' | 'low' | string;
  tone?: 'high' | 'medium' | 'calm' | string;
  title: string;
  desc: string;
  count?: number;
  targetType?: string;
  targetId?: string;
  studentId?: string;
  studentName?: string;
  status?: 'active' | 'resolved' | 'dismissed' | string;
}

export interface WslhMobileReminderItem {
  _id: string;
  id?: string;
  type?: string;
  severity?: string;
  title: string;
  desc?: string;
  body?: string;
  studentId?: string;
  studentName?: string;
  status?: string;
  createdAt?: string | number;
}

// === Build 12: Native Growth Reports & Class Development Reports ===

export interface WslhGrowthReviewContent {
  summary: string;
  strengths: string[];
  nextSteps: string[];
}

export interface WslhGrowthReviewItem {
  studentId: string;
  studentName: string;
  studentNo?: number | null;
  pageIndex?: number;
  status: 'generated' | 'edited' | 'confirmed';
  revision: number;
  wasEdited: boolean;
  content: WslhGrowthReviewContent;
  originalEvaluation?: {
    summary?: string;
    strengths?: string[];
    nextSteps?: string[];
    dataBasis?: string[];
    source?: 'ai' | 'rules';
  };
  facts?: {
    completeness?: number;
    attendanceIssueCount?: number;
    dutyCount?: number;
  };
}

export interface WslhGrowthReportJob {
  jobId: string;
  classId?: string;
  className?: string;
  title: string;
  termId?: string;
  status: 'queued' | 'snapshotting' | 'reviewing' | 'rendering' | 'ready' | 'failed' | string;
  studentCount?: number;
  reviewedCount?: number;
  modifiedCount?: number;
  confirmedCount?: number;
  sentCount?: number;
  progress?: number;
  error?: string;
  createdAt?: number | string;
  updatedAt?: number | string;
}

export interface WslhClassReportItem {
  reportId: string;
  classId?: string;
  title: string;
  examTitle?: string;
  reportType?: 'single' | 'compare' | string;
  status: 'pending' | 'processing' | 'ready' | 'failed' | string;
  reportText?: string;
  error?: string;
  createdAt?: number | string;
  updatedAt?: number | string;
}

export interface WslhGrowthPreflightStudent {
  studentId: string;
  studentName: string;
  studentNo?: string | number;
  completeness: number;
  level: 'complete' | 'suggested' | 'sparse' | string;
  presentDimensions?: string[];
  missingDimensions?: string[];
  dimensionScores?: Record<string, number>;
  recordCount?: number;
  activeRiskCount?: number;
  openFollowupCount?: number;
}

export interface WslhGrowthPreflightResult {
  term?: { termId?: string; name?: string; label?: string };
  warningOnly?: boolean;
  summary: {
    total: number;
    complete: number;
    suggested: number;
    sparse: number;
  };
  students: WslhGrowthPreflightStudent[];
}

export interface WslhGrowthReportFileItem {
  studentId: string;
  studentName: string;
  studentNo?: string | number;
  pageIndex?: number;
  filename?: string;
  fileSize?: number;
  shareInvokeCount?: number;
  teacherConfirmedSentAt?: string | number | null;
}

export interface WslhGrowthDownloadResult {
  fileId?: string;
  url: string;
  filename?: string;
  pageCount?: number;
  fileSize?: number;
  fileHash?: string;
}

export type WslhTimelineFilter =
  | 'all'
  | 'positive'
  | 'attendance_participation'
  | 'class_participation'
  | 'risk_support';

export interface WslhStudentTimelineItem {
  id?: string;
  _id?: string;
  category?: string;
  type?: string;
  kind?: string;
  title?: string;
  summary?: string;
  content?: string;
  detail?: string;
  date?: string;
  occurredAt?: string | number;
  createdAt?: string | number;
  scoreDelta?: number;
  tags?: string[];
}

export interface WslhStudentTimelineResponse {
  student?: { studentId?: string; name?: string };
  term?: { termId?: string; name?: string; label?: string };
  total?: number;
  items: WslhStudentTimelineItem[];
  nextCursor?: string | null;
  hasMore?: boolean;
}
