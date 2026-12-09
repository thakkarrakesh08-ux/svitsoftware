import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isAcademicEntity } from '#lib/academic';
import { requireSuperAdmin } from '../../../../../../lib/server/admin';
import { templateCsv } from '../../../../../../lib/server/academic-import';

export const GET: RequestHandler = async (event) => {
	await requireSuperAdmin(event);
	const entity = event.url.searchParams.get('entity') ?? '';
	if (!isAcademicEntity(entity)) error(400, 'Choose a valid import entity.');
	const csv = templateCsv(entity);
	return new Response(csv, {
		headers: {
			'content-type': 'text/csv; charset=utf-8',
			'content-disposition': `attachment; filename="${entity}-import-template.csv"`,
			'cache-control': 'private, no-store'
		}
	});
};
