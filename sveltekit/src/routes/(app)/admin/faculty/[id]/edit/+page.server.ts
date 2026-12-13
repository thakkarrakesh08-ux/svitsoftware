import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireSuperAdmin } from '../../../../../../lib/server/admin';
import {
	createDesignationAction,
	createEmploymentTypeAction,
	updateDesignationAction,
	updateEmploymentTypeAction,
	getFacultyRecord,
	loadFacultyOptions,
	updateFacultyAction
} from '../../../../../../lib/server/faculty';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await requireSuperAdmin(event);
	try {
		const faculty = await getFacultyRecord(context.supabase, context.university.id, event.params.id);
		const selectedCollegeId = event.url.searchParams.get('college_id') ?? String(faculty.college_id ?? '');
		const options = await loadFacultyOptions(context.supabase, context.university.id, selectedCollegeId, {
			includeInactiveMasters: true
		});
		const values: Record<string, string> = {};
		for (const [key, value] of Object.entries(faculty)) {
			values[key] = value === null || value === undefined ? '' : String(value);
		}
		values.college_id = selectedCollegeId;
		return { faculty, options, values, selectedCollegeId };
	} catch (cause) {
		error(404, cause instanceof Error ? cause.message : 'Faculty not found.');
	}
};

export const actions: Actions = {
	save: updateFacultyAction,
	createDesignation: createDesignationAction,
	updateDesignation: updateDesignationAction,
	createEmploymentType: createEmploymentTypeAction,
	updateEmploymentType: updateEmploymentTypeAction
};
