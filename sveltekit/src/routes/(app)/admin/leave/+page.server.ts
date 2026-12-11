import type { Actions, PageServerLoad, RequestEvent } from './$types';
import {
	handleLeaveAction,
	leaveContext,
	leaveSuccessText,
	loadFacultyPeople,
	loadLeaveAdjustments,
	loadLeaveDelegations,
	loadLeaveList,
	loadLeaveMasters,
	loadRoleUsers
} from '../../../../lib/server/leave';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await leaveContext(event, ['university_admin']);
	const [list, adjustments, delegations, people, roleUsers, masters] = await Promise.all([
		loadLeaveList(ctx, { pageSize: 500 }),
		loadLeaveAdjustments(ctx),
		loadLeaveDelegations(ctx),
		loadFacultyPeople(ctx),
		loadRoleUsers(ctx),
		loadLeaveMasters(ctx)
	]);
	return {
		rows: list.rows,
		total: list.total,
		adjustments,
		delegations,
		people,
		types: masters.types,
		colleges: masters.colleges,
		approvers: roleUsers.filter((u: any) => ['hod', 'principal', 'university_admin'].includes(u.role)),
		allUsers: roleUsers,
		currentUserId: ctx.user.id,
		successMessage: leaveSuccessText(event.url.searchParams.get('success') ?? '')
	};
};

async function act(event: RequestEvent, name: string) {
	const ctx = await leaveContext(event, ['university_admin']);
	return handleLeaveAction(ctx, name, await event.request.formData());
}

export const actions: Actions = {
	adjustmentRequest: (event) => act(event, 'adjustmentRequest'),
	adjustmentDecide: (event) => act(event, 'adjustmentDecide'),
	delegation: (event) => act(event, 'delegation')
};
