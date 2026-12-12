import type { PageServerLoad, Actions, RequestEvent } from './$types';
import { calendarContext, loadCalendarOptions, loadCalendarSettings, handleCalendarAction } from '#lib/server/academic-calendar';
export const load: PageServerLoad = async (event) => {
	const ctx = await calendarContext(event, ['university_admin']);
	const [options, settings] = await Promise.all([loadCalendarOptions(ctx), loadCalendarSettings(ctx)]);
	return { options, settings, role: ctx.role, basePath: ctx.basePath, collegeId: ctx.collegeId, departmentId: ctx.departmentId, timezone: (settings.timezone as string) ?? 'Asia/Kolkata' };
};
export const actions: Actions = {
	createEvent: async (event: RequestEvent) => {
		const ctx = await calendarContext(event, ['university_admin']);
		return handleCalendarAction(ctx, 'createEvent', await event.request.formData());
	}
};
