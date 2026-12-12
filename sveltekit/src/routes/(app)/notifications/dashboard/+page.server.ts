import type { PageServerLoad } from './$types';
import { notifContext, loadCommsDashboard } from '#lib/server/notifications';

export const load: PageServerLoad = async (event) => {
	const ctx = await notifContext(event);
	return loadCommsDashboard(ctx);
};
