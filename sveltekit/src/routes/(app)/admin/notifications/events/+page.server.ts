import type { PageServerLoad } from './$types';
import { notifContext, loadAdminNotifications } from '#lib/server/notifications';

export const load: PageServerLoad = async (event) => {
	const ctx = await notifContext(event, ['university_admin']);
	return loadAdminNotifications(ctx, 'events', event.url);
};
