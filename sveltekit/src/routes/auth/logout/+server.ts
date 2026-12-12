import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { assertSameOrigin, ROLE_COOKIE } from '../../../lib/server/admin';
import { isUnauthenticatedAuthError } from '../../../lib/server/auth-session';
import { clearSupabaseAuthCookies } from '../../../lib/server/supabase';

export const POST: RequestHandler = async (event) => {
	assertSameOrigin(event);
	const { error: signOutError } = await event.locals.supabase.auth.signOut();
	if (signOutError && !isUnauthenticatedAuthError(signOutError)) {
		throw new Error(`Unable to end Supabase session: ${signOutError.message}`);
	}
	if (signOutError) clearSupabaseAuthCookies(event.cookies);
	event.cookies.delete(ROLE_COOKIE, { path: '/' });
	redirect(303, '/login');
};
