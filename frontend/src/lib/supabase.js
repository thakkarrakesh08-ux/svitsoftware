import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabase = url && anonKey
  ? createClient(url, anonKey)
  : null;

export function getConfigError() {
  return supabase ? null : 'Supabase configuration is missing. Copy .env.example to .env and add your project URL and anon key.';
}
