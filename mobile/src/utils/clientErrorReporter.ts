import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { SUPABASE_ANON_KEY, SUPABASE_URL } from '@/api/config';
import { getSupabaseClient } from '@/api/supabase';

export type MobileErrorSource =
  | 'error_boundary'
  | 'global_js'
  | 'unhandled_promise'
  | 'manual';

export interface ReportClientErrorInput {
  error: unknown;
  source?: MobileErrorSource;
  componentStack?: string | null;
  routePath?: string | null;
  isFatal?: boolean;
  workspaceId?: string | null;
}

const DEDUPE_WINDOW_MS = 30_000;
const recentFingerprints = new Map<string, number>();
let currentWorkspaceId: string | null = null;
let currentRoutePath = '';
let globalHandlerInstalled = false;

const SECRET_PATTERNS: readonly (readonly [RegExp, string])[] = [
  [/Bearer\s+[A-Za-z0-9._\-~+/]+=*/gi, 'Bearer <redacted>'],
  [/\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{6,}\b/g, '<jwt>'],
  [/\bsk-[A-Za-z0-9_\-]{16,}\b/g, 'sk-<redacted>'],
  [/([?&](?:token|access_token|apikey|api_key|sig|signature|q-signature)=)[^&\s"'<>]+/gi, '$1<redacted>'],
];

function scrub(input: string, maxLen: number): string {
  let out = input.replace(/\u0000/g, '').trim();
  for (const [re, rep] of SECRET_PATTERNS) {
    out = out.replace(re, rep);
  }
  return out.length > maxLen ? `${out.slice(0, maxLen - 1)}…` : out;
}

function makeShortLocalId(seed: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `err_${h.toString(16).padStart(8, '0')}`;
}

export function setClientErrorContext(ctx: {
  workspaceId?: string | null;
  routePath?: string | null;
}): void {
  if (ctx.workspaceId !== undefined) {
    currentWorkspaceId = ctx.workspaceId ? String(ctx.workspaceId).trim() : null;
  }
  if (ctx.routePath !== undefined && ctx.routePath !== null) {
    currentRoutePath = String(ctx.routePath).trim().slice(0, 160);
  }
}

export async function reportClientError(
  input: ReportClientErrorInput,
): Promise<string | null> {
  try {
    const errObj =
      input.error instanceof Error
        ? input.error
        : new Error(typeof input.error === 'string' ? input.error : 'Unknown client error');
    const source: MobileErrorSource = input.source ?? 'error_boundary';
    const errorName = scrub(errObj.name || 'Error', 80);
    const errorMessage = scrub(errObj.message || 'Unknown client error', 600);
    const stackTrace = scrub(errObj.stack || '', 4000);
    const componentStack = scrub(input.componentStack || '', 4000);
    const routePath = scrub(input.routePath ?? currentRoutePath ?? '', 160);
    const dedupeKey = `${source}|${errorName}|${errorMessage.slice(0, 120)}|${routePath}`;
    const localId = makeShortLocalId(dedupeKey);

    const now = Date.now();
    const prevAt = recentFingerprints.get(dedupeKey);
    if (prevAt && now - prevAt < DEDUPE_WINDOW_MS) {
      return localId;
    }
    recentFingerprints.set(dedupeKey, now);
    if (recentFingerprints.size > 40) {
      const oldest = recentFingerprints.keys().next().value;
      if (oldest) recentFingerprints.delete(oldest);
    }

    const wsId = (input.workspaceId ?? currentWorkspaceId ?? '').trim();
    if (!wsId || !SUPABASE_URL || !SUPABASE_ANON_KEY) {
      return localId;
    }

    const supabase = getSupabaseClient();
    const { data } = await supabase.auth.getSession();
    const accessToken = data.session?.access_token;
    if (!accessToken) {
      return localId;
    }

    const expoCfg = Constants.expoConfig;
    const appVersion = String(expoCfg?.version || Constants.nativeAppVersion || '').slice(0, 32);
    const buildNumber = String(
      expoCfg?.ios?.buildNumber ||
        expoCfg?.android?.versionCode ||
        Constants.nativeBuildVersion ||
        '',
    ).slice(0, 32);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    try {
      const resp = await fetch(`${SUPABASE_URL}/functions/v1/edupi-mobile-chat`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${accessToken}`,
          'x-edupi-workspace-id': wsId,
        },
        body: JSON.stringify({
          action: 'report_client_error',
          source,
          error_name: errorName,
          error_message: errorMessage,
          component_stack: componentStack,
          stack_trace: stackTrace,
          route_path: routePath,
          app_version: appVersion,
          build_number: buildNumber,
          platform: Platform.OS,
          os_version: String(Platform.Version ?? '').slice(0, 40),
          is_fatal: Boolean(input.isFatal),
        }),
      });
      if (!resp.ok) return localId;
      const body = (await resp.json().catch(() => null)) as { report_id?: string } | null;
      return typeof body?.report_id === 'string' && body.report_id ? body.report_id : localId;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

interface RnErrorUtilsLike {
  getGlobalHandler?: () => ((error: unknown, isFatal?: boolean) => void) | undefined;
  setGlobalHandler?: (handler: (error: unknown, isFatal?: boolean) => void) => void;
}

export function installGlobalJsErrorHandler(): void {
  if (globalHandlerInstalled) return;
  globalHandlerInstalled = true;
  try {
    const eu = (globalThis as unknown as { ErrorUtils?: RnErrorUtilsLike }).ErrorUtils;
    if (!eu?.setGlobalHandler) return;
    const prev = eu.getGlobalHandler?.();
    eu.setGlobalHandler((error: unknown, isFatal?: boolean) => {
      void reportClientError({
        error,
        source: 'global_js',
        isFatal: Boolean(isFatal),
      });
      if (typeof prev === 'function') {
        prev(error, isFatal);
      }
    });
  } catch {
    // Never fail app boot due to telemetry setup
  }
}
