import type { Actions, PageServerLoad } from './$types';
import { createCollegeAction } from '../../../../../lib/server/college-actions';
import { requireSuperAdmin } from '../../../../../lib/server/admin';

export const load: PageServerLoad = async (event) => {
	const context = await requireSuperAdmin(event);
	return { university: context.university };
};

export const actions: Actions = {
	create: createCollegeAction
};
