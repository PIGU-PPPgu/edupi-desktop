export interface WorkspaceRecord {
  id: string;
  mode: 'local' | 'cloud' | string;
  owner_account_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface StudentTrajectoryItem {
  date?: string | null;
  note?: string | null;
  score?: number | null;
  event?: string | null;
}

export interface StudentParentNote {
  date?: string | null;
  note?: string | null;
}

export interface StudentProfileData {
  traits?: string[];
  trajectory?: StudentTrajectoryItem[];
  parent_notes?: StudentParentNote[];
}

export interface MobileStudent {
  student_id: string;
  name: string;
  class_name: string | null;
  profile: StudentProfileData | null;
  revision: number;
}

export type TaskStage = 'todo' | 'progress' | 'review' | 'done';

export interface MobileTask {
  task_id: string;
  title: string;
  due_date: string | null;
  note: string | null;
  stage: TaskStage | string;
  status: string;
  revision: number;
  updated_at: string;
}

export interface MobileCalendarItem {
  id: string;
  event_id?: string | null;
  date: string | null;
  end_date: string | null;
  name: string;
  notes: string | null;
  type: string | null;
}

export interface MobileTimetableItem {
  id: string;
  slot_id?: string | null;
  day_of_week: number | null;
  period: number | null;
  subject: string | null;
  class_name: string | null;
  notes: string | null;
}

export interface MobileDashboardPayload {
  workspace_id: string;
  students: MobileStudent[];
  tasks: MobileTask[];
  calendar: MobileCalendarItem[];
  timetable: MobileTimetableItem[];
}

export interface StudentEventHistoryEntry {
  revision?: number;
  updated_at?: string;
  summary?: string;
  topic?: string | null;
  observed_on?: string | null;
}

export interface StudentEventRecord {
  id: string;
  kind: 'learning' | 'interaction' | string;
  student_ids: string[];
  student_labels: string[];
  class_name: string | null;
  canonical_topic: string | null;
  topic: string | null;
  summary: string;
  observed_on: string | null;
  recorded_at: string;
  updated_at: string;
  revision: number;
  source?: Record<string, unknown>;
  history: StudentEventHistoryEntry[];
  history_count: number;
}

export interface ResourceItem {
  id: string;
  title: string;
  detail: string | null;
}

export interface MaterialRecord {
  material_id: string;
  title: string;
  kind: string | null;
  subject: string | null;
  class_id: string | null;
  relative_path: string | null;
  storage_object_key: string | null;
  material?: Record<string, unknown> | null;
  intake_state: string;
  metadata_revision: number;
  metadata_history_count: number;
  updated_at: string;
}

export interface MaterialVersionEntry {
  version_id: string;
  material_id: string;
  revision: number;
  before_values: Record<string, unknown>;
  after_values: Record<string, unknown>;
  changed_fields: string[];
  changed_at: string;
  source_kind: string;
}

export interface MemoryRecord {
  memory_id: string;
  category: string;
  content: string;
  state: string;
  revision: number;
  updated_at: string;
}

export type FactStatus = 'candidate' | 'accepted' | 'rejected' | 'held' | 'superseded' | 'deleted';

export interface EducationFactRecord {
  fact_id: string;
  entity_id: string;
  fact_kind: string;
  predicate: string;
  value: string;
  subject_ref: string | null;
  topic_ref: string | null;
  status: FactStatus | string;
  deleted_previous_status?: string | null;
  revision: number;
  updated_at?: string;
  deleted_at?: string | null;
}

export type ClassroomDomain = 'grades' | 'seating' | 'duty';

export interface ClassroomObjectSummary {
  id: string;
  domain: ClassroomDomain;
  title: string;
  class_name: string;
  revision: number;
  updated_at: string;
  date: string | null;
  mode: string | null;
  task_id: string | null;
}

export interface ClassroomObjectDetail {
  id: string;
  domain: ClassroomDomain;
  revision: number;
  created_at: string;
  updated_at: string;
  input: Record<string, unknown>;
  result: Record<string, unknown>;
  issues: unknown[];
  versions: unknown[];
  task_id: string | null;
  publication: Record<string, unknown> | null;
}
