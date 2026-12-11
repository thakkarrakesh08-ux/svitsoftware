import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireSuperAdmin } from '../../../lib/server/admin';
import { loadAttendanceSettings, saveAttendanceSettingAction } from '../../../lib/server/attendance-admin';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await requireSuperAdmin(event);
	try {
		const data = await loadAttendanceSettings(context.supabase, context.university.id);
		return { ...data, university: context.university, profile: context.profile };
	} catch (cause) {
		error(503, cause instanceof Error ? cause.message : 'Unable to load settings.');
	}
};

export const actions: Actions = {
	saveAttendanceSetting: saveAttendanceSettingAction
};
