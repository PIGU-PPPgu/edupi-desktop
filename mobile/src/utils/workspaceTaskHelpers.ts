// M110: Pure helpers for Workspace Task Search, Time-Focus Filtering & Batch Selection
// (zero React Native imports so Node unit tests can run directly)

export type TaskTimeFocus = 'all' | 'today' | 'week' | 'overdue';

export interface WorkspaceTaskLike {
  task_id: string;
  title: string;
  note?: string | null;
  stage: string;
  due_date?: string | null;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function addDaysIso(todayIso: string, deltaDays: number): string {
  const base = new Date(`${todayIso}T12:00:00+08:00`);
  if (Number.isNaN(base.getTime())) return todayIso;
  base.setDate(base.getDate() + deltaDays);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const d = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * M142: Compute batch-deferred due date for workspace tasks.
 * - 'tomorrow': pushes overdue/today/undated tasks to today + 1 day; future tasks shift +1 day.
 * - 'next_monday': schedules onto the upcoming Monday strictly after todayIso.
 */
export function computeDeferredDueDate(
  dueDate: string | null | undefined,
  todayIso: string,
  mode: 'tomorrow' | 'next_monday',
): string {
  if (mode === 'next_monday') {
    const base = new Date(`${todayIso}T12:00:00+08:00`);
    if (Number.isNaN(base.getTime())) return todayIso;
    const dow = base.getDay(); // 0=Sun, 1=Mon, ..., 6=Sat
    const daysUntilNextMonday = dow === 0 ? 1 : 8 - dow;
    return addDaysIso(todayIso, daysUntilNextMonday);
  }
  const cleanDue = (dueDate || '').trim();
  const base = ISO_DATE_RE.test(cleanDue) && cleanDue > todayIso ? cleanDue : todayIso;
  return addDaysIso(base, 1);
}

export function countTaskTimeBuckets(
  tasks: readonly WorkspaceTaskLike[],
  todayIso: string,
): { overdue: number; today: number; week: number } {
  const weekEndIso = addDaysIso(todayIso, 6);
  let overdue = 0;
  let today = 0;
  let week = 0;
  for (const t of tasks) {
    if (t.stage === 'done') continue;
    const due = (t.due_date || '').trim();
    if (!ISO_DATE_RE.test(due)) continue;
    if (due < todayIso) {
      overdue += 1;
    } else if (due === todayIso) {
      today += 1;
      week += 1;
    } else if (due <= weekEndIso) {
      week += 1;
    }
  }
  return { overdue, today, week };
}

export function filterWorkspaceTasks<T extends WorkspaceTaskLike>(
  tasks: readonly T[],
  opts: {
    stage: string;
    timeFocus: TaskTimeFocus;
    search: string;
    todayIso: string;
  },
): T[] {
  const weekEndIso = addDaysIso(opts.todayIso, 6);
  const q = opts.search.trim().toLowerCase();

  return tasks.filter((task) => {
    if (opts.stage !== 'all' && task.stage !== opts.stage) return false;

    if (opts.timeFocus !== 'all') {
      if (task.stage === 'done') return false;
      const due = (task.due_date || '').trim();
      if (!ISO_DATE_RE.test(due)) return false;
      if (opts.timeFocus === 'overdue' && !(due < opts.todayIso)) return false;
      if (opts.timeFocus === 'today' && due !== opts.todayIso) return false;
      if (opts.timeFocus === 'week' && !(due >= opts.todayIso && due <= weekEndIso)) return false;
    }

    if (q) {
      const hitTitle = task.title.toLowerCase().includes(q);
      const hitNote = (task.note || '').toLowerCase().includes(q);
      if (!hitTitle && !hitNote) return false;
    }
    return true;
  });
}
