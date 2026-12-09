import { createClient } from '@supabase/supabase-js';

export function createUserClient(url, anonKey, accessToken, headers = {}) {
  return createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${accessToken}`, ...headers } },
  });
}
