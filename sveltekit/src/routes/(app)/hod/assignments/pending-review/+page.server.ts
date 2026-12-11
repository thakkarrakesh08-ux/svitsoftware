import type { Actions, PageServerLoad } from './$types';
import {
	assignmentContext,
	assignmentFiltersFromUrl,
	handleAssignmentAction,
	loadMasters,
	loadMonitorRows,
	successMessageFrom
} from '../../../../../lib/server/assignments';
import { computeAssignmentStats } from '../../../../../lib/shared/assignment-utils';

const ROLES = ['hod'];

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await assignmentContext(event, ROLES);
	const filters = assignmentFiltersFromUrl(event.url);

	const all = await loadMonitorRows(ctx, filters);
	let rows = all.rows.filter((r) => ['submitted', 'late_submitted', 'resubmitted', 'under_review'].includes(r.effective_status));


	const masters = await loadMasters(ctx);
	const stats = computeAssignmentStats(
		rows.map((r) => ({ recipient_status: r.effective_status, current_due_at: r.due_at })),
		'approved_over_eligible',
		new Date()
	);
	return {
		rows,
		stats: { ...stats, total: rows.length },
		departments: masters.departments,
		priorities: masters.priorities,
		statuses: masters.statuses,
		filters,
		role: ctx.role,
		successMessage: successMessageFrom({ success: event.url.searchParams.get('success') })
	};
};

async function act(event: Parameters<Actions[keyof Actions]>[0], name: string) {
	const ctx = await assignmentContext(event, ROLES);
	return handleAssignmentAction(ctx, name, await event.request.formData());
}

export const actions: Actions = {
	remind: (event) => act(event, 'remind'),
	extendRecipient: (event) => act(event, 'extendRecipient'),
	escalate: (event) => act(event, 'escalate'),
	suggestions: (event) => act(event, 'suggestions')
};
