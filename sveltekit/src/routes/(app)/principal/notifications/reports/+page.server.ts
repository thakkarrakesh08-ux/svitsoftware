import type { PageServerLoad } from './$types';
import { notifContext, loadReportsPage } from '#lib/server/notifications';

export const load: PageServerLoad = async (event) => {
	const ctx = await notifContext(event, ['principal']);
	return loadReportsPage(ctx, event.url);
};
