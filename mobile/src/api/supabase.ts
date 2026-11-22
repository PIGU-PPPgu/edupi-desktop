import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { assertClientConfig, SUPABASE_ANON_KEY, SUPABASE_URL } from './config';
import { largeSecureStore } from './secureStorage';

let cachedClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient {
  if (cachedClient) return cachedClient;
  assertClientConfig();
  cachedClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      storage: largeSecureStore,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });
  return cachedClient;
}
