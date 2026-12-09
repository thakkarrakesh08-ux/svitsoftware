import { supabase } from './supabase';

const API_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');
let roleAssignmentId = null;

export function setRoleAssignmentId(id) {
  roleAssignmentId = id;
}

export async function apiRequest(path, options = {}) {
  if (!supabase) throw new Error('Supabase configuration is missing.');
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!session?.access_token) throw new Error('Your session has expired. Please sign in again.');

  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
      ...(roleAssignmentId ? { 'X-EduTrack-Role-Id': roleAssignmentId } : {}),
      ...options.headers,
    },
  });

  const payload = await response.json().catch(() => ({}));
  if (response.status === 401) await supabase.auth.signOut();
  if (!response.ok) throw new Error(payload.error || payload.message || `Request failed (${response.status})`);
  return payload;
}
