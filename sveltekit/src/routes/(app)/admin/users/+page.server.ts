import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireSuperAdmin } from '../../../../lib/server/admin';
import {
	assignRoleAction,
	createRoleAction,
	createUserAccountAction,
	deleteUserAction,
	loadUsersPage,
	ROLE_CODES,
	sendPasswordResetAction,
	setMembershipActiveAction,
	setProfileActiveAction,
	setRoleActiveAction,
	toggleRolePermissionAction,
	updateUserProfileAction
} from '../../../../lib/server/users';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await requireSuperAdmin(event);
	try {
		const data = await loadUsersPage(
			context.supabase,
			context.university.id,
			event.url.searchParams.get('q') ?? '',
			event.url.searchParams.get('role') ?? 'all'
		);
		return {
			...data,
			roleCodes: [...ROLE_CODES],
			assignableRoleCodes: ROLE_CODES.filter((code) => code !== 'hod'),
			filters: {
				q: event.url.searchParams.get('q') ?? '',
				role: event.url.searchParams.get('role') ?? 'all'
			},
			university: context.university
		};
	} catch (cause) {
		error(503, `Unable to load users: ${cause instanceof Error ? cause.message : 'unknown error'}`);
	}
};

export const actions: Actions = {
	createUser: createUserAccountAction,
	sendPasswordReset: sendPasswordResetAction,
	assignRole: assignRoleAction,
	setMembershipActive: setMembershipActiveAction,
	setProfileActive: setProfileActiveAction,
	createRole: createRoleAction,
	setRoleActive: setRoleActiveAction,
	togglePermission: toggleRolePermissionAction,
	updateProfile: updateUserProfileAction,
	deleteUser: deleteUserAction
};
