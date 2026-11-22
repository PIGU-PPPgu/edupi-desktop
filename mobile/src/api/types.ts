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
