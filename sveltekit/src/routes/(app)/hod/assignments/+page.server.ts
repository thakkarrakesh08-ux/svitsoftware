import type { Actions, PageServerLoad } from './$types';
import {
	assignmentContext,
	assignmentFiltersFromUrl,
	handleAssignmentAction,
	loadAssignmentsList,
	loadMasters,
	loadMonitorRows,
	successMessageFrom
} from '../../../../lib/server/assignments';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await assignmentContext(event, ['hod']);
	const filters = assignmentFiltersFromUrl(event.url);
	const [list, monitor, masters] = await Promise.all([
		loadAssignmentsList(ctx, filters),
		loadMonitorRows(ctx, {}),
		loadMasters(ctx)
	]);
	return {
		...list,
		stats: monitor.stats,
		categories: masters.categories,
		priorities: masters.priorities,
		statuses: masters.statuses,
		role: ctx.role,
		university: ctx.university,
		filters,
		successMessage: successMessageFrom(Object.fromEntries(event.url.searchParams).success ? { success: event.url.searchParams.get('success') } : {})
	};
};

export const actions: Actions = {
	remind: async (event) => handleAssignmentAction(await assignmentContext(event, ['hod']), 'remind', await event.request.formData()),
	extendRecipient: async (event) => handleAssignmentAction(await assignmentContext(event, ['hod']), 'extendRecipient', await event.request.formData()),
	escalate: async (event) => handleAssignmentAction(await assignmentContext(event, ['hod']), 'escalate', await event.request.formData()),
	suggestions: async (event) => handleAssignmentAction(await assignmentContext(event, ['hod']), 'suggestions', await event.request.formData())
};
