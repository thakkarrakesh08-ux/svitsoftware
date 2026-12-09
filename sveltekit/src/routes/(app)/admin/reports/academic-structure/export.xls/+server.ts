import type { RequestHandler } from './$types';
import { isReportKey } from '#lib/academic';
import { requireSuperAdmin } from '../../../../../../lib/server/admin';
import { buildAcademicReport } from '../../../../../../lib/server/academic-reports';

function escapeHtml(value: string) {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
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
	const header = report.columns.map((column) => `<th>${escapeHtml(column)}</th>`).join('');
	const body = report.rows
		.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`)
		.join('');
	const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(report.title)}</title></head><body><h1>${escapeHtml(report.title)}</h1><table border="1"><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table></body></html>`;
	return new Response(html, {
		headers: {
			'content-type': 'application/vnd.ms-excel; charset=utf-8',
			'content-disposition': `attachment; filename="${key}-report.xls"`,
			'cache-control': 'private, no-store'
		}
	});
};
