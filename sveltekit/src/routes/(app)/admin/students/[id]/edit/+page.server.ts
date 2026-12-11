import type { Actions, PageServerLoad } from './$types';
import { requireSuperAdmin } from '../../../../../../lib/server/admin';
import { getStudentRecord, loadStudentOptions } from '../../../../../../lib/server/students';
import { updateStudentAction } from '../../../../../../lib/server/student-actions';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await requireSuperAdmin(event);
	const student = await getStudentRecord(context.supabase, context.university.id, event.params.id);
	const options = await loadStudentOptions(context.supabase, context.university.id);
	const values: Record<string, string> = {};
	for (const [key, value] of Object.entries(student)) {
		values[key] = value === null || value === undefined ? '' : String(value);
	}
	return { student, options, values };
};

export const actions: Actions = {
	default: updateStudentAction
};
