import { error } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { createSupabaseServerClient } from './lib/server/supabase';

export const handle: Handle = async ({ event, resolve }) => {
	const roleAssignmentId = event.cookies.get('edutrack-role-assignment');
	event.locals.supabase = createSupabaseServerClient(
		event.cookies,
		event.url.protocol === 'https:',
		roleAssignmentId
	);

	const { error: authError } = await event.locals.supabase.auth.getUser();
	if (authError && authError.name !== 'AuthSessionMissingError') {
		error(503, 'Unable to verify the Supabase session.');
	}

	return resolve(event, {
		filterSerializedResponseHeaders(name) {
			return name === 'content-range' || name === 'x-supabase-api-version';
		}
	});
};
