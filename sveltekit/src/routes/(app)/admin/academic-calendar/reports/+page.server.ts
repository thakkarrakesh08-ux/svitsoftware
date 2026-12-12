import type { PageServerLoad } from './$types';
import { calendarContext, loadCalendarReportRows, loadCalendarOptions, CALENDAR_REPORT_KEYS, type CalendarReportKey } from '#lib/server/academic-calendar';
export const load: PageServerLoad = async (event) => {
	const ctx = await calendarContext(event, ['university_admin']);
	const url = event.url;
	const requested = url.searchParams.get('report') ?? 'university-calendar';
	const report = (CALENDAR_REPORT_KEYS as readonly string[]).includes(requested) ? (requested as CalendarReportKey) : 'university-calendar';
	const filters = {
		date_from: url.searchParams.get('date_from') || new Date().getUTCFullYear() + '-01-01',
		date_to: url.searchParams.get('date_to') || new Date().getUTCFullYear() + '-12-31',
		college_id: url.searchParams.get('college_id') || undefined,
		department_id: url.searchParams.get('department_id') || undefined,
		category_id: url.searchParams.get('category_id') || undefined
	};
	const [rows, options] = await Promise.all([loadCalendarReportRows(ctx, report, filters), loadCalendarOptions(ctx)]);
	const headers = rows.length ? Object.keys(rows[0]) : ['No data'];
	return { report, rows, headers, filters, options, role: ctx.role };
};
