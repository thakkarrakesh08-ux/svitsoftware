import type { Actions, PageServerLoad, RequestEvent } from './$types';
import {
	handleLeaveAction,
	leaveContext,
	loadLeaveMasters
} from '../../../../../lib/server/leave';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await leaveContext(event, ['university_admin']);
	const masters = await loadLeaveMasters(ctx);
	const editId = event.url.searchParams.get('edit') ?? '';
	return {
		workflows: masters.workflows,
		types: masters.types,
		colleges: masters.colleges,
		departments: masters.departments,
		employmentTypes: masters.employmentTypes,
		designations: masters.designations,
		editingWorkflow: masters.workflows.find((w: any) => w.id === editId) ?? null
	};
};

async function act(event: RequestEvent) {
	const ctx = await leaveContext(event, ['university_admin']);
	return handleLeaveAction(ctx, 'workflow', await event.request.formData());
}

export const actions: Actions = {
	workflow: (event) => act(event)
};
