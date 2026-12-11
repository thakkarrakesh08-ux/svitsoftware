import type { RequestHandler } from './$types';
import {
	assignmentContext,
	assignmentFiltersFromUrl,
	loadReportRows,
	REPORT_KEYS,
	toCsv,
	type ReportKey
} from '../../../../lib/server/assignments';

export const GET: RequestHandler = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await assignmentContext(event);
	const requested = event.url.searchParams.get('report') ?? 'register';
	const report = (REPORT_KEYS as readonly string[]).includes(requested) ? (requested as ReportKey) : 'register';
	const rows = await loadReportRows(ctx, report, assignmentFiltersFromUrl(event.url));
	const headers = rows.length ? Object.keys(rows[0]) : ['Assignment No', 'Title', 'Status'];
	const fileName = `assignments-${report}-${new Date().toISOString().slice(0, 10)}.csv`;
	return new Response(toCsv(rows, headers), {
		headers: {
			'content-type': 'text/csv; charset=utf-8',
			'content-disposition': `attachment; filename="${fileName}"`,
			'cache-control': 'private, no-store'
		}
	});
};
