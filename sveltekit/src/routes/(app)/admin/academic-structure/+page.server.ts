import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { requireSuperAdmin } from '../../../../lib/server/admin';
import { buildAcademicTree, listColleges } from '../../../../lib/server/academic-management';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await requireSuperAdmin(event);
	const colleges = await listColleges(context.supabase, context.university.id);
	const requested = event.url.searchParams.get('college_id');
	const selected = colleges.find((college) => college.id === requested) ?? colleges[0] ?? null;
	if (requested && !selected) error(404, 'College not found in this university.');
	const tree = selected
		? await buildAcademicTree(context.supabase, context.university.id, selected.id)
		: null;
	return {
		university: context.university,
		colleges,
		selectedCollegeId: selected?.id ?? '',
		tree
	};
};
