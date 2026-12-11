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
		policies: masters.policies,
		types: masters.types,
		colleges: masters.colleges,
		employmentTypes: masters.employmentTypes,
		designations: masters.designations,
		editingPolicy: masters.policies.find((p: any) => p.id === editId) ?? null
	};
};

async function act(event: RequestEvent) {
	const ctx = await leaveContext(event, ['university_admin']);
	return handleLeaveAction(ctx, 'policy', await event.request.formData());
}

export const actions: Actions = {
	policy: (event) => act(event)
};
