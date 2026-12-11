import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { requireSuperAdmin } from '../../../../lib/server/admin';
import { listStudents, type StudentFilters } from '../../../../lib/server/students';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await requireSuperAdmin(event);
	const params = event.url.searchParams;
	const filters: StudentFilters = {
		q: params.get('q') ?? '',
		college_id: params.get('college_id') ?? '',
		programme_id: params.get('programme_id') ?? '',
		branch_id: params.get('branch_id') ?? '',
		semester_id: params.get('semester_id') ?? '',
		status: params.get('status') ?? 'all',
		gender: params.get('gender') ?? 'all',
		page: Number(params.get('page') ?? '1') || 1
	};
	try {
		const data = await listStudents(context.supabase, context.university.id, filters);
		return { ...data, university: context.university };
	} catch (cause) {
		if (cause && typeof cause === 'object' && 'status' in cause) throw cause;
		error(
			503,
			`Unable to load students: ${cause instanceof Error ? cause.message : 'unknown error'}. Apply 202612090012_phase5_student_management.sql if it is not applied yet.`
		);
	}
};
