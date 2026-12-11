import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireSuperAdmin } from '../../../../lib/server/admin';
import {
	createProxyAction,
	loadColleges,
	loadProxy,
	loadSubjectOptions,
	PROXY_STATUSES,
	reviewProxyAction
} from '../../../../lib/server/operations';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await requireSuperAdmin(event);
	try {
		const [proxy, subjects, colleges] = await Promise.all([
			loadProxy(context.supabase, context.university.id, event.url.searchParams.get('status') ?? 'all'),
			loadSubjectOptions(context.supabase, context.university.id),
			loadColleges(context.supabase, context.university.id)
		]);
		const facultySubjects = subjects.filter((s) => s.type === 'faculty');
		return {
			...proxy,
			facultySubjects,
			colleges,
			statuses: [...PROXY_STATUSES],
			filters: { status: event.url.searchParams.get('status') ?? 'all' },
			university: context.university
		};
	} catch (cause) {
		error(503, cause instanceof Error ? cause.message : 'Unable to load proxy allocations.');
	}
};

export const actions: Actions = {
	create: createProxyAction,
	review: reviewProxyAction
};
