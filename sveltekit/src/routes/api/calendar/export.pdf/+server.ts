import type { RequestHandler } from './$types';
import {
	calendarContext, loadCalendarReportRows, buildCalendarReportPdf, CALENDAR_REPORT_KEYS, type CalendarReportKey
} from '#lib/server/academic-calendar';

export const GET: RequestHandler = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await calendarContext(event);
	const requested = event.url.searchParams.get('report') ?? 'university-calendar';
	const report = (CALENDAR_REPORT_KEYS as readonly string[]).includes(requested)
		? (requested as CalendarReportKey)
		: 'university-calendar';
	const rows = await loadCalendarReportRows(ctx, report, {
		date_from: event.url.searchParams.get('date_from') || undefined,
		date_to: event.url.searchParams.get('date_to') || undefined,
		college_id: event.url.searchParams.get('college_id') || undefined,
		department_id: event.url.searchParams.get('department_id') || undefined,
		category_id: event.url.searchParams.get('category_id') || undefined
	});
	const headers = rows.length ? Object.keys(rows[0]) : ['No data'];
	const pdf = await buildCalendarReportPdf(`Academic Calendar — ${report}`, rows, headers);
	const fileName = `academic-calendar-${report}-${new Date().toISOString().slice(0, 10)}.pdf`;
	return new Response(new Uint8Array(pdf), {
		headers: {
			'content-type': 'application/pdf',
			'content-disposition': `attachment; filename="${fileName}"`,
			'cache-control': 'private, no-store'
		}
	});
};
