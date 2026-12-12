import type { PageServerLoad, Actions, RequestEvent } from './$types';
import {
	calendarContext, loadHolidays, loadWorkingDayRules, loadCalendarOptions, loadCalendarSettings, workingStatusForMonth, handleCalendarAction
} from '#lib/server/academic-calendar';
export const load: PageServerLoad = async (event) => {
	const ctx = await calendarContext(event, ['university_admin']);
	const now = new Date();
	const from = now.getUTCFullYear() + '-01-01';
	const to = now.getUTCFullYear() + '-12-31';
	const [holidays, workingDayRules, options, settings] = await Promise.all([
		loadHolidays(ctx, from, to), loadWorkingDayRules(ctx), loadCalendarOptions(ctx), loadCalendarSettings(ctx)
	]);
	const workingByDate = workingStatusForMonth(ctx, settings, holidays, workingDayRules, now.getUTCFullYear(), now.getUTCMonth());
	return { holidays, workingDayRules, workingByDate, options, role: ctx.role, basePath: ctx.basePath, successMessage: event.url.searchParams.get('success') ?? '' };
};
async function act(event: RequestEvent, name: string) {
	const ctx = await calendarContext(event, ['university_admin']);
	return handleCalendarAction(ctx, name, await event.request.formData());
}
export const actions: Actions = {
	upsertHoliday: (e) => act(e, 'upsertHoliday'),
	approveHoliday: (e) => act(e, 'approveHoliday'),
	importHolidays: (e) => act(e, 'importHolidays'),
	holidayImportPreview: (e) => act(e, 'holidayImportPreview'),
	upsertWorkingDay: (e) => act(e, 'upsertWorkingDay')
};
