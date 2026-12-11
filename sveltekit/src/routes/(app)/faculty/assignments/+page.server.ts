import type { PageServerLoad } from './$types';
import {
	assignmentContext,
	assignmentFiltersFromUrl,
	loadMasters,
	loadMyAssignments
} from '../../../../lib/server/assignments';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await assignmentContext(event, ['faculty', 'hod', 'principal']);
	const filters = assignmentFiltersFromUrl(event.url);
	const [mine, masters] = await Promise.all([loadMyAssignments(ctx, filters), loadMasters(ctx)]);
	return {
		...mine,
		categories: masters.categories,
		priorities: masters.priorities,
		statuses: masters.statuses,
		filters,
		successMessage: event.url.searchParams.get('success') ?? ''
	};
};
