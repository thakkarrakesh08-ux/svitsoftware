import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireSuperAdmin } from '../../../../lib/server/admin';
import { getAcademicOptions } from '../../../../lib/server/academic-management';

const allowedTypes = new Set([
	'colleges',
	'departments',
	'programmes',
	'branches',
	'semesters',
	'academic_years',
	'divisions',
	'subjects',
	'hod_users',
	'master_options'
]);

export const GET: RequestHandler = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await requireSuperAdmin(event);
	const type = event.url.searchParams.get('type') ?? '';
	if (!allowedTypes.has(type)) {
		return json({ error: 'Unsupported option type.' }, { status: 400 });
	}
	const options = await getAcademicOptions(context.supabase, context.university.id, type, {
		college_id: event.url.searchParams.get('college_id'),
		department_id: event.url.searchParams.get('department_id'),
		branch_id: event.url.searchParams.get('branch_id'),
		semester_id: event.url.searchParams.get('semester_id'),
		academic_year_id: event.url.searchParams.get('academic_year_id'),
		category: event.url.searchParams.get('category')
	});
	return json({ options });
};
