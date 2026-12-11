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
		types: masters.types,
		colleges: masters.colleges,
		employmentTypes: masters.employmentTypes,
		designations: masters.designations,
		editingType: masters.types.find((t: any) => t.id === editId) ?? null
	};
};

async function act(event: RequestEvent) {
	const ctx = await leaveContext(event, ['university_admin']);
	return handleLeaveAction(ctx, 'type', await event.request.formData());
}

export const actions: Actions = {
	type: (event) => act(event)
};
