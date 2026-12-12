import { PUBLIC_SUPABASE_ANON_KEY, PUBLIC_SUPABASE_URL } from '$app/env/public';
import { createServerClient } from '@supabase/ssr';
import type { Cookies } from '@sveltejs/kit';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export function createSupabaseAdminClient(): SupabaseClient {
	const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
	if (!PUBLIC_SUPABASE_URL || !serviceRoleKey) {
		throw new Error('PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be configured.');
	}

	return createClient(PUBLIC_SUPABASE_URL, serviceRoleKey, {
		auth: {
			autoRefreshToken: false,
			persistSession: false,
			detectSessionInUrl: false
		}
	});
}

export function createSupabaseServerClient(
	cookies: Cookies,
	secure: boolean,
	roleAssignmentId?: string
): SupabaseClient {
	const url = PUBLIC_SUPABASE_URL;
	const anonKey = PUBLIC_SUPABASE_ANON_KEY;
	if (!url || !anonKey) {
		throw new Error('PUBLIC_SUPABASE_URL and PUBLIC_SUPABASE_ANON_KEY must be configured.');
	}

	return createServerClient(url, anonKey, {
		cookies: {
			getAll: () => cookies.getAll(),
			setAll: (cookiesToSet) => {
				cookiesToSet.forEach(({ name, value, options }) => {
					cookies.set(name, value, {
						...options,
						path: '/',
						httpOnly: true,
						sameSite: 'lax',
						secure
					});
				});
			}
		},
		global: {
			headers: roleAssignmentId ? { 'X-EduTrack-Role-Id': roleAssignmentId } : {}
		}
	});
}

/** Deletes every Supabase auth cookie (including chunked token cookies). */
export function clearSupabaseAuthCookies(cookies: Cookies): void {
	for (const { name } of cookies.getAll()) {
		if (name.startsWith('sb-') && name.includes('-auth-token')) {
			cookies.delete(name, { path: '/' });
		}
	}
}
