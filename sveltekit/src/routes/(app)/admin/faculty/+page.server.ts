import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireSuperAdmin } from '../../../../lib/server/admin';
import { loadFacultyPage, setFacultyStatusAction } from '../../../../lib/server/faculty';
import { FACULTY_STATUSES } from '../../../../lib/faculty';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await requireSuperAdmin(event);
	try {
		const data = await loadFacultyPage(context.supabase, context.university.id, {
			q: event.url.searchParams.get('q') ?? '',
			college_id: event.url.searchParams.get('college_id') ?? '',
			status: event.url.searchParams.get('status') ?? 'all',
			designation_id: event.url.searchParams.get('designation_id') ?? '',
			employment_type_id: event.url.searchParams.get('employment_type_id') ?? '',
			page: Number(event.url.searchParams.get('page') ?? '1') || 1
		});
		return { ...data, statuses: [...FACULTY_STATUSES], university: context.university };
	} catch (cause) {
		error(503, cause instanceof Error ? cause.message : 'Unable to load faculty.');
	}
};

export const actions: Actions = {
	setStatus: setFacultyStatusAction
};
