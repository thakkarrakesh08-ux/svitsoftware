import type { LayoutServerLoad } from './$types';
import { loadPortalContext } from '../../lib/server/admin';

export const load: LayoutServerLoad = async (event) => {
	const context = await loadPortalContext(event);
	return {
		user: { id: context.user.id, email: context.user.email ?? '' },
		profile: context.profile,
		university: context.university,
		roleAssignments: context.roleAssignments,
		selectedRoleId: context.selectedRoleId,
		role: context.role
	};
};
