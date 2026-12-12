import type { PageServerLoad, Actions, RequestEvent } from './$types';
import { notifContext, loadAdminNotifications, handleDeliveryCancelAction } from '#lib/server/notifications';

export const load: PageServerLoad = async (event) => {
	const ctx = await notifContext(event, ['university_admin']);
	return loadAdminNotifications(ctx, 'delivery', event.url);
};
export const actions: Actions = {
	cancelJob: async (event: RequestEvent) => {
		const ctx = await notifContext(event, ['university_admin']);
		return handleDeliveryCancelAction(ctx, await event.request.formData());
	}
};
