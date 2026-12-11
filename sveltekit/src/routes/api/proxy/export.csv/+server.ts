import type { RequestHandler } from './$types';
import {
	proxyContext,
	proxyFiltersFromUrl,
	loadProxyReportRows,
	REPORT_KEYS,
	toCsv,
	type ProxyReportKey
} from '../../../../lib/server/proxy';

export const GET: RequestHandler = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await proxyContext(event);
	const requested = event.url.searchParams.get('report') ?? 'register';
	const report = (REPORT_KEYS as readonly string[]).includes(requested)
		? (requested as ProxyReportKey)
		: 'register';
	const rows = await loadProxyReportRows(ctx, report, proxyFiltersFromUrl(event.url));
	const headers = rows.length ? Object.keys(rows[0]) : ['Application No', 'Faculty', 'Leave Type', 'Status'];
	const fileName = `faculty-proxy-${report}-${new Date().toISOString().slice(0, 10)}.csv`;
	return new Response(toCsv(rows, headers), {
		headers: {
			'content-type': 'text/csv; charset=utf-8',
			'content-disposition': `attachment; filename="${fileName}"`,
			'cache-control': 'private, no-store'
		}
	});
};
