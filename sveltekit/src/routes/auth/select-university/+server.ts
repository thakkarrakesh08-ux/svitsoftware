import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { assertSameOrigin, ROLE_COOKIE } from '../../../lib/server/admin';
import { describeAuthError, isUnauthenticatedAuthError } from '../../../lib/server/auth-session';
import { createSupabaseServerClient } from '../../../lib/server/supabase';

export const POST: RequestHandler = async (event) => {
	assertSameOrigin(event);
	const auth = await event.locals.supabase.auth.getUser();
	if (auth.error && !isUnauthenticatedAuthError(auth.error)) {
		console.error(`Unable to verify Supabase session: ${describeAuthError(auth.error)}`);
		error(503, 'Unable to verify the Supabase session.');
	}
	if (!auth.data.user) redirect(303, '/login');

	const formData = await event.request.formData();
	const roleId = formData.get('roleAssignmentId');
	if (typeof roleId !== 'string') error(400, 'Choose a valid university workspace.');

	const roleResult = await event.locals.supabase
		.from('user_roles')
		.select('id, university_id')
		.eq('id', roleId)
		.eq('user_id', auth.data.user.id)
		.eq('role', 'university_admin')
		.eq('is_active', true)
		.maybeSingle();
	if (roleResult.error) error(503, `Unable to validate university access: ${roleResult.error.message}`);
	if (!roleResult.data) error(403, 'You do not have Super Admin access to that university.');

	const supabase = createSupabaseServerClient(
		event.cookies,
		event.url.protocol === 'https:',
		roleResult.data.id
	);
	const universityResult = await supabase
		.from('universities')
		.select('id')
		.eq('id', roleResult.data.university_id)
		.eq('is_active', true)
		.maybeSingle();
	if (universityResult.error) error(503, `Unable to validate university: ${universityResult.error.message}`);
	if (!universityResult.data) error(403, 'This university is inactive or unavailable.');

	event.cookies.set(ROLE_COOKIE, roleResult.data.id, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: event.url.protocol === 'https:',
		maxAge: 60 * 60 * 24 * 30
	});
	redirect(303, '/dashboard');
};
