import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	notifContext,
	buildNotificationReport,
	buildNotificationReportPdf,
	toCsv,
	toExcelHtml,
	REPORT_TYPES,
	type ReportType
} from '#lib/server/notifications';

export const GET: RequestHandler = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await notifContext(event);
	if (!ctx.isManager) return json({ error: 'Reports are available to university admins, principals and HODs' }, { status: 403 });
	const requested = event.url.searchParams.get('type') ?? 'summary';
	const type = (REPORT_TYPES.includes(requested as ReportType) ? requested : 'summary') as ReportType;
	const report = await buildNotificationReport(ctx, type);
	const headers = report.headers;
	const rows = report.rows;
	const fileName = `notifications-${type}-${new Date().toISOString().slice(0, 10)}`;
	const pdf = await buildNotificationReportPdf(report.title, rows, headers);
	return new Response(new Uint8Array(pdf), {
		headers: {
			'content-type': 'application/pdf',
			'content-disposition': `attachment; filename="${fileName}.pdf"`,
			'cache-control': 'private, no-store'
		}
	});
};
