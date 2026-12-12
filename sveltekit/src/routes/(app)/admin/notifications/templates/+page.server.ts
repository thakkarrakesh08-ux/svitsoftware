import type { PageServerLoad, Actions, RequestEvent } from './$types';
import { notifContext, loadAdminNotifications, handleAdminTemplateAction } from '#lib/server/notifications';

export const load: PageServerLoad = async (event) => {
	const ctx = await notifContext(event, ['university_admin']);
	return loadAdminNotifications(ctx, 'templates', event.url);
};
export const actions: Actions = {
	saveTemplate: async (event: RequestEvent) => {
		const ctx = await notifContext(event, ['university_admin']);
		return handleAdminTemplateAction(ctx, await event.request.formData());
	}
};
