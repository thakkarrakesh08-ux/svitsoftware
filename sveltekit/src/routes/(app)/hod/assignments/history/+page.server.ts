import type { PageServerLoad } from './$types';
import { assignmentContext, assignmentFiltersFromUrl, loadHistory } from '../../../../../lib/server/assignments';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await assignmentContext(event, ['hod']);
	const filters = assignmentFiltersFromUrl(event.url);
	const history = await loadHistory(ctx, filters);
	return { ...history, filters };
};
