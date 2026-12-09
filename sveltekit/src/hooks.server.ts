import type { Handle } from '@sveltejs/kit/hooks';
import { createSupabaseServerClient } from './lib/server/supabase';

export const handle: Handle = async ({ event, resolve }) => {
	const roleAssignmentId = event.cookies.get('edutrack-role-assignment');
	event.locals.supabase = createSupabaseServerClient(
		event.cookies,
		event.url.protocol === 'https:',
		roleAssignmentId
	);

	return resolve(event, {
		filterSerializedResponseHeaders(name) {
			return name === 'content-range' || name === 'x-supabase-api-version';
		}
	});
};
