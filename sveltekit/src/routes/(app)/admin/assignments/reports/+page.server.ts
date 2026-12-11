import type { PageServerLoad } from './$types';
import {
	assignmentContext,
	assignmentFiltersFromUrl,
	loadMasters,
	loadReportRows,
	REPORT_KEYS,
	type ReportKey
} from '../../../../../lib/server/assignments';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await assignmentContext(event, ['university_admin']);
	const filters = assignmentFiltersFromUrl(event.url);
	const requested = event.url.searchParams.get('report') ?? 'register';
	const report = (REPORT_KEYS as readonly string[]).includes(requested) ? (requested as ReportKey) : 'register';
	const [rows, masters] = await Promise.all([loadReportRows(ctx, report, filters), loadMasters(ctx)]);
	return {
		rows: rows.slice(0, 200),
		totalPreview: rows.length,
		report,
		reports: REPORT_KEYS.map((k) => ({ key: k, label: k.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) })),
		headers: rows.length ? Object.keys(rows[0]) : [],
		colleges: masters.colleges,
		departments: masters.departments,
		statuses: masters.statuses,
		categories: masters.categories,
		priorities: masters.priorities,
		filters
	};
};
