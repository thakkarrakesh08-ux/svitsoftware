import type { PageServerLoad } from './$types';
import { leaveContext, loadBalance } from '../../../../../lib/server/leave';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await leaveContext(event, ['faculty', 'hod', 'principal']);
	const balance = await loadBalance(ctx);
	return { ...balance, hasFacultyProfile: !!ctx.faculty };
};
