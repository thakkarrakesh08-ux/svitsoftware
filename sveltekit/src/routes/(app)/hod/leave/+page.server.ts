import type { PageServerLoad } from './$types';
import {
	leaveContext,
	leaveSuccessText,
	loadLeaveList
} from '../../../../lib/server/leave';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await leaveContext(event, ['hod']);
	const list = await loadLeaveList(ctx, { pageSize: 100 });
	return {
		rows: list.rows,
		total: list.total,
		successMessage: leaveSuccessText(event.url.searchParams.get('success') ?? '')
	};
};
