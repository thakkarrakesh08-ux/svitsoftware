import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { loadPortalContext } from '../../../../lib/server/admin';
import { loadWarningsList } from '../../../../lib/server/warnings';

function escapeHtml(value: string) {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}

export const GET: RequestHandler = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await loadPortalContext(event);
	const { rows } = await loadWarningsList(context, {
		status: event.url.searchParams.get('status') ?? 'all',
		q: event.url.searchParams.get('q') ?? '',
		recipientType: event.url.searchParams.get('recipientType') ?? 'all',
		category: event.url.searchParams.get('category') ?? '',
		severity: event.url.searchParams.get('severity') ?? '',
		departmentId: event.url.searchParams.get('departmentId') ?? '',
		collegeId: event.url.searchParams.get('collegeId') ?? '',
		from: event.url.searchParams.get('from') ?? '',
		to: event.url.searchParams.get('to') ?? '',
		page: 1,
		pageSize: 10000
	});

	const header = ['Warning Number', 'Recipient', 'Type', 'Category', 'Severity', 'Status', 'Issued At', 'Respond By', 'Reason']
		.map((column) => `<th>${escapeHtml(column)}</th>`)
		.join('');
	const body = rows
		.map(
			(row) =>
				`<tr><td>${escapeHtml(row.warning_number ?? '')}</td><td>${escapeHtml(row.subject_name)}</td><td>${escapeHtml(row.subject_type)}</td><td>${escapeHtml(row.category)}</td><td>${escapeHtml(row.severity)}</td><td>${escapeHtml(row.status)}</td><td>${escapeHtml(row.issued_at)}</td><td>${escapeHtml(row.respond_by ?? '')}</td><td>${escapeHtml(row.reason)}</td></tr>`
		)
		.join('');
	const title = `Warnings Export ${new Date().toISOString().slice(0, 10)}`;
	const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head><body><table border="1"><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table></body></html>`;
	const fileName = `warnings-export-${new Date().toISOString().slice(0, 10)}.xls`;
	return new Response(html, {
		headers: {
			'content-type': 'application/vnd.ms-excel; charset=utf-8',
			'content-disposition': `attachment; filename="${fileName}"`,
			'cache-control': 'private, no-store'
		}
	});
};
