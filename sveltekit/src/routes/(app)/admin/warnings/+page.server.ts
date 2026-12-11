import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireSuperAdmin } from '../../../../lib/server/admin';
import {
	createWarningAction,
	deleteWarningAction,
	loadColleges,
	loadSubjectOptions,
	loadWarnings,
	updateWarningStatusAction,
	WARNING_STATUSES
} from '../../../../lib/server/operations';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await requireSuperAdmin(event);
	try {
		const [warnings, subjects, colleges] = await Promise.all([
			loadWarnings(
				context.supabase,
				context.university.id,
				event.url.searchParams.get('status') ?? 'all',
				event.url.searchParams.get('q') ?? ''
			),
			loadSubjectOptions(context.supabase, context.university.id),
			loadColleges(context.supabase, context.university.id)
		]);
		return {
			...warnings,
			subjects,
			colleges,
			statuses: [...WARNING_STATUSES],
			filters: {
				status: event.url.searchParams.get('status') ?? 'all',
				q: event.url.searchParams.get('q') ?? ''
			},
			university: context.university
		};
	} catch (cause) {
		error(503, cause instanceof Error ? cause.message : 'Unable to load warnings.');
	}
};

export const actions: Actions = {
	create: createWarningAction,
	setStatus: updateWarningStatusAction,
	remove: deleteWarningAction
};
