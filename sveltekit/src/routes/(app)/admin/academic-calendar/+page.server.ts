import type { PageServerLoad } from './$types';
import { calendarContext, loadCalendarPage, handleCalendarAction } from '#lib/server/academic-calendar';
import type { Actions, RequestEvent } from './$types';
export const load: PageServerLoad = async (event) => {
	const ctx = await calendarContext(event, ['university_admin']);
	return loadCalendarPage(ctx, event.url);
};
async function act(event: RequestEvent, name: string) {
	const ctx = await calendarContext(event, ['university_admin']);
	return handleCalendarAction(ctx, name, await event.request.formData());
}
export const actions: Actions = { scheduleSource: (e) => act(e, 'scheduleSource') };
