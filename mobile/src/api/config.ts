export const SUPABASE_URL = (
  process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() || 'https://edupi.intelliclass.online'
).replace(/\/+$/u, '');

export const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() || '';

export function assertClientConfig(): { url: string; anonKey: string } {
  let parsed: URL;
  try {
    parsed = new URL(SUPABASE_URL);
  } catch {
    throw new Error('服务地址格式无效。');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('EduPi 必须通过 HTTPS 连接云端服务。');
  }
  if (!SUPABASE_ANON_KEY) {
    throw new Error('缺少 EXPO_PUBLIC_SUPABASE_ANON_KEY 配置，请检查环境配置。');
  }
  return { url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY };
}
