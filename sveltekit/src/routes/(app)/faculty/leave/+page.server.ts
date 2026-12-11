import type { PageServerLoad } from './$types';
import {
	leaveContext,
	leaveSuccessText,
	loadBalance,
	loadLeaveList
} from '../../../../lib/server/leave';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await leaveContext(event, ['faculty', 'hod', 'principal']);
	const [list, balance] = await Promise.all([
		loadLeaveList(ctx, { facultyId: ctx.faculty?.id ?? undefined, pageSize: 100 }),
		loadBalance(ctx)
	]);
	return {
		rows: list.rows,
		total: list.total,
		accounts: balance.accounts.slice(0, 8),
		person: balance.person,
		hasFacultyProfile: !!ctx.faculty,
		role: ctx.role,
		successMessage: leaveSuccessText(event.url.searchParams.get('success') ?? '')
	};
};
