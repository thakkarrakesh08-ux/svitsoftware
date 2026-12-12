import type { PageServerLoad, Actions, RequestEvent } from './$types';
import { notifContext, loadAnnouncementFormData, handleAnnouncementCreate, announcementBasePath } from '#lib/server/notifications';

export const load: PageServerLoad = async (event) => {
	const ctx = await notifContext(event, ['university_admin']);
	const result = await loadAnnouncementFormData(ctx, event.url);
	return { ...result, basePath: announcementBasePath(ctx.role) };
};
export const actions: Actions = {
	create: async (event: RequestEvent) => {
		const ctx = await notifContext(event, ['university_admin']);
		return handleAnnouncementCreate(ctx, await event.request.formData());
	}
};
