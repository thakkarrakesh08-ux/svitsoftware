import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { updateCollegeAction } from '../../../../../../lib/server/college-actions';
import { requireSuperAdmin } from '../../../../../../lib/server/admin';
import { collegeIdSchema } from '../../../../../../lib/server/schemas';
import {
	getCollegeRecord,
	listCollegePrincipals,
	signedLogoUrl
} from '../../../../../../lib/server/college-management';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await requireSuperAdmin(event);
	const id = collegeIdSchema.safeParse(event.params.id);
	if (!id.success) error(404, 'College not found.');
	const college = await getCollegeRecord(context.supabase, context.university.id, id.data);
	const [logoUrl, principals] = await Promise.all([
		signedLogoUrl(context.supabase, college.logo_path),
		listCollegePrincipals(context.supabase, context.university.id, college.id)
	]);
	return { college, logoUrl, principals };
};

export const actions: Actions = {
	update: updateCollegeAction
};
