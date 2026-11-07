import { createClient } from '@supabase/supabase-js';
const noSession = { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } };

export function createAnonymousClient(config) {
  return createClient(config.supabaseUrl, config.supabaseAnonKey, noSession);
}

export function createAdminClient(config) {
  return createClient(config.supabaseUrl, config.supabaseServiceKey, noSession);
}

export function createUserClient(config, accessToken) {
  return createClient(config.supabaseUrl, config.supabaseAnonKey, {
    ...noSession,
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

