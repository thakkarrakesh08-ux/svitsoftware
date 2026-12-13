import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireSuperAdmin } from '../../../../../lib/server/admin';
import {
	createDesignationAction,
	createEmploymentTypeAction,
	updateDesignationAction,
	updateEmploymentTypeAction,
	createFacultyAction,
	loadFacultyOptions
} from '../../../../../lib/server/faculty';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await requireSuperAdmin(event);
	const collegeId = event.url.searchParams.get('college_id') ?? '';
	try {
		return {
			options: await loadFacultyOptions(context.supabase, context.university.id, collegeId),
			selectedCollegeId: collegeId
		};
	} catch (cause) {
		error(503, cause instanceof Error ? cause.message : 'Unable to load faculty options.');
	}
};

export const actions: Actions = {
	create: createFacultyAction,
	createDesignation: createDesignationAction,
	updateDesignation: updateDesignationAction,
	createEmploymentType: createEmploymentTypeAction,
	updateEmploymentType: updateEmploymentTypeAction
};
