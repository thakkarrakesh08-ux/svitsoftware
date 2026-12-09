import type { RequestHandler } from './$types';
import { isReportKey } from '#lib/academic';
import { requireSuperAdmin } from '../../../../../../lib/server/admin';
import { buildAcademicReport } from '../../../../../../lib/server/academic-reports';

function csvCell(value: string) {
	const safe = /^[\t\r\n ]*[=+\-@]/.test(value) ? `'${value}` : value;
	return `"${safe.replaceAll('"', '""')}"`;
}

export const GET: RequestHandler = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await requireSuperAdmin(event);
	const requested = event.url.searchParams.get('report') ?? '';
	const key = isReportKey(requested) ? requested : 'college-structure';
	const report = await buildAcademicReport(context.supabase, context.university.id, key, {
		college_id: event.url.searchParams.get('college_id') ?? '',
		department_id: ''
	});
	const lines = [report.columns.map(csvCell).join(',')];
	for (const row of report.rows) lines.push(row.map(csvCell).join(','));
	return new Response('\uFEFF' + lines.join('\r\n') + '\r\n', {
		headers: {
			'content-type': 'text/csv; charset=utf-8',
			'content-disposition': `attachment; filename="${key}-report.csv"`,
			'cache-control': 'private, no-store'
		}
	});
};
