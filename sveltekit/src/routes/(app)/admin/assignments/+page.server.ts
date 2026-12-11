import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireSuperAdmin } from '../../../../lib/server/admin';
import {
	createAssignmentAction,
	deleteAssignmentAction,
	loadAssignments,
	updateAssignmentAction
} from '../../../../lib/server/assignments-admin';
import {
	assignmentContext,
	ASSIGNMENT_MIGRATION_HINT,
	loadAssignmentsList,
	loadMonitorRows
} from '../../../../lib/server/assignments';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await requireSuperAdmin(event);
	try {
		const data = await loadAssignments(context.supabase, context.university.id, {
			q: event.url.searchParams.get('q') ?? '',
			class_id: event.url.searchParams.get('class_id') ?? ''
		});
		const editId = event.url.searchParams.get('edit');

		// Phase 11: faculty-work assignments (separate from class assignments below).
		let facultyWork: { stats: Awaited<ReturnType<typeof loadMonitorRows>>['stats']; recent: any[] } | null = null;
		let facultyWorkError = '';
		try {
			const actx = await assignmentContext(event, ['university_admin']);
			const [monitor, recent] = await Promise.all([
				loadMonitorRows(actx, {}),
				loadAssignmentsList(actx, { page: 1, pageSize: 10 })
			]);
			facultyWork = { stats: monitor.stats, recent: recent.rows };
		} catch (cause) {
			facultyWorkError = cause instanceof Error ? cause.message : ASSIGNMENT_MIGRATION_HINT;
		}

		return {
			...data,
			editing: data.rows.find((row) => row.id === editId) ?? null,
			facultyWork,
			facultyWorkError,
			filters: {
				q: event.url.searchParams.get('q') ?? '',
				class_id: event.url.searchParams.get('class_id') ?? ''
			},
			university: context.university
		};
	} catch (cause) {
		error(503, cause instanceof Error ? cause.message : 'Unable to load assignments.');
	}
};

export const actions: Actions = {
	create: createAssignmentAction,
	update: updateAssignmentAction,
	remove: deleteAssignmentAction
};
