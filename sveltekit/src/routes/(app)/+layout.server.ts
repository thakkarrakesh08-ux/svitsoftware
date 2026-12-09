import type { LayoutServerLoad } from './$types';
import { requireSuperAdmin } from '../../lib/server/admin';

export const load: LayoutServerLoad = async (event) => {
	const context = await requireSuperAdmin(event);
	return {
		user: { id: context.user.id, email: context.user.email ?? '' },
		profile: context.profile,
		university: context.university,
		roleAssignments: context.roleAssignments,
		selectedRoleId: context.selectedRoleId
	};
};
