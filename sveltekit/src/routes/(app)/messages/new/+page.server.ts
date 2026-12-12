import type { PageServerLoad, Actions, RequestEvent } from './$types';
import { notifContext, loadAnnouncementFormData, handleConversationCreate } from '#lib/server/notifications';

export const load: PageServerLoad = async (event) => {
	const ctx = await notifContext(event);
	const result = await loadAnnouncementFormData(ctx, event.url);
	return { people: result.people, peopleQuery: result.peopleQuery };
};
export const actions: Actions = {
	create: async (event: RequestEvent) => {
		const ctx = await notifContext(event);
		return handleConversationCreate(ctx, await event.request.formData());
	}
};
