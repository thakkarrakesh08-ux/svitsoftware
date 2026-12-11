import type { RequestHandler } from './$types';
import {
	leaveContext,
	leaveFiltersFromUrl,
	leaveReportTitle,
	loadLeaveReportRows,
	REPORT_KEYS,
	toExcelHtml,
	type LeaveReportKey
} from '../../../../lib/server/leave';

export const GET: RequestHandler = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await leaveContext(event);
	const requested = event.url.searchParams.get('report') ?? 'register';
	const report = (REPORT_KEYS as readonly string[]).includes(requested)
		? (requested as LeaveReportKey)
		: 'register';
	const rows = await loadLeaveReportRows(ctx, report, leaveFiltersFromUrl(event.url));
	const headers = rows.length ? Object.keys(rows[0]) : ['Application No', 'Faculty', 'Leave Type', 'Status'];
	const fileName = `faculty-leave-${report}-${new Date().toISOString().slice(0, 10)}.xls`;
	return new Response(toExcelHtml(leaveReportTitle(report), rows, headers), {
		headers: {
			'content-type': 'application/vnd.ms-excel; charset=utf-8',
			'content-disposition': `attachment; filename="${fileName}"`,
			'cache-control': 'private, no-store'
		}
	});
};
