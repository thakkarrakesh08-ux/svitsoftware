import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireSuperAdmin } from '../../../../../../lib/server/admin';
import {
	createDesignationAction,
	createEmploymentTypeAction,
	getFacultyRecord,
	loadFacultyOptions,
	updateFacultyAction
} from '../../../../../../lib/server/faculty';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await requireSuperAdmin(event);
	try {
		const faculty = await getFacultyRecord(context.supabase, context.university.id, event.params.id);
		const options = await loadFacultyOptions(context.supabase, context.university.id);
		const values: Record<string, string> = {};
		for (const [key, value] of Object.entries(faculty)) {
			values[key] = value === null || value === undefined ? '' : String(value);
		}
		return { faculty, options, values };
	} catch (cause) {
		error(404, cause instanceof Error ? cause.message : 'Faculty not found.');
	}
};

export const actions: Actions = {
	default: updateFacultyAction,
	createDesignation: createDesignationAction,
	createEmploymentType: createEmploymentTypeAction
};
