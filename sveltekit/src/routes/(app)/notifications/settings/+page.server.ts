import type { PageServerLoad, Actions, RequestEvent } from './$types';
import { notifContext, loadPreferences, handlePreferenceAction } from '#lib/server/notifications';

export const load: PageServerLoad = async (event) => {
	const ctx = await notifContext(event);
	return loadPreferences(ctx);
};
export const actions: Actions = {
	savePreference: async (event: RequestEvent) => {
		const ctx = await notifContext(event);
		return handlePreferenceAction(ctx, await event.request.formData());
	}
};
