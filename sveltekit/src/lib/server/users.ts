import { fail, redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { randomBytes } from 'node:crypto';
import { PUBLIC_SITE_URL } from '$app/env/public';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { actionFail, formContext, textField, uuidOrNull } from './module-utils';
import { createSupabaseAdminClient } from './supabase';

export const ROLE_CODES = ['university_admin', 'principal', 'hod', 'faculty', 'student'] as const;
export type RoleCode = (typeof ROLE_CODES)[number];

const roleCodeSchema = z.enum(ROLE_CODES);
const uuidSchema = z.string().uuid();
type AdminContext = Awaited<ReturnType<typeof formContext>>;
type ScopeValidation = { message: string } | { dbError: { code?: string; message: string } } | null;

export type UserRow = {
	id: string;
	full_name: string;
	email: string | null;
	is_active: boolean;
	account_status: string | null;
	must_change_password: boolean;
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

async function validateMembershipScope(
	supabase: AdminContext['supabase'],
	universityId: string,
	role: RoleCode,
	collegeId: string | null,
	departmentId: string | null
): Promise<ScopeValidation> {
	if (role === 'university_admin') {
		return collegeId || departmentId
			? { message: 'University Admin membership must not be scoped to a college or department.' }
			: null;
	}
	if (!collegeId) return { message: `${role.replaceAll('_', ' ')} membership requires a college.` };
	if (role === 'principal' && departmentId) {
		return { message: 'Principal membership must be scoped to a college, not a department.' };
	}
	if ((role === 'hod' || role === 'faculty') && !departmentId) {
		return { message: 'HOD and Faculty memberships require a department.' };
	}

	const collegeResult = await supabase
		.from('colleges')
		.select('id')
		.eq('id', collegeId)
		.eq('university_id', universityId)
		.eq('is_active', true)
		.maybeSingle();
	if (collegeResult.error) return { dbError: collegeResult.error };
	if (!collegeResult.data) return { message: 'Select an active college in this university.' };

	if (departmentId) {
		const departmentResult = await supabase
			.from('departments')
			.select('id')
			.eq('id', departmentId)
			.eq('college_id', collegeId)
			.eq('university_id', universityId)
			.eq('is_active', true)
			.maybeSingle();
		if (departmentResult.error) return { dbError: departmentResult.error };
		if (!departmentResult.data) return { message: 'Select an active department in the selected college.' };
	}

	return null;
}

export async function createUserAccountAction(event: RequestEvent) {
	const context = await formContext(event);
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const formData = await event.request.formData();
	const parsed = z
		.object({
			full_name: z.string().trim().min(1, 'Enter the user’s name.').max(120),
			email: z.string().trim().email('Enter a valid email address.').max(254),
			role: roleCodeSchema
		})
		.safeParse({
			full_name: textField(formData, 'full_name'),
			email: textField(formData, 'email').toLowerCase(),
			role: textField(formData, 'role')
		});
	if (!parsed.success) {
		return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the account details.' });
	}
	if (parsed.data.role === 'hod') {
		return fail(400, { error: 'HOD roles can only be assigned through an approved HOD appointment.' });
	}
	const collegeValue = textField(formData, 'college_id');
	const departmentValue = textField(formData, 'department_id');
	if (
		(collegeValue && !uuidSchema.safeParse(collegeValue).success) ||
		(departmentValue && !uuidSchema.safeParse(departmentValue).success)
	) {
		return fail(400, { error: 'Select a valid college and department.' });
	}
	const collegeId = collegeValue || null;
	const departmentId = departmentValue || null;

	const scopeValidation = await validateMembershipScope(
		context.supabase,
		context.university.id,
		parsed.data.role,
		collegeId,
		departmentId
	);
	if (scopeValidation && 'dbError' in scopeValidation) return actionFail(scopeValidation.dbError);
	if (scopeValidation) return fail(400, { error: scopeValidation.message });

	let admin: SupabaseClient;
	try {
		admin = createSupabaseAdminClient();
	} catch {
		return fail(503, { error: 'Account creation is unavailable until the server Auth key is configured.' });
	}

	const roleResult = await context.supabase
		.from('roles')
		.select('id')
		.eq('university_id', context.university.id)
		.eq('role_code', parsed.data.role)
		.maybeSingle();
	if (roleResult.error) return actionFail(roleResult.error);

	const temporaryPassword = randomBytes(24).toString('base64url');
	const { data: created, error: createError } = await admin.auth.admin.createUser({
		email: parsed.data.email,
		password: temporaryPassword,
		email_confirm: true,
		user_metadata: { full_name: parsed.data.full_name },
		app_metadata: { must_change_password: true }
	});
	if (createError || !created.user) {
		console.error(`Unable to create Auth account: ${createError?.message ?? 'missing user response'}`);
		return fail(400, { error: 'Unable to create the account. Check whether this email is already registered.' });
	}

	const userId = created.user.id;
	const profileRole = parsed.data.role === 'student'
		? null
		: parsed.data.role === 'university_admin'
			? 'admin'
			: parsed.data.role;
	const profileResult = await admin
		.from('profiles')
		.upsert(
			{
				id: userId,
				full_name: parsed.data.full_name,
				email: parsed.data.email,
				role: profileRole,
				university_id: context.university.id,
				college_id: collegeId,
				department_id: departmentId,
				is_active: true,
				account_status: 'invited',
				must_change_password: true,
				created_by: context.user.id
			},
			{ onConflict: 'id' }
		)
		.select('id')
		.maybeSingle();
	if (profileResult.error || !profileResult.data) {
		const cleanup = await admin.auth.admin.deleteUser(userId);
		if (cleanup.error) console.error(`Unable to clean up incomplete Auth account ${userId}: ${cleanup.error.message}`);
		if (profileResult.error) return actionFail(profileResult.error);
		return fail(500, { error: 'The account profile could not be created.' });
	}

	const membershipResult = await admin
		.from('user_roles')
		.insert({
			user_id: userId,
			university_id: context.university.id,
			college_id: collegeId,
			department_id: departmentId,
			role: parsed.data.role,
			...(roleResult.data ? { role_id: roleResult.data.id } : {}),
			is_active: false,
			is_primary: true,
			assigned_at: new Date().toISOString(),
			assigned_by: context.user.id
		})
		.select('id')
		.maybeSingle();
	if (membershipResult.error || !membershipResult.data) {
		const cleanup = await admin.auth.admin.deleteUser(userId);
		if (cleanup.error) console.error(`Unable to clean up incomplete Auth account ${userId}: ${cleanup.error.message}`);
		if (membershipResult.error) return actionFail(membershipResult.error);
		return fail(500, { error: 'The account role could not be assigned.' });
	}

	const pendingRoleResult = await admin
		.from('profiles')
		.update({ pending_user_role_id: membershipResult.data.id })
		.eq('id', userId)
		.select('id')
		.maybeSingle();
	if (pendingRoleResult.error || !pendingRoleResult.data) {
		const cleanup = await admin.auth.admin.deleteUser(userId);
		if (cleanup.error) console.error(`Unable to clean up incomplete Auth account ${userId}: ${cleanup.error.message}`);
		if (pendingRoleResult.error) return actionFail(pendingRoleResult.error);
		return fail(500, { error: 'The account setup could not be completed.' });
	}

	return {
		createdEmail: parsed.data.email,
		createdName: parsed.data.full_name,
		temporaryPassword
	};
}

export async function sendPasswordResetAction(event: RequestEvent) {
	const context = await formContext(event);
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const formData = await event.request.formData();
	const userId = uuidOrNull(formData.get('user_id'));
	if (!userId) return fail(400, { error: 'Select a valid user.' });
	if (!PUBLIC_SITE_URL) return fail(503, { error: 'Password reset email is not configured.' });

	const [profileResult, membershipResult] = await Promise.all([
		context.supabase.from('profiles').select('email').eq('id', userId).maybeSingle(),
		context.supabase
			.from('user_roles')
			.select('id')
			.eq('user_id', userId)
			.eq('university_id', context.university.id)
			.limit(1)
			.maybeSingle()
	]);
	if (profileResult.error) return actionFail(profileResult.error);
	if (membershipResult.error) return actionFail(membershipResult.error);
	if (!profileResult.data?.email || !membershipResult.data) {
		return fail(404, { error: 'User not found in this university or the account has no email.' });
	}

	const redirectTo = new URL('/auth/confirm', PUBLIC_SITE_URL).toString();
	const { error: resetError } = await context.supabase.auth.resetPasswordForEmail(
		profileResult.data.email,
		{ redirectTo }
	);
	if (resetError) {
		console.error(`Unable to send password reset email: ${resetError.message}`);
		return fail(503, { error: 'Unable to send the password reset email. Try again later.' });
	}
	redirect(303, '/admin/users?success=password-reset-sent');
}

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
			must_change_password: Boolean(profile.must_change_password),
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
	if (role.data === 'hod') {
		return fail(400, { error: 'HOD roles can only be assigned through an approved HOD appointment.' });
	}

	if (role.data === 'university_admin' && (collegeId || departmentId)) {
		return fail(400, { error: 'University Admin membership must not be scoped to a college or department.' });
	}
	if ((role.data === 'hod' || role.data === 'faculty') && !departmentId) {
		return fail(400, { error: 'HOD and Faculty memberships require a department.' });
	}
	if (role.data === 'principal' && !collegeId) {
		return fail(400, { error: 'Principal membership requires a college.' });
	}

	const targetProfile = await context.supabase
		.from('profiles')
		.select('must_change_password')
		.eq('id', userId)
		.maybeSingle();
	if (targetProfile.error) return actionFail(targetProfile.error);
	if (!targetProfile.data) return fail(404, { error: 'User profile not found.' });
	if (targetProfile.data.must_change_password) {
		return fail(400, { error: 'Complete the user’s password setup before assigning another role.' });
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

	const current = await context.supabase
		.from('user_roles')
		.select('role, user_id')
		.eq('id', id)
		.eq('university_id', context.university.id)
		.maybeSingle();
	if (current.error) return actionFail(current.error);
	if (!current.data) return fail(404, { error: 'Membership not found in this university.' });
	if (nextActive) {
		const profile = await context.supabase
			.from('profiles')
			.select('must_change_password')
			.eq('id', current.data.user_id)
			.maybeSingle();
		if (profile.error) return actionFail(profile.error);
		if (profile.data?.must_change_password) {
			return fail(400, { error: 'This account’s role activates automatically after its password is changed.' });
		}
	}

	if (!nextActive) {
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

export async function updateUserProfileAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const id = uuidOrNull(formData.get('id'));
	const fullName = textField(formData, 'full_name');
	const email = textField(formData, 'email');
	const mobileNumber = textField(formData, 'mobile_number');
	if (!id || !fullName) return fail(400, { error: 'User ID and full name are required.' });
	if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, { error: 'Invalid email format.' });

	let admin: SupabaseClient;
	try {
		admin = createSupabaseAdminClient();
	} catch {
		return fail(503, { error: 'Profile update is unavailable until the server Auth key is configured.' });
	}

	const result = await admin
		.from('profiles')
		.update({ full_name: fullName, email: email || null, mobile_number: mobileNumber || null })
		.eq('id', id)
		.select('id')
		.maybeSingle();
	if (result.error) return actionFail(result.error);
	if (!result.data) return fail(404, { error: 'User profile not found.' });
	redirect(303, '/admin/users?success=updated');
}

export async function deleteUserAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const id = uuidOrNull(formData.get('id'));
	if (!id) return fail(400, { error: 'Invalid user.' });
	if (id === context.user.id) return fail(400, { error: 'You cannot delete your own profile.' });

	let admin: SupabaseClient;
	try {
		admin = createSupabaseAdminClient();
	} catch {
		return fail(503, { error: 'User deletion is unavailable until the server Auth key is configured.' });
	}

	const { error: membershipError } = await admin
		.from('user_roles')
		.delete()
		.eq('user_id', id)
		.eq('university_id', context.university.id);
	if (membershipError) return actionFail(membershipError);

	const { error: profileError } = await admin
		.from('profiles')
		.delete()
		.eq('id', id);
	if (profileError) return actionFail(profileError);

	// Also delete the auth user
	const { error: authError } = await admin.auth.admin.deleteUser(id);
	if (authError) console.error(`Unable to delete Auth user ${id}: ${authError.message}`);

	redirect(303, '/admin/users?success=deleted');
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
