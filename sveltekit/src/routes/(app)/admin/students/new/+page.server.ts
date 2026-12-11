import type { Actions, PageServerLoad } from './$types';
import { requireSuperAdmin } from '../../../../../lib/server/admin';
import { createStudentAction } from '../../../../../lib/server/student-actions';
import { loadStudentOptions } from '../../../../../lib/server/students';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await requireSuperAdmin(event);
	return { options: await loadStudentOptions(context.supabase, context.university.id) };
};

export const actions: Actions = {
	default: createStudentAction
};
