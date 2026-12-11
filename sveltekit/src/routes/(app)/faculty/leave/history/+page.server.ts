import type { PageServerLoad } from './$types';
import {
	leaveContext,
	loadLeaveHistory,
	loadLeaveList
} from '../../../../../lib/server/leave';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await leaveContext(event, ['faculty', 'hod', 'principal']);
	const filters = {
		status: event.url.searchParams.get('status') ?? 'all',
		eventType: event.url.searchParams.get('event_type') ?? 'all'
	};
	const [events, list] = await Promise.all([
		loadLeaveHistory(ctx, filters),
		loadLeaveList(ctx, { facultyId: ctx.faculty?.id ?? undefined, pageSize: 100 })
	]);
	return { events, rows: list.rows, filters };
};
