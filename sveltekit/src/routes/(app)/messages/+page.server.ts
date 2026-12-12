import type { PageServerLoad } from './$types';
import { notifContext, loadConversations } from '#lib/server/notifications';

export const load: PageServerLoad = async (event) => {
	const ctx = await notifContext(event);
	const result = await loadConversations(ctx);
	return { ...result, myUserId: ctx.user.id };
};
