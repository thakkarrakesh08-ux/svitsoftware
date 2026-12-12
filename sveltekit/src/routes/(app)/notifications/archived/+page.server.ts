import type { PageServerLoad, Actions, RequestEvent } from './$types';
import { notifContext, loadNotificationCenter, handleNotificationCenterAction } from '#lib/server/notifications';

export const load: PageServerLoad = async (event) => {
	const ctx = await notifContext(event);
	return loadNotificationCenter(ctx, event.url, 'archived');
};
async function act(event: RequestEvent, name: string) {
	const ctx = await notifContext(event);
	return handleNotificationCenterAction(ctx, name, await event.request.formData());
}
export const actions: Actions = {
	markRead: (e) => act(e, 'markRead'),
	markAllRead: (e) => act(e, 'markAllRead'),
	acknowledge: (e) => act(e, 'acknowledge'),
	archive: (e) => act(e, 'archive'),
	clearExpired: (e) => act(e, 'clearExpired')
};
