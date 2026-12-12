import type { PageServerLoad, Actions, RequestEvent } from './$types';
import { calendarContext, loadCalendarEventDetail, loadCalendarOptions, handleCalendarAction } from '#lib/server/academic-calendar';
export const load: PageServerLoad = async (event) => {
	const ctx = await calendarContext(event, ['university_admin']);
	const detail = await loadCalendarEventDetail(ctx, event.params.id);
	const options = await loadCalendarOptions(ctx);
	const cat = options.categories.find((c) => c.id === detail.event.category_id);
	const dept = options.departments.find((d) => d.id === detail.event.department_id);
	const branch = options.branches.find((b) => b.id === detail.event.branch_id);
	const sem = options.semesters.find((s) => s.id === detail.event.semester_id);
	return {
		...detail,
		categoryName: cat?.category_name ?? null,
		event: { ...detail.event, department_name: dept?.department_name, branch_name: branch?.branch_name, semester_name: sem?.semester_name },
		role: ctx.role,
		basePath: ctx.basePath,
		successMessage: event.url.searchParams.get('success') ?? ''
	};
};
async function act(event: RequestEvent, name: string) {
	const ctx = await calendarContext(event, ['university_admin']);
	return handleCalendarAction(ctx, name, await event.request.formData());
}
export const actions: Actions = {
	approveEvent: (e) => act(e, 'approveEvent'),
	cancelEvent: (e) => act(e, 'cancelEvent'),
	recurrenceEdit: (e) => act(e, 'recurrenceEdit'),
	deleteAttachment: (e) => act(e, 'deleteAttachment'),
	rescheduleReminders: (e) => act(e, 'rescheduleReminders')
};
