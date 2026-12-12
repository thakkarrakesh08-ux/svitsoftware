import type { PageServerLoad } from './$types';
import { notifContext, loadAnnouncements } from '#lib/server/notifications';

export const load: PageServerLoad = async (event) => {
	const ctx = await notifContext(event, ['principal']);
	return loadAnnouncements(ctx, event.url);
};
