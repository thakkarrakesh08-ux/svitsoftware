import type { PageServerLoad, Actions, RequestEvent } from './$types';
import { notifContext, loadAdminNotifications, handleAdminSettingAction } from '#lib/server/notifications';

export const load: PageServerLoad = async (event) => {
	const ctx = await notifContext(event, ['university_admin']);
	return loadAdminNotifications(ctx, 'settings', event.url);
};
export const actions: Actions = {
	saveSetting: async (event: RequestEvent) => {
		const ctx = await notifContext(event, ['university_admin']);
		return handleAdminSettingAction(ctx, await event.request.formData());
	}
};
