import type { PageServerLoad } from './$types';
import { leaveContext, loadAvailability } from '../../../../../lib/server/leave';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await leaveContext(event, ['hod']);
	const today = new Date().toISOString().slice(0, 10);
	const from = event.url.searchParams.get('from') || today;
	const to = event.url.searchParams.get('to') || from;
	const avail = await loadAvailability(ctx, { from, to });
	return { ...avail, peopleCount: avail.people.length };
};
