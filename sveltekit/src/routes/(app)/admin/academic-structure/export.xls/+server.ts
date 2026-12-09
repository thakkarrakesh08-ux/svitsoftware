import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isAcademicEntity } from '#lib/academic';
import { requireSuperAdmin } from '../../../../../lib/server/admin';
import { academicListQuerySchema } from '../../../../../lib/server/academic-schemas';
import { listAcademicRecords } from '../../../../../lib/server/academic-management';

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
	const entity = event.url.searchParams.get('entity') ?? '';
	if (!isAcademicEntity(entity)) error(400, 'Choose a valid export entity.');
	const filters = academicListQuerySchema.parse(Object.fromEntries(event.url.searchParams));
	const data = await listAcademicRecords(
		context.supabase,
		context.university.id,
		entity,
		{ ...filters, page: 1 },
		{ pageSize: 10000 }
	);
	const header = data.columns.map((column) => `<th>${escapeHtml(column)}</th>`).join('');
	const body = data.rows
		.map(
			(row) =>
				`<tr>${row.cells.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`
		)
		.join('');
	const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(data.title)}</title></head><body><table border="1"><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table></body></html>`;
	return new Response(html, {
		headers: {
			'content-type': 'application/vnd.ms-excel; charset=utf-8',
			'content-disposition': `attachment; filename="${entity}-export.xls"`,
			'cache-control': 'private, no-store'
		}
	});
};
