import type { PageServerLoad, Actions, RequestEvent } from './$types';
import { calendarContext, loadCalendarEventDetail, loadCalendarOptions, loadCalendarSettings, handleCalendarAction } from '#lib/server/academic-calendar';
export const load: PageServerLoad = async (event) => {
	const ctx = await calendarContext(event, ['university_admin']);
	const detail = await loadCalendarEventDetail(ctx, event.params.id);
	const [options, settings] = await Promise.all([loadCalendarOptions(ctx), loadCalendarSettings(ctx)]);
	const initial = { ...detail.event, college_ids: detail.collegeIds };
	return { options, settings, initial, role: ctx.role, basePath: ctx.basePath, collegeId: ctx.collegeId, departmentId: ctx.departmentId, timezone: (settings.timezone as string) ?? 'Asia/Kolkata' };
};
export const actions: Actions = {
	updateEvent: async (event: RequestEvent) => {
		const ctx = await calendarContext(event, ['university_admin']);
		return handleCalendarAction(ctx, 'updateEvent', await event.request.formData());
	}
};
