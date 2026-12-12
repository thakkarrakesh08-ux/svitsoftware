import type { PageServerLoad, Actions, RequestEvent } from './$types';
import { notifContext, loadConversation, handleMessageAction } from '#lib/server/notifications';

export const load: PageServerLoad = async (event) => {
	const ctx = await notifContext(event);
	return loadConversation(ctx, event.params.conversationId, event.url);
};
async function act(event: RequestEvent, name: string) {
	const ctx = await notifContext(event);
	return handleMessageAction(ctx, event.params.conversationId, await event.request.formData());
}
export const actions: Actions = {
	send: (e) => act(e, 'send'),
	archive: (e) => act(e, 'archive')
};
