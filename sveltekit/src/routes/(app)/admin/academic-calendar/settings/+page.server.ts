import type { PageServerLoad, Actions, RequestEvent } from './$types';
import { calendarContext, loadCalendarSettings, loadCalendarOptions, handleCalendarAction } from '#lib/server/academic-calendar';
export const load: PageServerLoad = async (event) => {
	const ctx = await calendarContext(event, ['university_admin']);
	const [settings, options] = await Promise.all([loadCalendarSettings(ctx), loadCalendarSettings(ctx).then(() => loadCalendarOptions(ctx))]);
	const { data: allCategories } = await ctx.supabase
		.from('academic_calendar_categories').select('*').eq('university_id', ctx.university.id).order('category_name');
	return { settings, options, allCategories: allCategories ?? [], role: ctx.role, collegeId: ctx.collegeId, basePath: ctx.basePath, successMessage: event.url.searchParams.get('success') ?? '' };
};
async function act(event: RequestEvent, name: string) {
	const ctx = await calendarContext(event, ['university_admin']);
	return handleCalendarAction(ctx, name, await event.request.formData());
}
export const actions: Actions = { upsertCategory: (e) => act(e, 'upsertCategory'), upsertSetting: (e) => act(e, 'upsertSetting') };
