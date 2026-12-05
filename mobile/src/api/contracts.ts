import type {
  MobileCalendarItem,
  MobileDashboardPayload,
  MobileStudent,
  MobileTask,
  MobileTimetableItem,
} from './types';

export const MOBILE_DASHBOARD_CONTRACT = {
  contract_id: 'edupi-mobile-dashboard-v1',
  contract_version: '1.0',
  schema_hash: 'sha256:454a9b7b092faffd480b5e4c8380553279fe5d7102e9ca4b44cf9d599cd282d8',
} as const;

export class EduPiApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 500) {
    super(message);
    this.name = 'EduPiApiError';
    this.code = code;
    this.status = status;
  }
}

interface RawMobileDashboardResponse {
  ok?: unknown;
  operation?: unknown;
  external_send?: unknown;
  contract?: {
    contract_id?: unknown;
    contract_version?: unknown;
    schema_hash?: unknown;
  } | null;
  payload?: {
    workspace_id?: unknown;
    students?: unknown;
    tasks?: unknown;
    calendar?: unknown;
    timetable?: unknown;
    external_send?: unknown;
  } | null;
}

export function assertMobileDashboardResponse(
  raw: unknown,
  expectedWorkspaceId: string,
): MobileDashboardPayload {
  if (!raw || typeof raw !== 'object') {
    throw new EduPiApiError('invalid_response', '工作台返回的数据格式无效。', 502);
  }
  const res = raw as RawMobileDashboardResponse;
  const contract = res.contract;
  const payload = res.payload;

  if (
    res.ok !== true ||
    res.operation !== 'mobile-dashboard' ||
    res.external_send !== false ||
    !contract ||
    contract.contract_id !== MOBILE_DASHBOARD_CONTRACT.contract_id ||
    contract.contract_version !== MOBILE_DASHBOARD_CONTRACT.contract_version ||
    contract.schema_hash !== MOBILE_DASHBOARD_CONTRACT.schema_hash
  ) {
    throw new EduPiApiError(
      'contract_mismatch',
      '云端工作台契约版本不匹配，请刷新或升级客户端。',
      502,
    );
  }

  if (
    !payload ||
    payload.workspace_id !== expectedWorkspaceId ||
    payload.external_send === true ||
    !Array.isArray(payload.students) ||
    !Array.isArray(payload.tasks) ||
    !Array.isArray(payload.calendar) ||
    !Array.isArray(payload.timetable)
  ) {
    throw new EduPiApiError('invalid_response', '工作台数据结构不完整。', 502);
  }

  return {
    workspace_id: expectedWorkspaceId,
    students: payload.students as MobileStudent[],
    tasks: payload.tasks as MobileTask[],
    calendar: payload.calendar as MobileCalendarItem[],
    timetable: payload.timetable as MobileTimetableItem[],
  };
}
