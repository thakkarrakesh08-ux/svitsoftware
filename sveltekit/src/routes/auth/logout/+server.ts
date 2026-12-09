import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { assertSameOrigin, isMissingAuthSession, ROLE_COOKIE } from '../../../lib/server/admin';

export const POST: RequestHandler = async (event) => {
	assertSameOrigin(event);
	const { error: signOutError } = await event.locals.supabase.auth.signOut();
	if (signOutError && !isMissingAuthSession(signOutError)) {
		throw new Error(`Unable to end Supabase session: ${signOutError.message}`);
	}
	event.cookies.delete(ROLE_COOKIE, { path: '/' });
	redirect(303, '/login');
};
