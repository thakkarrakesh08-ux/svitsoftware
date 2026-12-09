import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isAcademicEntity } from '#lib/academic';
import { requireSuperAdmin } from '../../../../../lib/server/admin';
import { academicListQuerySchema } from '../../../../../lib/server/academic-schemas';
import { listAcademicRecords } from '../../../../../lib/server/academic-management';

function csvCell(value: string) {
	const safe = /^[\t\r\n ]*[=+\-@]/.test(value) ? `'${value}` : value;
	return `"${safe.replaceAll('"', '""')}"`;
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
	const lines = [data.columns.map(csvCell).join(',')];
	for (const row of data.rows) {
		lines.push(row.cells.map((cell) => csvCell(cell)).join(','));
	}
	return new Response('\uFEFF' + lines.join('\r\n') + '\r\n', {
		headers: {
			'content-type': 'text/csv; charset=utf-8',
			'content-disposition': `attachment; filename="${entity}-export.csv"`,
			'cache-control': 'private, no-store'
		}
	});
};
