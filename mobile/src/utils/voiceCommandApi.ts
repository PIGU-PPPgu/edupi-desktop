import { SUPABASE_URL } from '@/api/config';
import type { AppControlActionEnvelope } from '@/state/appControl';

export interface VoiceCommandAction {
  tool: string;
  label: string;
  ok: boolean;
  undo_token?: string | null;
  ms?: number;
  error?: string | null;
  app_control?: AppControlActionEnvelope | null;
  invalidate_scopes?: string[] | null;
}

export interface WalkieTalkieCommandResponse {
  ok: boolean;
  session_id?: string | null;
  transcript?: string;
  spoken_summary?: string;
  actions?: VoiceCommandAction[];
  ms_asr?: number;
  ms_llm?: number;
  ms_tools?: number;
  ms_total?: number;
  error?: string;
}

export interface UndoVoiceActionResponse {
  ok: boolean;
  undone_label?: string;
  error?: string;
}

export function buildVoiceRelayHttpUrl(
  pathSuffix: '/command' | '/undo',
  supabaseBaseUrl: string = SUPABASE_URL,
): string {
  const clean = supabaseBaseUrl.trim().replace(/\/+$/u, '');
  return `${clean}/voice-realtime${pathSuffix}`;
}

export async function sendWalkieTalkieCommand(params: {
  token: string;
  workspaceId: string;
  sessionId?: string | null;
  wslhSessionToken?: string | null;
  wslhClassId?: string | null;
  wslhClassName?: string | null;
  screenContext?: string;
  clientAppState?: Record<string, unknown> | null;
  audioB64?: string;
  audioFormat?: 'm4a' | 'wav' | 'pcm16';
  text?: string;
}): Promise<WalkieTalkieCommandResponse> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 22_000);
  try {
    const res = await fetch(buildVoiceRelayHttpUrl('/command'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: params.token,
        workspace_id: params.workspaceId,
        ...(params.sessionId ? { session_id: params.sessionId } : {}),
        ...(params.wslhSessionToken ? { wslh_session_token: params.wslhSessionToken } : {}),
        ...(params.wslhClassId ? { wslh_class_id: params.wslhClassId } : {}),
        ...(params.wslhClassName ? { wslh_class_name: params.wslhClassName } : {}),
        ...(params.screenContext ? { screen_context: params.screenContext } : {}),
        ...(params.clientAppState ? { client_app_state: params.clientAppState } : {}),
        ...(params.audioB64 ? { audio_b64: params.audioB64, audio_format: params.audioFormat || 'm4a' } : {}),
        ...(params.text ? { text: params.text } : {}),
      }),
      signal: controller.signal,
    });
    const parsed = (await res.json()) as WalkieTalkieCommandResponse;
    if (!res.ok) {
      return { ok: false, error: parsed?.error || `语音指令服务异常 (${res.status})` };
    }
    return parsed;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { ok: false, error: '语音处理超时，请重试' };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : '网络异常，请稍后重试',
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function undoVoiceAction(params: {
  token: string;
  workspaceId: string;
  undoToken: string;
}): Promise<UndoVoiceActionResponse> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(buildVoiceRelayHttpUrl('/undo'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: params.token,
        workspace_id: params.workspaceId,
        undo_token: params.undoToken,
      }),
      signal: controller.signal,
    });
    const parsed = (await res.json()) as UndoVoiceActionResponse;
    if (!res.ok) {
      return { ok: false, error: parsed?.error || `撤销失败 (${res.status})` };
    }
    return parsed;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : '撤销请求失败',
    };
  } finally {
    clearTimeout(timeout);
  }
}
