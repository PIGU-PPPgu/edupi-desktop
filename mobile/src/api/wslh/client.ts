import type {
  WslhAttendanceEntry,
  WslhAttendanceStatus,
  WslhAuthContext,
  WslhBehaviorRecord,
  WslhBehaviorRule,
  WslhBehaviorSummary,
  WslhClassReportItem,
  WslhClassTask,
  WslhClassTaskDetail,
  WslhClassTimetable,
  WslhDashboardStats,
  WslhDutyScheduleResult,
  WslhDutyToday,
  WslhFollowUp,
  WslhFollowUpMethod,
  WslhGradeImport,
  WslhGrowthDownloadResult,
  WslhGrowthPreflightResult,
  WslhGrowthReportFileItem,
  WslhGrowthReportJob,
  WslhGrowthReviewContent,
  WslhGrowthReviewItem,
  WslhHeartbeatItem,
  WslhHomeworkBehaviorPreview,
  WslhHomeworkDetail,
  WslhHomeworkRecord,
  WslhLoginTicket,
  WslhMobileReminderItem,
  WslhMoment,
  WslhNoticeTemplate,
  WslhPeSemesterStat,
  WslhPeSessionSummary,
  WslhPeStatus,
  WslhPraiseCategory,
  WslhPraiseRecord,
  WslhPraiseStats,
  WslhPublicSession,
  WslhRecordingCapability,
  WslhRecordingItem,
  WslhRiskItem,
  WslhRiskLevel,
  WslhRiskStatus,
  WslhScanStudent,
  WslhScheduleItem,
  WslhSeatingContext,
  WslhShopOrder,
  WslhShopOverview,
  WslhShopProduct,
  WslhStudent,
  WslhStudentProfileBundle,
  WslhStudentTaskStatus,
  WslhStudentTimelineResponse,
  WslhTaskType,
  WslhTimelineFilter,
} from './types';

export const WSLH_BASE_URL = (
  process.env.EXPO_PUBLIC_WSLH_BASE_URL?.trim() || 'https://intellhelper.intelliclass.online'
).replace(/\/+$/u, '');

export class WslhApiError extends Error {
  code: string;
  status: number;
  data?: unknown;

  constructor(code: string, message: string, status = 500, data?: unknown) {
    super(message);
    this.name = 'WslhApiError';
    this.code = code;
    this.status = status;
    this.data = data;
  }
}

interface WslhAuthBridge {
  getToken: () => string | null;
  onTokenRotated: (token: string, expiresAt: number, session?: WslhPublicSession) => Promise<void>;
  onUnauthorized: () => void;
}

let authBridge: WslhAuthBridge = {
  getToken: () => null,
  onTokenRotated: async () => {},
  onUnauthorized: () => {},
};

export function configureWslhAuthBridge(next: WslhAuthBridge): void {
  authBridge = next;
}

export function makeWslhRequestToken(prefix = 'edupi'): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64);
}

export function stripBase64(input: string): string {
  return String(input || '')
    .replace(/^data:[^,]+,/u, '')
    .replace(/\s+/gu, '');
}

function normalizeImageUploadFile(
  file: { name: string; type: string; dataBase64: string },
  fallbackPrefix: string,
  idx: number,
): { name: string; type: string; dataBase64: string } {
  const rawType = String(file.type || '').trim().toLowerCase();
  const isPng = rawType === 'image/png' || /\.png$/iu.test(file.name || '');
  const isWebp = rawType === 'image/webp' || /\.webp$/iu.test(file.name || '');
  const mime = isPng ? 'image/png' : isWebp ? 'image/webp' : 'image/jpeg';
  const ext = isPng ? 'png' : isWebp ? 'webp' : 'jpg';
  const baseName = String(file.name || `${fallbackPrefix}_${Date.now()}_${idx}`)
    .replace(/\.[^.]+$/u, '')
    .replace(/[^A-Za-z0-9_\u4e00-\u9fa5-]/gu, '_')
    .slice(0, 48) || `${fallbackPrefix}_${idx}`;
  return {
    name: `${baseName}.${ext}`,
    type: mime,
    dataBase64: stripBase64(file.dataBase64),
  };
}

interface RawEnvelope<T = unknown> {
  ok?: boolean;
  code?: string;
  message?: string;
  data?: T;
  sessionToken?: string;
  sessionExpiresAt?: number;
}

async function wslhRequest<T>(
  pathname: string,
  options: {
    method?: 'GET' | 'POST';
    body?: Record<string, unknown>;
    tokenOverride?: string | null;
    skipAuth?: boolean;
    timeoutMs?: number;
  } = {},
): Promise<RawEnvelope<T>> {
  const method = options.method || (options.body !== undefined ? 'POST' : 'GET');
  const token = options.skipAuth ? null : (options.tokenOverride ?? authBridge.getToken());
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Wslh-Client': 'edupi-ios',
  };
  if (method === 'POST') {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 25_000);
  let res: Response;
  try {
    res = await fetch(`${WSLH_BASE_URL}${pathname}`, {
      method,
      headers,
      credentials: 'omit',
      ...(method === 'POST' ? { body: JSON.stringify(options.body ?? {}) } : {}),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timeout);
    if (err instanceof Error && err.name === 'AbortError') {
      throw new WslhApiError('TIMEOUT', '万事留痕服务响应超时，请稍后重试。', 408);
    }
    throw new WslhApiError('NETWORK_ERROR', '无法连接万事留痕网关，请检查网络。', 503);
  } finally {
    clearTimeout(timeout);
  }

  const text = await res.text();
  let parsed: RawEnvelope<T> | null = null;
  try {
    parsed = text ? (JSON.parse(text) as RawEnvelope<T>) : null;
  } catch {
    parsed = null;
  }

  if (res.status === 401 && !options.skipAuth && token) {
    authBridge.onUnauthorized();
  }

  if (!res.ok || parsed?.ok === false) {
    const code = parsed?.code || `HTTP_${res.status}`;
    const message =
      parsed?.message ||
      (res.status === 401
        ? '万事留痕会话已过期，请重新连接。'
        : res.status === 404
          ? '该接口尚未在万事留痕网关上线。'
          : '万事留痕请求失败，请稍后重试。');
    throw new WslhApiError(code, message, res.status, parsed?.data);
  }

  return parsed ?? { ok: true };
}

export async function callWslhCloudFunction<T>(
  name: 'authContext' | 'apiCore' | 'aiProxy',
  data: Record<string, unknown> = {},
  tokenOverride?: string | null,
): Promise<T> {
  const envelope = await wslhRequest<T>('/api/cloud-function', {
    method: 'POST',
    body: { name, data },
    tokenOverride,
  });

  if (
    typeof envelope.sessionToken === 'string' &&
    envelope.sessionToken.trim() &&
    typeof envelope.sessionExpiresAt === 'number'
  ) {
    await authBridge.onTokenRotated(envelope.sessionToken.trim(), envelope.sessionExpiresAt);
  }

  return envelope.data as T;
}

export async function callWslhCore<T>(
  action: string,
  params: Record<string, unknown> = {},
  tokenOverride?: string | null,
): Promise<T> {
  return callWslhCloudFunction<T>('apiCore', { ...params, action }, tokenOverride);
}

export const wslhApi = {
  // === Authentication & Session Lifecycle ===
  async createLoginTicket(): Promise<WslhLoginTicket> {
    const res = await wslhRequest<WslhLoginTicket>('/api/desktop/login-ticket', {
      method: 'POST',
      body: {},
      skipAuth: true,
    });
    return res.data as WslhLoginTicket;
  },

  async pollLoginTicket(
    ticketId: string,
    secret: string,
  ): Promise<{
    status: string;
    session?: WslhPublicSession;
    sessionToken?: string;
    sessionExpiresAt?: number;
  }> {
    const res = await wslhRequest<{
      status: string;
      session?: WslhPublicSession;
      sessionToken?: string;
      sessionExpiresAt?: number;
    }>('/api/desktop/login-ticket/status', {
      method: 'POST',
      body: { ticketId, secret },
      skipAuth: true,
    });
    return res.data || { status: 'pending' };
  },

  async requestAppleChallenge(): Promise<{ nonce: string; challengeToken: string }> {
    const res = await wslhRequest<{ nonce: string; challengeToken: string }>(
      '/api/mobile/apple/challenge',
      {
        method: 'POST',
        body: {},
        skipAuth: true,
      },
    );
    return res.data as { nonce: string; challengeToken: string };
  },

  async loginWithApple(
    identityToken: string,
    challengeToken: string,
  ): Promise<{
    session: WslhPublicSession;
    sessionToken: string;
    sessionExpiresAt: number;
  }> {
    const res = await wslhRequest<{
      session: WslhPublicSession;
      sessionToken: string;
      sessionExpiresAt: number;
    }>('/api/mobile/apple/login', {
      method: 'POST',
      body: { identityToken, challengeToken },
      skipAuth: true,
    });
    return res.data as {
      session: WslhPublicSession;
      sessionToken: string;
      sessionExpiresAt: number;
    };
  },

  async getSession(tokenOverride?: string | null): Promise<WslhPublicSession> {
    const res = await wslhRequest<WslhPublicSession>('/api/desktop/session', {
      method: 'GET',
      tokenOverride,
    });
    return res.data || { authenticated: false, profile: null };
  },

  async refreshSession(tokenOverride?: string | null): Promise<{
    session: WslhPublicSession;
    sessionToken: string;
    sessionExpiresAt: number;
  }> {
    const res = await wslhRequest<{
      session: WslhPublicSession;
      sessionToken: string;
      sessionExpiresAt: number;
    }>('/api/mobile/session/refresh', {
      method: 'POST',
      body: {},
      tokenOverride,
    });
    return res.data as {
      session: WslhPublicSession;
      sessionToken: string;
      sessionExpiresAt: number;
    };
  },

  async logout(tokenOverride?: string | null): Promise<void> {
    await wslhRequest('/api/desktop/logout', {
      method: 'POST',
      body: {},
      tokenOverride,
    });
  },

  async getAuthContext(tokenOverride?: string | null): Promise<WslhAuthContext> {
    return callWslhCloudFunction<WslhAuthContext>('authContext', {}, tokenOverride);
  },

  async selectClass(targetClassId: string): Promise<{
    selected: boolean;
    classId: string;
    className: string;
    classCode?: string;
  }> {
    return callWslhCore('profile.class.select', { targetClassId });
  },

  /**
   * Requests a 60s single-use WebView session handoff code (Gateway P0-2).
   * Never puts the long-lived Bearer sessionToken in a URL.
   */
  async requestWebViewTicket(
    targetRoute: string,
    params?: Record<string, string>,
  ): Promise<{ entryUrl: string; code?: string }> {
    const res = await wslhRequest<{ code?: string; entryUrl?: string }>(
      '/api/mobile/webview-ticket',
      {
        method: 'POST',
        body: { route: targetRoute, ...(params ? { params } : {}) },
      },
    );
    const data = res.data || {};
    if (data.entryUrl && /^https:\/\//i.test(data.entryUrl)) {
      return { entryUrl: data.entryUrl, code: data.code };
    }
    const qs = new URLSearchParams({
      code: String(data.code || ''),
      route: targetRoute,
      embed: 'edupi',
      ...(params || {}),
    });
    return {
      entryUrl: `${WSLH_BASE_URL}/api/mobile/webview-entry?${qs.toString()}`,
      code: data.code,
    };
  },

  // === Dashboard & Roster ===
  dashboard: {
    get: (classId?: string, date?: string) =>
      callWslhCore<WslhDashboardStats>('dashboard.get', {
        ...(classId ? { classId } : {}),
        ...(date ? { date } : {}),
      }),
  },

  students: {
    list: (classId?: string) =>
      callWslhCore<WslhStudent[]>('students.list', classId ? { classId } : {}),
    profile: (studentId: string, classId?: string) =>
      callWslhCore<WslhStudentProfileBundle>('students.profile', {
        studentId,
        ...(classId ? { classId } : {}),
      }),
    securePhone: (studentId: string, classId?: string) =>
      callWslhCore<{
        parentPhone?: string;
        parentPhone2?: string;
        parentName?: string;
        parentName2?: string;
      }>('students.securePhone', { studentId, ...(classId ? { classId } : {}) }),
    add: (params: {
      classId?: string;
      name: string;
      no: number;
      seatNo?: number;
      studentNo?: string;
      gender?: string;
      parentName?: string;
      parentPhone?: string;
      tags?: string[];
    }) =>
      callWslhCore<{ success: boolean; id: string; student: WslhStudent }>('students.add', params),
    update: (params: {
      classId?: string;
      studentId: string;
      name?: string;
      no?: number;
      seatNo?: number;
      studentNo?: string;
      gender?: string;
      parentName?: string;
      parentPhone?: string;
      tags?: string[];
    }) => callWslhCore<{ success: boolean }>('students.update', params),
    delete: (studentId: string, classId?: string) =>
      callWslhCore<{ success: boolean }>('students.delete', {
        studentId,
        ...(classId ? { classId } : {}),
      }),
  },

  // === Top 6 #1: Attendance ===
  attendance: {
    get: (params: { classId?: string; date: string; slot: 'am' | 'pm' }) =>
      callWslhCore<WslhAttendanceEntry[]>('attendance.get', params),
    submit: async (params: {
      classId?: string;
      date: string;
      slot: 'am' | 'pm';
      statusMap: Record<string, WslhAttendanceStatus>;
      remarkMap?: Record<string, string>;
    }) => {
      const first = await callWslhCore<{
        success: boolean;
        changed?: boolean;
        createdNew?: boolean;
        recordId?: string;
      }>('attendance.submit', params);
      // Headteacher-helper apiCore.upsertDailyAttendanceRecord diffs against a default
      // all-'present' baseline even when no attendance_records doc exists yet, so an
      // initial all-present submission with empty remarkMap returns changed:false without
      // inserting a record. Retry once with a benign check-in remark on the first student
      // (remarks are hidden on present students) so CloudBase persists the real document.
      if (first?.success !== false && first?.changed === false && !first?.recordId) {
        const firstStudentId = Object.keys(params.statusMap || {})[0];
        if (firstStudentId && !(params.remarkMap && params.remarkMap[firstStudentId])) {
          return callWslhCore<{
            success: boolean;
            changed?: boolean;
            createdNew?: boolean;
            recordId?: string;
          }>('attendance.submit', {
            ...params,
            remarkMap: { ...(params.remarkMap || {}), [firstStudentId]: '全员到齐' },
          });
        }
      }
      return first;
    },
    stats: (params: { classId?: string; startDate: string; endDate: string }) =>
      callWslhCore<unknown[]>('attendance.stats', params),
  },

  // === Top 6 #2: Behavior Points ===
  behavior: {
    rules: (classId?: string) =>
      callWslhCore<WslhBehaviorRule[]>('behavior.rules', classId ? { classId } : {}),
    list: (params: {
      classId?: string;
      studentId?: string;
      startDate?: string;
      endDate?: string;
      limit?: number;
    } = {}) => callWslhCore<WslhBehaviorRecord[]>('behavior.list', params),
    summary: (params: { classId?: string; startDate?: string; endDate?: string } = {}) =>
      callWslhCore<WslhBehaviorSummary>('behavior.summary', params),
    create: (params: {
      classId?: string;
      studentIds: string[];
      behaviorKey: string;
      behaviorLabel: string;
      points: number;
      fact?: string;
      occurredAt: string;
      includeInGrowthReport?: boolean;
      requestToken?: string;
    }) =>
      callWslhCore<WslhBehaviorRecord>('behavior.create', {
        ...params,
        requestToken: params.requestToken || makeWslhRequestToken('beh'),
      }),
    void: (params: {
      classId?: string;
      recordId: string;
      reason: string;
      expectedVersion?: number;
    }) => callWslhCore<WslhBehaviorRecord>('behavior.void', params),
  },

  // === Top 6 #3: Quick Notes / Moments & Native Recordings ===
  moments: {
    list: (classId?: string) =>
      callWslhCore<WslhMoment[]>('moments.list', classId ? { classId } : {}),
    add: (params: {
      classId?: string;
      content: string;
      images?: string[];
      tag?: string;
      studentId?: string;
      studentName?: string;
      requestToken?: string;
    }) =>
      callWslhCore<{ success: boolean; momentId?: string }>('moments.add', {
        ...params,
        requestToken: params.requestToken || makeWslhRequestToken('mom'),
      }),
    addDiscipline: (params: {
      classId?: string;
      studentId?: string;
      studentName?: string;
      content: string;
      images?: string[];
    }) => callWslhCore<{ success: boolean }>('moments.addDiscipline', params),
    addHygiene: (params: {
      classId?: string;
      rating: string;
      remark?: string;
      images?: string[];
    }) => callWslhCore<{ success: boolean }>('moments.addHygiene', params),
    delete: (momentId: string, classId?: string) =>
      callWslhCore<{ deleted: boolean }>('moment.delete', {
        momentId,
        ...(classId ? { classId } : {}),
      }),
  },

  uploads: {
    uploadMomentsPhotos: async (
      files: { name: string; type: string; dataBase64: string }[],
    ): Promise<{ fileIDs: string[] }> => {
      const normalized = files.map((f, idx) => normalizeImageUploadFile(f, 'moment', idx));
      const res = await wslhRequest<{ fileIDs: string[] }>('/api/desktop/upload-moments', {
        method: 'POST',
        body: { files: normalized },
        timeoutMs: 45_000,
      });
      return res.data || { fileIDs: [] };
    },
    uploadRiskEvidence: async (params: {
      kind: 'risk' | 'court';
      classId: string;
      targetId: string;
      files: { name: string; type: string; dataBase64: string }[];
    }): Promise<{ fileIDs: string[] }> => {
      const normalized = params.files.map((f, idx) => normalizeImageUploadFile(f, 'evidence', idx));
      const res = await wslhRequest<{ fileIDs: string[] }>('/api/mobile/evidence/upload', {
        method: 'POST',
        body: {
          kind: params.kind,
          classId: params.classId,
          targetId: params.targetId,
          files: normalized,
        },
        timeoutMs: 45_000,
      });
      return res.data || { fileIDs: [] };
    },
    getFileUrls: async (
      fileIDs: string[],
    ): Promise<{ fileID: string; url: string }[]> => {
      const res = await wslhRequest<{ urls: { fileID: string; url: string }[] }>(
        '/api/desktop/file-urls',
        {
          method: 'POST',
          body: { fileIDs },
        },
      );
      return res.data?.urls || [];
    },
  },

  recordings: {
    list: async (params?: {
      search?: string;
      category?: string;
      studentId?: string;
      cursor?: string;
    }): Promise<{
      items: WslhRecordingItem[];
      nextCursor?: string | null;
      capability?: WslhRecordingCapability;
    }> => {
      // mobileRecordingStore.js strictly validates top-level keys on /list
      const body: Record<string, unknown> = {};
      if (params?.search) body.search = params.search;
      if (params?.category) body.category = params.category;
      if (params?.studentId) body.studentId = params.studentId;
      if (params?.cursor) body.cursor = params.cursor;
      const res = await wslhRequest<{
        items?: WslhRecordingItem[];
        nextCursor?: string | null;
        canParse?: boolean;
        serviceAvailable?: boolean;
        parseProvider?: { id: string; name?: string; label?: string; model?: string } | null;
        membershipStatus?: string;
        capability?: WslhRecordingCapability;
      }>('/api/mobile/recordings/list', { method: 'POST', body });
      const raw = res.data || {};
      const capability: WslhRecordingCapability = raw.capability ?? {
        canParse: Boolean(raw.canParse),
        serviceAvailable: Boolean(raw.serviceAvailable),
        parseProvider: raw.parseProvider ?? null,
        membershipStatus: String(raw.membershipStatus || ''),
      };
      return {
        items: Array.isArray(raw.items) ? raw.items : [],
        nextCursor: raw.nextCursor ?? null,
        capability,
      };
    },
    upload: async (params: {
      requestId?: string;
      title: string;
      category?: string;
      tags?: string[];
      recordedAt: string;
      participants?: string[];
      studentIds?: string[];
      file: { name: string; type: string; dataBase64: string };
    }): Promise<{ item: WslhRecordingItem }> => {
      // mobileRecordingStore.js enforces strict key allowlist:
      // ['requestId','title','category','tags','recordedAt','participants','studentIds','file']
      // Never include durationMs — server parses m4a/mp3/wav container headers directly.
      const cleanTags = Array.from(
        new Set((params.tags || []).map((t) => t.trim()).filter(Boolean)),
      ).slice(0, 8);
      const cleanParticipants = Array.from(
        new Set((params.participants || []).map((p) => p.trim()).filter(Boolean)),
      ).slice(0, 20);
      const cleanStudentIds = Array.from(
        new Set((params.studentIds || []).map((s) => s.trim()).filter(Boolean)),
      ).slice(0, 20);
      const res = await wslhRequest<{ item: WslhRecordingItem }>(
        '/api/mobile/recordings/upload',
        {
          method: 'POST',
          body: {
            requestId: params.requestId || makeWslhRequestToken('rec'),
            title: params.title.trim().slice(0, 60),
            category: (params.category || '').trim().slice(0, 24),
            tags: cleanTags,
            recordedAt: params.recordedAt,
            participants: cleanParticipants,
            studentIds: cleanStudentIds,
            file: {
              name: params.file.name,
              type: params.file.type,
              dataBase64: stripBase64(params.file.dataBase64),
            },
          },
          timeoutMs: 60_000,
        },
      );
      return res.data as { item: WslhRecordingItem };
    },
    parse: async (id: string, version: number, consentProvider: string) => {
      const res = await wslhRequest<{ item?: WslhRecordingItem }>(
        '/api/mobile/recordings/parse',
        { method: 'POST', body: { id, version, consentProvider }, timeoutMs: 45_000 },
      );
      return res.data;
    },
    status: async (id: string): Promise<{ item?: WslhRecordingItem }> => {
      const res = await wslhRequest<{ item?: WslhRecordingItem }>(
        '/api/mobile/recordings/status',
        { method: 'POST', body: { id } },
      );
      return res.data || {};
    },
    delete: async (id: string, version: number) => {
      const res = await wslhRequest<{ deleted?: boolean }>('/api/mobile/recordings/delete', {
        method: 'POST',
        body: { id, version },
      });
      return res.data;
    },
    audioUrl: async (id: string): Promise<{ url: string }> => {
      const res = await wslhRequest<{ url: string }>('/api/mobile/recordings/url', {
        method: 'POST',
        body: { id },
      });
      return res.data || { url: '' };
    },
  },

  push: {
    register: async (
      token: string,
      classId?: string,
      tokenOverride?: string | null,
    ): Promise<{ registered?: boolean }> => {
      const res = await wslhRequest<{ registered?: boolean }>('/api/mobile/push/register', {
        method: 'POST',
        body: { token, ...(classId ? { classId } : {}) },
        tokenOverride,
      });
      return res.data || {};
    },
    unregister: async (token?: string, tokenOverride?: string | null): Promise<void> => {
      await wslhRequest('/api/mobile/push/unregister', {
        method: 'POST',
        body: token ? { token } : {},
        tokenOverride,
      });
    },
    preference: async (): Promise<Record<string, unknown>> => {
      const res = await wslhRequest<Record<string, unknown>>('/api/mobile/push/preference', {
        method: 'GET',
      });
      return res.data || {};
    },
  },

  // === Top 6 #4: Homework ===
  homework: {
    list: (classId?: string, limit = 30) =>
      callWslhCore<WslhHomeworkRecord[]>('homework.list', {
        ...(classId ? { classId } : {}),
        limit,
      }),
    create: (params: {
      classId?: string;
      title: string;
      subject?: string;
      date: string;
      deadline?: string;
    }) => callWslhCore<{ recordId: string; record: WslhHomeworkRecord }>('homework.create', params),
    detail: (recordId: string, classId?: string) =>
      callWslhCore<WslhHomeworkDetail>('homework.detail', {
        recordId,
        ...(classId ? { classId } : {}),
      }),
    submit: (params: {
      classId?: string;
      recordId: string;
      statusMap: Record<string, string>;
      remarkMap?: Record<string, string>;
      expectedVersion?: number;
    }) =>
      callWslhCore<{ success: boolean; version: number; summary?: Record<string, number> }>(
        'homework.submit',
        params,
      ),
    behaviorPreview: (params: { classId: string; recordId: string; includeDefault?: boolean }) =>
      callWslhCore<WslhHomeworkBehaviorPreview>('homework.behavior.preview', params),
    behaviorApply: (params: {
      classId: string;
      recordId: string;
      expectedVersion: number;
      expectedSignature?: string;
      includeDefault?: boolean;
    }) =>
      callWslhCore<{ studentCount: number; applied: boolean; version: number }>(
        'homework.behavior.apply',
        params,
      ),
  },

  // === Top 6 #6: Risk Ledger, Follow-Ups, Class Tasks & Notice Templates ===
  risk: {
    stats: (classId?: string) =>
      callWslhCore<{ urgent: number; important: number; observation: number }>(
        'risk.stats',
        classId ? { classId } : {},
      ),
    list: (params: { classId?: string; filter?: string } = {}) =>
      callWslhCore<WslhRiskItem[]>('risk.list', params),
    detail: (riskId: string, classId?: string) =>
      callWslhCore<WslhRiskItem>('risk.detail', { riskId, ...(classId ? { classId } : {}) }),
    create: (params: {
      classId?: string;
      studentId: string;
      studentName: string;
      level: WslhRiskLevel;
      type: string;
      title: string;
      reason: string;
      requestToken?: string;
    }) =>
      callWslhCore<WslhRiskItem>('risk.create', {
        ...params,
        requestToken: params.requestToken || makeWslhRequestToken('risk'),
      }),
    addRecord: (params: {
      classId?: string;
      riskId: string;
      recordAction: string;
      content: string;
      type?: 'manual' | 'system';
      attachments?: { type: 'image' | 'audio'; url: string; name?: string }[];
    }) => callWslhCore<{ saved: boolean }>('risk.addRecord', params),
    updateStatus: (params: {
      classId?: string;
      riskId: string;
      status: WslhRiskStatus;
      note?: string;
      forceClose?: boolean;
    }) => callWslhCore<{ updated: boolean }>('risk.updateStatus', params),
  },

  followup: {
    list: (params: { classId?: string; status?: 'open' | 'closed' } = {}) =>
      callWslhCore<WslhFollowUp[]>('followup.list', params),
    create: (params: {
      classId?: string;
      studentId?: string;
      studentName: string;
      reason: string;
      priority?: 'low' | 'medium' | 'high';
      nextFollowupAt?: string;
    }) => callWslhCore<{ id: string; studentName: string }>('followup.create', params),
    update: (params: {
      classId?: string;
      followupId: string;
      note: string;
      method: WslhFollowUpMethod;
      close: boolean;
      requestToken?: string;
    }) =>
      callWslhCore<{ success: boolean }>('followup.update', {
        ...params,
        requestToken: params.requestToken || makeWslhRequestToken('fup'),
      }),
  },

  task: {
    list: (params: { classId?: string; filter?: string } = {}) =>
      callWslhCore<WslhClassTask[]>('task.list', params),
    create: (params: {
      classId?: string;
      type: WslhTaskType;
      title: string;
      desc: string;
      deadline?: string;
    }) => callWslhCore<{ taskId: string }>('task.create', params),
    detail: (taskId: string, classId?: string) =>
      callWslhCore<WslhClassTaskDetail>('task.detail', {
        taskId,
        ...(classId ? { classId } : {}),
      }),
    updateStatus: (params: {
      classId?: string;
      taskId: string;
      studentId: string;
      status: WslhStudentTaskStatus;
    }) => callWslhCore<{ success: boolean }>('task.updateStatus', params),
    batchUpdate: (params: {
      classId?: string;
      taskId: string;
      studentIds: string[];
      status: WslhStudentTaskStatus;
    }) => callWslhCore<{ success: boolean; count: number }>('task.batchUpdate', params),
    urge: (taskId: string, reason?: string, classId?: string) =>
      callWslhCore<{ urged: boolean }>('task.urge', {
        taskId,
        ...(reason ? { reason } : {}),
        ...(classId ? { classId } : {}),
      }),
  },

  notices: {
    list: async (): Promise<WslhNoticeTemplate[]> => {
      const res = await wslhRequest<{ items: WslhNoticeTemplate[] }>('/api/mobile/notices/list', {
        method: 'POST',
        body: {},
      });
      return res.data?.items || [];
    },
    save: async (params: {
      id?: string;
      version?: number;
      title: string;
      content: string;
      category?: string;
    }): Promise<WslhNoticeTemplate> => {
      const res = await wslhRequest<{ item?: WslhNoticeTemplate } | WslhNoticeTemplate>(
        '/api/mobile/notices/save',
        {
          method: 'POST',
          body: {
            ...(params.id ? { id: params.id } : {}),
            ...(typeof params.version === 'number' ? { version: params.version } : {}),
            title: params.title.trim().slice(0, 60),
            content: params.content,
            category: (params.category || '').trim().slice(0, 24),
          },
        },
      );
      const d = res.data as { item?: WslhNoticeTemplate } & WslhNoticeTemplate;
      return d?.item ?? d;
    },
    delete: async (id: string, version: number) => {
      await wslhRequest('/api/mobile/notices/delete', {
        method: 'POST',
        body: { id, version },
      });
    },
  },

  schedule: {
    list: (params: { classId?: string; month: number; year?: number }) =>
      callWslhCore<WslhScheduleItem[]>('schedule.list', params),
    addItem: (params: { classId?: string; item: Partial<WslhScheduleItem> }) =>
      callWslhCore<WslhScheduleItem>('schedule.addItem', params),
    deleteItem: (id: string, classId?: string) =>
      callWslhCore<{ success: boolean }>('schedule.deleteItem', {
        id,
        ...(classId ? { classId } : {}),
      }),
  },

  // === Tier 1 Native Homeroom Modules (Build 10) ===
  seating: {
    context: (classId?: string) =>
      callWslhCore<WslhSeatingContext>('seating.context', classId ? { classId } : {}),
    list: (classId?: string) =>
      callWslhCore<WslhStudent[]>('students.seating', classId ? { classId } : {}),
    swap: (params: { classId?: string; studentIdA: string; studentIdB: string }) =>
      callWslhCore<{
        success: boolean;
        seatA: number;
        seatB: number;
        nameA: string;
        nameB: string;
      }>('students.swapSeat', params),
  },

  duty: {
    getToday: (classId?: string) =>
      callWslhCore<WslhDutyToday>('duty.getToday', classId ? { classId } : {}),
    schedule: (params: { classId?: string; weeks?: 2 | 4; startDate?: string } = {}) =>
      callWslhCore<WslhDutyScheduleResult>('duty.schedule', params),
    markComplete: (params: {
      classId?: string;
      date?: string;
      groupId?: string;
      note?: string;
      result?: 'qualified' | 'rework';
    } = {}) =>
      callWslhCore<{ success: boolean; result: 'qualified' | 'rework'; reworkCount: number }>(
        'duty.markComplete',
        params,
      ),
    adjust: (params: {
      classId?: string;
      date: string;
      originalStudentId: string;
      substituteStudentId: string;
      reason?: string;
    }) => callWslhCore<{ success: boolean }>('duty.adjust', params),
    history: (classId?: string, limit = 15) =>
      callWslhCore<Record<string, unknown>[]>('duty.history', {
        ...(classId ? { classId } : {}),
        limit,
      }),
  },

  pe: {
    list: (params: { classId?: string; date?: string; sessionLabel?: string } = {}) =>
      callWslhCore<
        | { students?: number; sessions?: WslhPeSessionSummary[] }
        | { _id?: string; studentId?: string; status: WslhPeStatus; remark?: string }[]
      >('pe.list', params),
    submit: (params: {
      classId?: string;
      date: string;
      sessionLabel?: string;
      statusMap: Record<string, WslhPeStatus>;
      remarkMap?: Record<string, string>;
    }) =>
      callWslhCore<{
        success: boolean;
        submitted: number;
        warnings?: {
          studentId: string;
          studentName: string;
          validCount: number;
          totalSessions: number;
          rate: number;
        }[];
      }>('pe.submit', params),
    semesterStat: (params: { classId?: string; threshold?: number } = {}) =>
      callWslhCore<WslhPeSemesterStat>('pe.semesterStat', params),
  },

  praise: {
    list: (params: { classId?: string; studentId?: string; limit?: number } = {}) =>
      callWslhCore<WslhPraiseRecord[]>('praise.list', params),
    create: (params: {
      classId?: string;
      studentIds: string[];
      category: WslhPraiseCategory;
      fact: string;
      occurredAt: string;
      includeInGrowthReport?: boolean;
      requestToken?: string;
    }) =>
      callWslhCore<WslhPraiseRecord>('praise.create', {
        ...params,
        requestToken: params.requestToken || makeWslhRequestToken('prs'),
      }),
    stats: (classId?: string) =>
      callWslhCore<WslhPraiseStats>('praise.stats', classId ? { classId } : {}),
    void: (params: {
      classId?: string;
      recordId: string;
      reason: string;
      expectedVersion?: number;
    }) => callWslhCore<WslhPraiseRecord>('praise.void', params),
  },

  grades: {
    listImports: async (classId?: string): Promise<WslhGradeImport[]> => {
      const res = await callWslhCore<
        WslhGradeImport[] | { items?: WslhGradeImport[]; nextCursor?: string }
      >('gradeAnalysis.listImports', {
        ...(classId ? { classId } : {}),
        paginated: true,
        pageSize: 50,
      });
      if (Array.isArray(res)) return res;
      return Array.isArray(res?.items) ? res.items : [];
    },
  },

  shop: {
    overview: (classId: string) =>
      callWslhCore<WslhShopOverview>('behavior.shop.teacher.overview', { classId }),
    products: async (classId: string): Promise<WslhShopProduct[]> => {
      const res = await callWslhCore<WslhShopProduct[] | { items?: WslhShopProduct[] }>(
        'behavior.shop.teacher.products',
        { classId },
      );
      return Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
    },
    orders: async (classId: string, status?: 'pending' | 'delivered' | 'cancelled'): Promise<WslhShopOrder[]> => {
      const res = await callWslhCore<WslhShopOrder[] | { items?: WslhShopOrder[] }>(
        'behavior.shop.teacher.orders',
        { classId, ...(status ? { status } : {}) },
      );
      return Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
    },
    updateOrder: (classId: string, orderId: string, operation: 'deliver' | 'cancel') =>
      callWslhCore<WslhShopOrder>('behavior.shop.teacher.updateOrder', {
        classId,
        orderId,
        operation,
      }),
    saveProduct: (params: {
      classId: string;
      productId?: string;
      name: string;
      points: number;
      stock: number;
      description?: string;
      active?: boolean;
      expectedVersion?: number;
    }) => callWslhCore<WslhShopProduct>('behavior.shop.teacher.saveProduct', params),
  },

  scan: {
    studentCode: (classId: string, studentId: string) =>
      callWslhCore<{ code: string }>('behavior.scan.studentCode', { classId, studentId }),
    studentResolve: (classId: string, studentCode: string) =>
      callWslhCore<WslhScanStudent>('behavior.scan.studentResolve', { classId, studentCode }),
    adjust: (params: {
      classId: string;
      studentCode: string;
      points: number;
      requestId?: string;
    }) =>
      callWslhCore<{
        recordId: string;
        behaviorLabel: string;
        points: number;
        duplicate?: boolean;
      }>('behavior.scan.adjust', {
        ...params,
        requestId: params.requestId || makeWslhRequestToken('scan'),
      }),
  },

  timetable: {
    get: (classId?: string) =>
      callWslhCore<WslhClassTimetable | null>('class.timetable.get', classId ? { classId } : {}),
  },

  // === L4 Proactive Heartbeat & Mobile Reminders ===
  heartbeat: {
    list: (params: { classId?: string; date?: string; status?: 'active' | 'all' } = {}) =>
      callWslhCore<WslhHeartbeatItem[]>('heartbeat.list', params),
    generate: (params: { classId?: string; date?: string } = {}) =>
      callWslhCore<Record<string, unknown>>('heartbeat.generate', params),
    resolve: (params: {
      classId?: string;
      itemId: string;
      status?: 'resolved' | 'dismissed';
      reason?: string;
    }) => callWslhCore<{ success: boolean; status: string }>('heartbeat.resolve', params),
  },

  mobileReminders: {
    list: (classId?: string) =>
      callWslhCore<WslhMobileReminderItem[] | { items?: WslhMobileReminderItem[] }>(
        'mobile.reminders.list',
        classId ? { classId } : {},
      ),
    open: (itemId: string, classId?: string) =>
      callWslhCore<{ success?: boolean }>('mobile.reminders.open', {
        itemId,
        ...(classId ? { classId } : {}),
      }),
    dismiss: (itemId: string, classId?: string) =>
      callWslhCore<{ success?: boolean }>('mobile.reminders.dismiss', {
        itemId,
        ...(classId ? { classId } : {}),
      }),
  },

  // === Build 12 / M77: Native Growth Reports & Student Timeline ===
  growthReport: {
    preflight: (params?: { classId?: string; termId?: string }) =>
      callWslhCore<WslhGrowthPreflightResult>('growthReport.preflight', {
        ...(params?.classId ? { classId: params.classId } : {}),
        ...(params?.termId ? { termId: params.termId } : {}),
      }),
    create: (params: { classId?: string; className?: string; termId?: string; requestToken?: string }) =>
      callWslhCore<WslhGrowthReportJob>('growthReport.create', params),
    process: (params: { classId?: string; jobId: string; resume?: boolean }) =>
      callWslhCore<WslhGrowthReportJob>('growthReport.process', params),
    cancel: (jobId: string, classId?: string) =>
      callWslhCore<WslhGrowthReportJob>('growthReport.cancel', {
        jobId,
        ...(classId ? { classId } : {}),
      }),
    list: async (classId?: string): Promise<WslhGrowthReportJob[]> => {
      const res = await callWslhCore<
        WslhGrowthReportJob[] | { items?: WslhGrowthReportJob[]; nextCursor?: string }
      >('growthReport.list', {
        ...(classId ? { classId } : {}),
        paginated: true,
        pageSize: 30,
      });
      return Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
    },
    get: (jobId: string, classId?: string) =>
      callWslhCore<WslhGrowthReportJob>('growthReport.get', {
        jobId,
        ...(classId ? { classId } : {}),
      }),
    reviews: (jobId: string, classId?: string) =>
      callWslhCore<WslhGrowthReviewItem[]>('growthReport.reviews', {
        jobId,
        ...(classId ? { classId } : {}),
      }),
    updateReview: (params: {
      classId?: string;
      jobId: string;
      studentId: string;
      revision: number;
      content: WslhGrowthReviewContent;
    }) => callWslhCore<WslhGrowthReviewItem>('growthReport.review.update', params),
    confirmReview: (params: {
      classId?: string;
      jobId: string;
      studentId: string;
      revision: number;
    }) => callWslhCore<WslhGrowthReviewItem>('growthReport.review.confirm', params),
    batchConfirm: (params: { classId?: string; jobId: string; studentIds?: string[] }) =>
      callWslhCore<{
        confirmedNow: number;
        aiRequiresIndividualReview?: number;
        confirmedCount?: number;
      }>('growthReport.review.batchConfirm', params),
    draft: (jobId: string, classId?: string) =>
      callWslhCore<WslhGrowthDownloadResult>('growthReport.draft', {
        jobId,
        ...(classId ? { classId } : {}),
      }),
    publish: (jobId: string, classId?: string) =>
      callWslhCore<WslhGrowthReportJob>('growthReport.publish', {
        jobId,
        ...(classId ? { classId } : {}),
      }),
    files: async (jobId: string, classId?: string): Promise<WslhGrowthReportFileItem[]> => {
      const res = await callWslhCore<
        WslhGrowthReportFileItem[] | { items?: WslhGrowthReportFileItem[] }
      >('growthReport.files', {
        jobId,
        ...(classId ? { classId } : {}),
      });
      return Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
    },
    download: (params: {
      classId?: string;
      jobId: string;
      kind?: 'combined' | 'bundle' | 'student' | 'draft';
      studentId?: string;
    }) => callWslhCore<WslhGrowthDownloadResult>('growthReport.download', params),
    markDeliveryInvoked: (params: { classId?: string; jobId: string; studentId: string }) =>
      callWslhCore<{ success?: boolean }>('growthReport.delivery.markInvoked', params),
    confirmDeliverySent: (params: { classId?: string; jobId: string; studentId: string }) =>
      callWslhCore<{ success?: boolean }>('growthReport.delivery.confirmSent', params),
  },

  studentTimeline: {
    list: (params: {
      classId?: string;
      studentId: string;
      termId?: string;
      filter?: WslhTimelineFilter;
      cursor?: string;
      limit?: number;
    }) =>
      callWslhCore<WslhStudentTimelineResponse>('studentTimeline.list', {
        ...params,
        filter: params.filter ?? 'all',
        limit: params.limit ?? 30,
      }),
  },

  classReport: {
    list: async (classId?: string): Promise<WslhClassReportItem[]> => {
      const res = await callWslhCore<
        WslhClassReportItem[] | { items?: WslhClassReportItem[]; nextCursor?: string }
      >('classReport.list', {
        ...(classId ? { classId } : {}),
        paginated: true,
        pageSize: 30,
      });
      return Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
    },
    get: (reportId: string, classId?: string) =>
      callWslhCore<WslhClassReportItem>('classReport.get', {
        reportId,
        ...(classId ? { classId } : {}),
      }),
  },
};
