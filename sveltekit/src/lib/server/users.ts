import { fail, redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { actionFail, formContext, textField, uuidOrNull } from './module-utils';

export const ROLE_CODES = ['university_admin', 'principal', 'hod', 'faculty', 'student'] as const;
export type RoleCode = (typeof ROLE_CODES)[number];

const roleCodeSchema = z.enum(ROLE_CODES);
const uuidSchema = z.string().uuid();

export type UserRow = {
	id: string;
	full_name: string;
	email: string | null;
	is_active: boolean;
	account_status: string | null;
	mobile_number: string | null;
	memberships: Array<{
		id: string;
		role: string;
		college_id: string | null;
		college_name: string | null;
		department_id: string | null;
		department_name: string | null;
		is_active: boolean;
	}>;
};

export async function loadUsersPage(
	supabase: Awaited<ReturnType<typeof formContext>>['supabase'],
	universityId: string,
	q: string,
	roleFilter: string
) {
	const membershipsResult = await supabase
		.from('user_roles')
		.select('id, user_id, role, college_id, department_id, is_active')
		.eq('university_id', universityId)
		.order('created_at', { ascending: true });
	if (membershipsResult.error) throw membershipsResult.error;

	const memberships = membershipsResult.data ?? [];
	const userIds = [...new Set(memberships.map((m) => m.user_id))];

	const [profilesResult, collegesResult, departmentsResult] = await Promise.all([
		userIds.length
			? supabase.from('profiles').select('*').in('id', userIds)
			: Promise.resolve({ data: [], error: null }),
		supabase.from('colleges').select('id, college_name').eq('university_id', universityId).order('college_name'),
		supabase
			.from('departments')
			.select('id, department_name, college_id')
			.eq('university_id', universityId)
			.order('department_name')
	]);
	if (profilesResult.error) throw profilesResult.error;
	if (collegesResult.error) throw collegesResult.error;
	if (departmentsResult.error) throw departmentsResult.error;

	const collegeNames = new Map((collegesResult.data ?? []).map((c) => [c.id, c.college_name]));
	const departmentNames = new Map(
		(departmentsResult.data ?? []).map((d) => [d.id, d.department_name])
	);

	const byUser = new Map<string, UserRow>();
	for (const profile of (profilesResult.data ?? []) as Array<Record<string, unknown>>) {
		const id = String(profile.id);
		byUser.set(id, {
			id,
			full_name: String(profile.full_name ?? 'Unnamed user'),
			email: profile.email ? String(profile.email) : null,
			is_active: Boolean(profile.is_active),
			account_status: profile.account_status ? String(profile.account_status) : null,
			mobile_number: profile.mobile_number ? String(profile.mobile_number) : null,
			memberships: []
		});
	}
	for (const m of memberships) {
		const row = byUser.get(m.user_id);
		if (!row) continue;
		row.memberships.push({
			id: m.id,
			role: String(m.role),
			college_id: m.college_id ?? null,
			college_name: m.college_id ? collegeNames.get(m.college_id) ?? null : null,
			department_id: m.department_id ?? null,
			department_name: m.department_id ? departmentNames.get(m.department_id) ?? null : null,
			is_active: Boolean(m.is_active)
		});
	}

	let users = [...byUser.values()].sort((a, b) => a.full_name.localeCompare(b.full_name));
	if (roleFilter && roleFilter !== 'all') {
		users = users.filter((u) => u.memberships.some((m) => m.role === roleFilter));
	}
	const needle = q.trim().toLowerCase();
	if (needle) {
		users = users.filter(
			(u) =>
				u.full_name.toLowerCase().includes(needle) ||
				(u.email ?? '').toLowerCase().includes(needle)
		);
	}

	// Phase 4 dynamic roles/permissions are optional: degrade gracefully.
	let roles: Array<{ id: string; role_code: string; role_name: string; is_system_role: boolean; is_active: boolean }> = [];
	let permissions: Array<{ id: string; permission_code: string; permission_name: string; module_name: string }> = [];
	let rolePermissions: Array<{ role_id: string; permission_id: string; is_allowed: boolean }> = [];
	let permissionsAvailable = true;
	try {
		const [rolesResult, permissionsResult, rpResult] = await Promise.all([
			supabase
				.from('roles')
				.select('id, role_code, role_name, is_system_role, is_active')
				.eq('university_id', universityId)
				.order('role_name'),
			supabase
				.from('permissions')
				.select('id, permission_code, permission_name, module_name')
				.eq('is_active', true)
				.order('module_name')
				.order('permission_code'),
			supabase.from('role_permissions').select('role_id, permission_id, is_allowed')
		]);
		if (rolesResult.error || permissionsResult.error || rpResult.error) {
			permissionsAvailable = false;
		} else {
			roles = rolesResult.data ?? [];
			permissions = permissionsResult.data ?? [];
			rolePermissions = rpResult.data ?? [];
		}
	} catch {
		permissionsAvailable = false;
	}

	return {
		users,
		colleges: collegesResult.data ?? [],
		departments: departmentsResult.data ?? [],
		roles,
		permissions,
		rolePermissions,
		permissionsAvailable,
		counts: {
			users: byUser.size,
			activeMemberships: memberships.filter((m) => m.is_active).length,
			universityAdmins: memberships.filter((m) => m.role === 'university_admin' && m.is_active).length
		}
	};
}

export async function assignRoleAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const userId = uuidOrNull(formData.get('user_id'));
	const collegeId = uuidOrNull(formData.get('college_id'));
	const departmentId = uuidOrNull(formData.get('department_id'));
	const role = roleCodeSchema.safeParse(textField(formData, 'role'));
	if (!userId || !role.success) return fail(400, { error: 'Select a user and a valid role.' });

	if (role.data === 'university_admin' && (collegeId || departmentId)) {
		return fail(400, { error: 'University Admin membership must not be scoped to a college or department.' });
	}
	if ((role.data === 'hod' || role.data === 'faculty') && !departmentId) {
		return fail(400, { error: 'HOD and Faculty memberships require a department.' });
	}
	if (role.data === 'principal' && !collegeId) {
		return fail(400, { error: 'Principal membership requires a college.' });
	}

	// Link the Phase 4 dynamic role row when it exists for this university.
	let roleId: string | null = null;
	const roleResult = await context.supabase
		.from('roles')
		.select('id')
		.eq('university_id', context.university.id)
		.eq('role_code', role.data)
		.maybeSingle();
	if (!roleResult.error && roleResult.data) roleId = roleResult.data.id;

	const result = await context.supabase
		.from('user_roles')
		.insert({
			user_id: userId,
			university_id: context.university.id,
			college_id: collegeId,
			department_id: departmentId,
			role: role.data,
			...(roleId ? { role_id: roleId } : {}),
			is_active: true,
			assigned_by: context.user.id
		})
		.select('id')
		.maybeSingle();
	if (result.error) return actionFail(result.error);
	redirect(303, '/admin/users?success=assigned');
}

export async function setMembershipActiveAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const id = uuidOrNull(formData.get('id'));
	const nextActive = textField(formData, 'next_active') === 'true';
	if (!id) return fail(400, { error: 'Invalid membership.' });

	if (!nextActive) {
		const current = await context.supabase
			.from('user_roles')
			.select('role, user_id')
			.eq('id', id)
			.eq('university_id', context.university.id)
			.maybeSingle();
		if (current.error) return actionFail(current.error);
		if (!current.data) return fail(404, { error: 'Membership not found in this university.' });
		if (current.data.role === 'university_admin' && current.data.user_id === context.user.id) {
			return fail(400, { error: 'You cannot deactivate your own University Admin membership.' });
		}
		if (current.data.role === 'university_admin') {
			const others = await context.supabase
				.from('user_roles')
				.select('id', { count: 'exact', head: true })
				.eq('university_id', context.university.id)
				.eq('role', 'university_admin')
				.eq('is_active', true)
				.neq('id', id);
			if ((others.count ?? 0) < 1) {
				return fail(400, { error: 'At least one active University Admin must remain.' });
			}
		}
	}

	const result = await context.supabase
		.from('user_roles')
		.update({ is_active: nextActive })
		.eq('id', id)
		.eq('university_id', context.university.id)
		.select('id')
		.maybeSingle();
	if (result.error) return actionFail(result.error);
	if (!result.data) return fail(404, { error: 'Membership not found in this university.' });
	redirect(303, `/admin/users?success=${nextActive ? 'activated' : 'deactivated'}`);
}

export async function setProfileActiveAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const id = uuidOrNull(formData.get('id'));
	const nextActive = textField(formData, 'next_active') === 'true';
	if (!id) return fail(400, { error: 'Invalid user.' });
	if (!nextActive && id === context.user.id) {
		return fail(400, { error: 'You cannot deactivate your own profile.' });
	}
	const result = await context.supabase
		.from('profiles')
		.update({ is_active: nextActive })
		.eq('id', id)
		.select('id')
		.maybeSingle();
	if (result.error) return actionFail(result.error);
	if (!result.data) return fail(404, { error: 'User profile not found.' });
	redirect(303, `/admin/users?success=${nextActive ? 'activated' : 'deactivated'}`);
}

export async function createRoleAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const roleCode = textField(formData, 'role_code').toLowerCase();
	const roleName = textField(formData, 'role_name');
	const description = textField(formData, 'description');
	const parsed = z
		.object({
			role_code: z.string().regex(/^[a-z][a-z0-9_]{1,31}$/, 'Role code must start with a letter and use lowercase letters, digits or underscores.'),
			role_name: z.string().trim().min(1).max(120)
		})
		.safeParse({ role_code: roleCode, role_name: roleName });
	if (!parsed.success) {
		return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the role details.' });
	}
	const result = await context.supabase
		.from('roles')
		.insert({
			university_id: context.university.id,
			role_code: parsed.data.role_code,
			role_name: parsed.data.role_name,
			description: description || null,
			is_system_role: false,
			is_active: true,
			created_by: context.user.id
		})
		.select('id')
		.maybeSingle();
	if (result.error) {
		return actionFail(
			result.error,
			'The roles table is missing. Apply 202612090011_phase4_user_role_permission.sql first.'
		);
	}
	redirect(303, '/admin/users?success=role-created');
}

export async function setRoleActiveAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const id = uuidOrNull(formData.get('id'));
	const nextActive = textField(formData, 'next_active') === 'true';
	if (!id) return fail(400, { error: 'Invalid role.' });
	const result = await context.supabase
		.from('roles')
		.update({ is_active: nextActive })
		.eq('id', id)
		.eq('university_id', context.university.id)
		.select('id')
		.maybeSingle();
	if (result.error) return actionFail(result.error);
	if (!result.data) return fail(404, { error: 'Role not found in this university.' });
	redirect(303, '/admin/users?success=role-updated');
}

export async function toggleRolePermissionAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const roleId = uuidSchema.safeParse(textField(formData, 'role_id'));
	const permissionId = uuidSchema.safeParse(textField(formData, 'permission_id'));
	const allowed = textField(formData, 'allowed') === 'true';
	if (!roleId.success || !permissionId.success) return fail(400, { error: 'Invalid permission selection.' });

	const role = await context.supabase
		.from('roles')
		.select('id')
		.eq('id', roleId.data)
		.eq('university_id', context.university.id)
		.maybeSingle();
	if (role.error) return actionFail(role.error);
	if (!role.data) return fail(404, { error: 'Role not found in this university.' });

	const result = await context.supabase.from('role_permissions').upsert(
		{
			role_id: roleId.data,
			permission_id: permissionId.data,
			is_allowed: allowed,
			updated_by: context.user.id
		},
		{ onConflict: 'role_id,permission_id' }
	);
	if (result.error) return actionFail(result.error);
	redirect(303, '/admin/users?success=permission');
}
