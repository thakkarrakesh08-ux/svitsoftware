import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireSuperAdmin } from '../../../../../lib/server/admin';
import {
	createDesignationAction,
	createEmploymentTypeAction,
	createFacultyAction,
	loadFacultyOptions
} from '../../../../../lib/server/faculty';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await requireSuperAdmin(event);
	try {
		return { options: await loadFacultyOptions(context.supabase, context.university.id) };
	} catch (cause) {
		error(503, cause instanceof Error ? cause.message : 'Unable to load faculty options.');
	}
};

export const actions: Actions = {
	create: createFacultyAction,
	createDesignation: createDesignationAction,
	createEmploymentType: createEmploymentTypeAction
};
