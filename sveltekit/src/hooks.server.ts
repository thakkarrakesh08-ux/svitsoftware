import { error, redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { createSupabaseServerClient, clearSupabaseAuthCookies } from './lib/server/supabase';
import {
	describeAuthError,
	isInvalidAuthSession,
	isMissingAuthSession
} from './lib/server/auth-session';

export const handle: Handle = async ({ event, resolve }) => {
	event.setHeaders({
		'x-content-type-options': 'nosniff',
		'x-frame-options': 'DENY',
		'referrer-policy': 'strict-origin-when-cross-origin',
		'permissions-policy': 'camera=(self), microphone=(), geolocation=()'
	});

	const roleAssignmentId = event.cookies.get('edutrack-role-assignment');
	event.locals.supabase = createSupabaseServerClient(
		event.cookies,
		event.url.protocol === 'https:',
		roleAssignmentId
	);

	const { data: authData, error: authError } = await event.locals.supabase.auth.getUser();
	if (authError && !isMissingAuthSession(authError)) {
		if (isInvalidAuthSession(authError)) {
			// Dead session (e.g. revoked/rotated refresh token). Discard the
			// cookie and continue as signed out so protected pages redirect to
			// /login and the user can sign in again. Returning 503 here would
			// discard the cookie deletion and lock the browser out forever,
			// since the stale cookie is resent on every request.
			console.warn(`Discarding invalid Supabase session: ${describeAuthError(authError)}`);
			clearSupabaseAuthCookies(event.cookies);
			event.cookies.delete('edutrack-role-assignment', { path: '/' });
		} else {
			console.error(`Unable to verify Supabase session: ${describeAuthError(authError)}`);
			error(503, 'Unable to verify the Supabase session.');
		}
	}

	if (authData.user?.app_metadata?.must_change_password === true) {
		const path = event.url.pathname;
		const passwordSetupRoutes = new Set([
			'/auth/confirm',
			'/auth/logout',
			'/forgot-password',
			'/reset-password'
		]);
		const publicAsset =
			path.startsWith('/_app/') ||
			path.startsWith('/icons/') ||
			['/favicon.svg', '/manifest.webmanifest', '/offline.html', '/sw.js'].includes(path);

		if (!passwordSetupRoutes.has(path) && !publicAsset) {
			event.setHeaders({ 'cache-control': 'private, no-store' });
			if (path.startsWith('/api/')) {
				return new Response('Password change required.', {
					status: 403,
					headers: { 'cache-control': 'private, no-store', 'content-type': 'text/plain; charset=utf-8' }
				});
			}
			redirect(303, '/reset-password?required=1');
		}
	}

	return resolve(event, {
		filterSerializedResponseHeaders(name) {
			return name === 'content-range' || name === 'x-supabase-api-version';
		}
	});
};
