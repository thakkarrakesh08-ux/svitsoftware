import type { PageServerLoad } from './$types';
import {
	leaveContext,
	leaveFiltersFromUrl,
	leaveSuccessText,
	loadLeaveList,
	loadLeaveMasters
} from '../../../../../lib/server/leave';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await leaveContext(event, ['hod']);
	const filters = leaveFiltersFromUrl(event.url);
	if (filters.status === 'all') filters.status = 'pending';
	const [list, cancellations, masters] = await Promise.all([
		loadLeaveList(ctx, filters),
		loadLeaveList(ctx, { status: 'cancellation_requested', pageSize: 50 }),
		loadLeaveMasters(ctx)
	]);
	return {
		rows: list.rows,
		total: list.total,
		cancellations: cancellations.rows,
		filters,
		types: masters.types,
		successMessage: leaveSuccessText(event.url.searchParams.get('success') ?? '')
	};
};
