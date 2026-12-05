// Non-blocking beginner onboarding state & plain-language ("说人话版") teacher guide
// - Stored per workspaceId in SecureStore so each teacher's onboarding is independent
// - Never blocks the user: every step can be skipped immediately ("先自己逛逛" / "稍后再填")
// - Automatically stays out of the way for experienced workspaces / Owner accounts
import * as SecureStore from 'expo-secure-store';

export interface OnboardingState {
  welcomeCompleted: boolean;
  checklistDismissed: boolean;
  updatedAt?: string;
}

const DEFAULT_STATE: OnboardingState = {
  welcomeCompleted: false,
  checklistDismissed: false,
};

function keyForWorkspace(workspaceId: string): string {
  return `edupi_onboarding_v1_${workspaceId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
}

export async function getOnboardingState(workspaceId: string): Promise<OnboardingState> {
  if (!workspaceId) return { ...DEFAULT_STATE };
  try {
    const raw = await SecureStore.getItemAsync(keyForWorkspace(workspaceId));
    if (!raw) return { ...DEFAULT_STATE };
    const parsed = JSON.parse(raw) as Partial<OnboardingState>;
    return {
      welcomeCompleted: Boolean(parsed.welcomeCompleted),
      checklistDismissed: Boolean(parsed.checklistDismissed),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined,
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

export async function patchOnboardingState(
  workspaceId: string,
  patch: Partial<OnboardingState>,
): Promise<OnboardingState> {
  const prev = await getOnboardingState(workspaceId);
  const next: OnboardingState = {
    ...prev,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  try {
    await SecureStore.setItemAsync(keyForWorkspace(workspaceId), JSON.stringify(next));
  } catch {
    // non-fatal
  }
  return next;
}

export interface KeyProviderHint {
  id: string;
  name: string;
  badge: string;
  steps: string;
}

export const KEY_PROVIDER_HINTS: readonly KeyProviderHint[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek（最省钱推荐）',
    badge: '文字对话首选',
    steps: '打开 platform.deepseek.com → 登录后点「API keys」→ 创建新密钥（sk- 开头）→ 复制填进 EduPi，充 10 元能用很久。',
  },
  {
    id: 'qwen',
    name: '阿里云百炼 / 通义千问',
    badge: '文字 + 实时语音',
    steps: '打开 bailian.console.aliyun.com → 右上角「API-KEY」创建密钥 → 既能用于日常对话，也能填进「通义实时语音 Key」不限次和小派打电话。',
  },
  {
    id: 'openai',
    name: 'OpenAI / 兼容中转站',
    badge: '全能 + AI 配图',
    steps: '若您已有 OpenAI 或兼容接口的 Base URL 与 Key，在「AI 模型与密钥」里填好地址与密钥即可，生图/语音音频同样支持自带 Key。',
  },
];

export interface StarterPromptItem {
  id: string;
  label: string;
  prompt: string;
}

export const STARTER_PROMPTS: readonly StarterPromptItem[] = [
  {
    id: 'intro',
    label: '帮我熟悉 EduPi 怎么用',
    prompt: '我是刚上手的新老师，请用通俗的话告诉我：我每天进教室前、下课后和周末最推荐用你帮我干哪 3 件事？',
  },
  {
    id: 'lesson',
    label: '5 分钟备一节公开课',
    prompt: '帮我备一节 40 分钟的新授课，先问我年级、学科和课题，再帮我出教学设计、课堂互动和分层练习。',
  },
  {
    id: 'parent',
    label: '起草一段得体的家长沟通',
    prompt: '帮我写一段发给家长的微信沟通草稿：先肯定孩子最近的进步，再温和反馈作业粗心问题，并给出家里可执行的小建议。',
  },
];
