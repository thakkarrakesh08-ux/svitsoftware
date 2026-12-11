import type { Actions, PageServerLoad, RequestEvent } from './$types';
import {
	handleLeaveAction,
	leaveContext,
	leaveSuccessText,
	loadFacultyPeople,
	loadLeaveAdjustments,
	loadLeaveList,
	loadLeaveMasters
} from '../../../../lib/server/leave';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await leaveContext(event, ['principal']);
	const [list, adjustments, people, masters] = await Promise.all([
		loadLeaveList(ctx, { pageSize: 100 }),
		loadLeaveAdjustments(ctx),
		loadFacultyPeople(ctx),
		loadLeaveMasters(ctx)
	]);
	return {
		rows: list.rows,
		total: list.total,
		adjustments,
		people,
		types: masters.types,
		currentUserId: ctx.user.id,
		successMessage: leaveSuccessText(event.url.searchParams.get('success') ?? '')
	};
};

async function act(event: RequestEvent, name: string) {
	const ctx = await leaveContext(event, ['principal']);
	return handleLeaveAction(ctx, name, await event.request.formData());
}

export const actions: Actions = {
	adjustmentRequest: (event) => act(event, 'adjustmentRequest'),
	adjustmentDecide: (event) => act(event, 'adjustmentDecide')
};
