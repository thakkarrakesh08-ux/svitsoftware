import type { PageServerLoad, Actions, RequestEvent } from './$types';
import {
	calendarContext, loadCalendarEventRows, loadCalendarOptions, applyEventFilters, sanitizeSearch, handleCalendarAction
} from '#lib/server/academic-calendar';
export const load: PageServerLoad = async (event) => {
	const ctx = await calendarContext(event, ['university_admin']);
	const url = event.url;
	const from = url.searchParams.get('from') || new Date().toISOString().slice(0, 10);
	const to = url.searchParams.get('to') || new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10);
	const filters = {
		q: sanitizeSearch(url.searchParams.get('q') ?? '') || undefined,
		category_id: url.searchParams.get('category_id') || undefined,
		approval_status: url.searchParams.get('approval_status') || undefined,
		event_status: url.searchParams.get('event_status') || undefined
	};
	const [rows, options] = await Promise.all([loadCalendarEventRows(ctx, from, to), loadCalendarOptions(ctx)]);
	const catById = new Map(options.categories.map((c) => [c.id, c.category_name]));
	const sorted = applyEventFilters(rows, filters)
		.map((r) => ({ ...r, category_name: catById.get(r.category_id ?? '') ?? '' }))
		.sort((a, b) => (a.approval_status === 'pending' ? 0 : 1) - (b.approval_status === 'pending' ? 0 : 1));
	return { rows: sorted, options, filters, from, to, role: ctx.role, basePath: ctx.basePath, successMessage: url.searchParams.get('success') ?? '' };
};
async function act(event: RequestEvent, name: string) {
	const ctx = await calendarContext(event, ['university_admin']);
	return handleCalendarAction(ctx, name, await event.request.formData());
}
export const actions: Actions = { approveEvent: (e) => act(e, 'approveEvent'), cancelEvent: (e) => act(e, 'cancelEvent') };
