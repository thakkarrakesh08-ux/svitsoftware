import { error, redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { createSupabaseServerClient } from './supabase';
import { describeAuthError, isUnauthenticatedAuthError } from './auth-session';

export const ROLE_COOKIE = 'edutrack-role-assignment';

export interface RoleAssignment {
	id: string;
	universityId: string;
	universityName: string;
	role: string;
	college_id: string | null;
	department_id: string | null;
}

export interface PortalContext {
	supabase: SupabaseClient;
	user: { id: string; email: string };
	profile: UniversityProfile;
	university: University;
	roleAssignments: RoleAssignment[];
	selectedRoleId: string;
	role: string | null;
}

interface University {
	id: string;
	name: string;
	code: string;
	is_active: boolean;
	logo_path: string | null;
	address_line_1: string | null;
	address_line_2: string | null;
	city: string | null;
	state: string | null;
	country: string | null;
	pin_code: string | null;
	official_email: string | null;
	contact_number: string | null;
	website: string | null;
	establishment_date: string | null;
	description: string | null;
	primary_theme_color: string;
	secondary_theme_color: string;
}

interface UniversityProfile {
	id: string;
	full_name: string;
	email: string | null;
	is_active: boolean;
}

const roleAssignmentsSchema = z.array(
	z.object({
		id: z.string().uuid(),
		university_id: z.string().uuid()
	})
);
const universitySchema = z.object({
	id: z.string().uuid(),
	name: z.string(),
	code: z.string(),
	is_active: z.boolean(),
	logo_path: z.string().nullable(),
	address_line_1: z.string().nullable(),
	address_line_2: z.string().nullable(),
	city: z.string().nullable(),
	state: z.string().nullable(),
	country: z.string().nullable(),
	pin_code: z.string().nullable(),
	official_email: z.string().nullable(),
	contact_number: z.string().nullable(),
	website: z.string().nullable(),
	establishment_date: z.string().nullable(),
	description: z.string().nullable(),
	primary_theme_color: z.string(),
	secondary_theme_color: z.string()
});
const profileSchema = z.object({
	id: z.string().uuid(),
	full_name: z.string(),
	email: z.string().nullable(),
	is_active: z.boolean()
});
const universityChoicesSchema = z.array(
	z.object({
		id: z.string().uuid(),
		name: z.string(),
		is_active: z.boolean()
	})
);

export async function loadPortalContext(event: RequestEvent): Promise<PortalContext> {
	const auth = await event.locals.supabase.auth.getUser();
	if (auth.error && !isUnauthenticatedAuthError(auth.error)) {
		console.error(`Unable to verify Supabase session: ${describeAuthError(auth.error)}`);
		error(503, 'Unable to verify the Supabase session.');
	}
	if (!auth.data.user) {
		redirect(303, `/login?redirectTo=${encodeURIComponent(event.url.pathname)}`);
	}

	const expiryResult = await event.locals.supabase.rpc('expire_hod_appointments');
	if (expiryResult.error) error(503, `Unable to update expired HOD appointments: ${expiryResult.error.message}`);

	const rolesResult = await event.locals.supabase.rpc('active_user_role_assignments');

	if (rolesResult.error) error(503, `Unable to load role assignments: ${rolesResult.error.message}`);
	const parsedRoles = roleAssignmentsSchema.safeParse(rolesResult.data.map((r) => ({ id: r.id, university_id: r.university_id })));
	if (!parsedRoles.success) error(500, 'Role assignments have an unexpected data format.');
	const roleAssignments: RoleAssignment[] = rolesResult.data.map((r) => ({
		id: r.id,
		universityId: r.university_id,
		universityName: '',
		role: r.role,
		college_id: r.college_id,
		department_id: r.department_id
	}));
	if (!roleAssignments.length) redirect(303, '/unauthorized');

	const requestedRoleId = event.cookies.get(ROLE_COOKIE);
	const selectedRole =
		roleAssignments.find((assignment) => assignment.id === requestedRoleId) ?? roleAssignments[0];

	if (requestedRoleId !== selectedRole.id) {
		event.cookies.set(ROLE_COOKIE, selectedRole.id, {
			path: '/',
			httpOnly: true,
			sameSite: 'lax',
			secure: event.url.protocol === 'https:',
			maxAge: 60 * 60 * 24 * 30
		});
	}

	const supabase = createSupabaseServerClient(
		event.cookies,
		event.url.protocol === 'https:',
		selectedRole.id
	);
	event.locals.supabase = supabase;

	const [universityResult, profileResult, universitiesResult] = await Promise.all([
		supabase
			.from('universities')
			.select('id, name, code, is_active, logo_path, address_line_1, address_line_2, city, state, country, pin_code, official_email, contact_number, website, establishment_date, description, primary_theme_color, secondary_theme_color')
			.eq('id', selectedRole.universityId)
			.maybeSingle(),
		supabase
			.from('profiles')
			.select('id, full_name, email, is_active')
			.eq('id', auth.data.user.id)
			.maybeSingle(),
		supabase
			.from('universities')
			.select('id, name, is_active')
			.in(
				'id',
				[...new Set(roleAssignments.map((assignment) => assignment.universityId))]
			)
	]);

	if (universityResult.error) error(503, `Unable to load university: ${universityResult.error.message}`);
	if (profileResult.error) error(503, `Unable to load profile: ${profileResult.error.message}`);
	if (universitiesResult.error) error(503, `Unable to load universities: ${universitiesResult.error.message}`);
	const parsedUniversity = universitySchema.safeParse(universityResult.data);
	const parsedProfile = profileSchema.safeParse(profileResult.data);
	const parsedUniversities = universityChoicesSchema.safeParse(universitiesResult.data);
	if (!parsedUniversity.success || !parsedProfile.success || !parsedUniversities.success) {
		error(500, 'University or profile data has an unexpected format.');
	}
	if (!parsedUniversity.data.is_active || !parsedProfile.data.is_active) {
		redirect(303, '/unauthorized');
	}

	const activeUniversities = new Map(
		parsedUniversities.data
			.filter((university) => university.is_active)
			.map((university) => [university.id, university.name])
	);
	roleAssignments.forEach((assignment) => {
		const universityName = activeUniversities.get(assignment.universityId);
		if (universityName) assignment.universityName = universityName;
	});

	return {
		supabase,
		user: { id: auth.data.user.id, email: auth.data.user.email ?? '' },
		profile: parsedProfile.data,
		university: parsedUniversity.data,
		roleAssignments,
		selectedRoleId: selectedRole.id,
		role: selectedRole.role
	};
}

export async function requireSuperAdmin(event: RequestEvent) {
	const context = await loadPortalContext(event);
	if (context.role !== 'university_admin') {
		redirect(303, '/unauthorized');
	}
	return context;
}

export function assertSameOrigin(event: RequestEvent) {
	const origin = event.request.headers.get('origin');
	if (!origin || origin !== event.url.origin) error(403, 'Cross-origin request rejected.');
}
