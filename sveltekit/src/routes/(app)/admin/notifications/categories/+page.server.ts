import type { PageServerLoad, Actions, RequestEvent } from './$types';
import { notifContext, loadAdminNotifications, handleAdminCategoryAction } from '#lib/server/notifications';

export const load: PageServerLoad = async (event) => {
	const ctx = await notifContext(event, ['university_admin']);
	return loadAdminNotifications(ctx, 'categories', event.url);
};
export const actions: Actions = {
	saveCategory: async (event: RequestEvent) => {
		const ctx = await notifContext(event, ['university_admin']);
		return handleAdminCategoryAction(ctx, await event.request.formData());
	}
};
