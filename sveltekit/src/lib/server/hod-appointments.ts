import { randomUUID } from 'node:crypto';
import { error, fail, redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { assertSameOrigin, loadPortalContext, type PortalContext } from './admin';
import { actionFail, textField, uuidOrNull } from './module-utils';

const DOCUMENT_BUCKET = 'hod-appointment-orders';
const MAX_DOCUMENT_SIZE = 10 * 1024 * 1024;
const allowedDocumentTypes = new Set(['application/pdf', 'image/jpeg', 'image/png']);

const appointmentRowSchema = z.object({
	id: z.string().uuid(),
	university_id: z.string().uuid(),
	college_id: z.string().uuid(),
	department_id: z.string().uuid(),
	faculty_profile_id: z.string().uuid().nullable(),
	user_id: z.string().uuid(),
	appointment_type: z.enum(['regular', 'acting', 'in_charge', 'temporary']),
	start_date: z.string(),
	end_date: z.string().nullable(),
	approval_status: z.enum(['draft', 'pending_approval', 'active', 'completed', 'cancelled']),
	principal_recommended_by: z.string().uuid().nullable(),
	principal_recommended_at: z.string().nullable(),
	principal_recommendation_note: z.string().nullable(),
	approved_by: z.string().uuid().nullable(),
	approved_at: z.string().nullable(),
	appointment_order_number: z.string().nullable(),
	appointment_document_path: z.string().nullable(),
	is_primary: z.boolean(),
	cross_department_requested: z.boolean(),
	cross_department_approved: z.boolean(),
	cross_department_reason: z.string().nullable(),
	multiple_departments_authorized: z.boolean(),
	multiple_departments_reason: z.string().nullable(),
	overlap_exception_authorized: z.boolean(),
	overlap_exception_reason: z.string().nullable(),
	last_rejection_reason: z.string().nullable(),
	parent_appointment_id: z.string().uuid().nullable(),
	change_type: z.enum(['appointment', 'renewal', 'transfer']),
	created_at: z.string()
});

const auditRowSchema = z.object({
	id: z.string().uuid(),
	actor_id: z.string().uuid().nullable(),
	action: z.string(),
	details: z.record(z.string(), z.unknown()),
	performed_at: z.string()
});

const collegeRowSchema = z.object({ id: z.string().uuid(), college_name: z.string() });
const departmentRowSchema = z.object({
	id: z.string().uuid(),
	department_name: z.string(),
	college_id: z.string().uuid()
});
const facultyProfileRowSchema = z.object({
	id: z.string().uuid(),
	profile_id: z.string().uuid().nullable(),
	employee_code: z.string().nullable(),
	full_name: z.string().nullable(),
	college_id: z.string().uuid(),
	primary_department_id: z.string().uuid().nullable()
});
const profileRowSchema = z.object({
	id: z.string().uuid(),
	full_name: z.string(),
	is_active: z.boolean(),
	account_status: z.string(),
	must_change_password: z.boolean().nullable().optional()
});
const facultyRoleRowSchema = z.object({
	user_id: z.string().uuid(),
	college_id: z.string().uuid(),
	department_id: z.string().uuid(),
	is_active: z.boolean()
});

const dateSchema = z.string().refine((value) => {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
	const date = new Date(`${value}T00:00:00.000Z`);
	return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}, 'Enter a valid date.');

type AppointmentRow = z.infer<typeof appointmentRowSchema>;

async function requireRole(event: RequestEvent, roles: string[]) {
	const context = await loadPortalContext(event);
	if (!context.role || !roles.includes(context.role)) redirect(303, '/unauthorized');
	return context;
}

async function requirePermission(context: PortalContext, permissionCode: string, collegeId?: string) {
	const permission = await context.supabase.rpc('user_has_permission', {
		p_user_id: context.user.id,
		p_permission_code: permissionCode,
		p_college_id: collegeId ?? null
	});
	if (permission.error) error(503, `Unable to verify ${permissionCode}: ${permission.error.message}`);
	return permission.data === true;
}

function parseAppointments(data: unknown) {
	const parsed = z.array(appointmentRowSchema).safeParse(data);
	if (!parsed.success) error(503, 'Appointment records have an unexpected data format.');
	return parsed.data;
}

async function loadOptions(context: PortalContext) {
	const [collegesResult, departmentsResult, facultyRolesResult, facultyProfilesResult] = await Promise.all([
		context.supabase
			.from('colleges')
			.select('id, college_name')
			.eq('university_id', context.university.id)
			.eq('is_active', true)
			.order('college_name'),
		context.supabase
			.from('departments')
			.select('id, department_name, college_id')
			.eq('university_id', context.university.id)
			.eq('is_active', true)
			.order('department_name'),
		context.supabase
			.from('user_roles')
			.select('user_id, college_id, department_id, is_active')
			.eq('university_id', context.university.id)
			.eq('role', 'faculty')
			.or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`),
		context.supabase
			.from('faculty_profiles')
			.select('id, profile_id, employee_code, full_name, college_id, primary_department_id')
			.eq('university_id', context.university.id)
			.eq('employment_status', 'Active')
			.order('full_name')
			.limit(1000)
	]);
	if (collegesResult.error) error(503, `Unable to load colleges: ${collegesResult.error.message}`);
	if (departmentsResult.error) error(503, `Unable to load departments: ${departmentsResult.error.message}`);
	if (facultyRolesResult.error) error(503, `Unable to load active Faculty memberships: ${facultyRolesResult.error.message}`);
	if (facultyProfilesResult.error) error(503, `Unable to load active Faculty records: ${facultyProfilesResult.error.message}`);

	const colleges = z.array(collegeRowSchema).safeParse(collegesResult.data);
	const departments = z.array(departmentRowSchema).safeParse(departmentsResult.data);
	const facultyRoles = z.array(facultyRoleRowSchema).safeParse(facultyRolesResult.data);
	const facultyProfiles = z.array(facultyProfileRowSchema).safeParse(facultyProfilesResult.data);
	if (!colleges.success || !departments.success || !facultyRoles.success || !facultyProfiles.success) {
		error(503, 'Appointment options have an unexpected data format.');
	}

	const userIds = [
		...new Set([
			...facultyRoles.data.map((row) => row.user_id),
			...facultyProfiles.data.flatMap((profile) => (profile.profile_id ? [profile.profile_id] : []))
		])
	];

	let profiles: Array<z.infer<typeof profileRowSchema>> = [];
	if (userIds.length) {
		const profilesResult = await context.supabase
			.from('profiles')
			.select('id, full_name, is_active, account_status, must_change_password')
			.in('id', userIds);
		if (profilesResult.error) error(503, `Unable to load Faculty accounts: ${profilesResult.error.message}`);
		const parsedProfiles = z.array(profileRowSchema).safeParse(profilesResult.data);
		if (!parsedProfiles.success) error(503, 'Faculty accounts have an unexpected data format.');
		profiles = parsedProfiles.data;
	}

	const profilesById = new Map(profiles.map((profile) => [profile.id, profile]));
	const profileById = (id: string | null) => (id ? profilesById.get(id) ?? null : null);

	// Faculty logins, grouped by their college membership. Include inactive role
	// rows so the UI can explain "not selectable" instead of showing an empty list.
	const memberships = new Map<string, { userId: string; collegeId: string; departmentIds: Set<string>; hasActiveRole: boolean }>();
	for (const role of facultyRoles.data) {
		const key = `${role.user_id}:${role.college_id}`;
		const membership = memberships.get(key) ?? {
			userId: role.user_id,
			collegeId: role.college_id,
			departmentIds: new Set<string>(),
			hasActiveRole: false
		};
		membership.departmentIds.add(role.department_id);
		membership.hasActiveRole = membership.hasActiveRole || role.is_active;
		memberships.set(key, membership);
	}

	// Faculty master rows linked to a login, grouped by login + college.
	const facultyIdsByUserCollege = new Map<string, string[]>();
	const facultyByUserCollege = new Map<string, z.infer<typeof facultyProfileRowSchema>>();
	for (const profile of facultyProfiles.data) {
		if (!profile.profile_id) continue;
		const key = `${profile.profile_id}:${profile.college_id}`;
		const ids = facultyIdsByUserCollege.get(key) ?? [];
		ids.push(profile.id);
		facultyIdsByUserCollege.set(key, ids);
		if (!facultyByUserCollege.has(key)) facultyByUserCollege.set(key, profile);
	}

	type FacultyOption = {
		id: string;
		/** Value submitted by the form; a Faculty master id or `user:<login id>`. */
		selectionValue: string;
		userId: string | null;
		profileId: string | null;
		facultyProfileId: string | null;
		fullName: string;
		employeeCode: string | null;
		collegeId: string;
		departmentIds: string[];
		eligible: boolean;
		reason: string | null;
	};

	const faculty: FacultyOption[] = [];
	const usedFacultyIds = new Set<string>();
	const addCandidate = (candidate: FacultyOption) => {
		faculty.push(candidate);
		if (candidate.facultyProfileId) usedFacultyIds.add(candidate.facultyProfileId);
	};

	for (const membership of memberships.values()) {
		const userProfile = profileById(membership.userId);
		const key = `${membership.userId}:${membership.collegeId}`;
		const facultyProfile = facultyByUserCollege.get(key) ?? null;
		const base = {
			id: facultyProfile?.id ?? `user:${membership.userId}:${membership.collegeId}`,
			selectionValue: facultyProfile?.id ?? `user:${membership.userId}`,
			userId: membership.userId,
			profileId: membership.userId,
			facultyProfileId: facultyProfile?.id ?? null,
			fullName: facultyProfile?.full_name || userProfile?.full_name || 'Faculty member',
			employeeCode: facultyProfile?.employee_code ?? null,
			collegeId: membership.collegeId,
			departmentIds: [...membership.departmentIds]
		};
		// A login with an active Faculty role is sufficient; a linked Faculty
		// master record only contributes the employee code and full name.
		// Newly provisioned accounts keep the Faculty role inactive until the
		// password setup completes, but they should still be selectable for HOD
		// appointment planning.
		const accountReady = Boolean(
			userProfile &&
				userProfile.is_active &&
				(userProfile.account_status === 'active' || userProfile.must_change_password)
		);
		if (userProfile && (membership.hasActiveRole || accountReady)) {
			addCandidate({
				...base,
				eligible: true,
				reason:
					!membership.hasActiveRole && userProfile.must_change_password
						? 'Password setup is pending; the Faculty role will activate after setup.'
						: null
			});
			for (const id of facultyIdsByUserCollege.get(key) ?? []) usedFacultyIds.add(id);
			continue;
		}
		addCandidate({
			...base,
			eligible: false,
			reason: !userProfile
				? 'The linked login account no longer exists.'
				: !userProfile.is_active
					? 'The linked login account is inactive.'
					: !membership.hasActiveRole
						? 'The Faculty role is inactive for this college.'
						: 'The linked login account has not completed password setup.'
		});
		for (const id of facultyIdsByUserCollege.get(key) ?? []) usedFacultyIds.add(id);
	}

	// Show remaining active Faculty master records even when they cannot be
	// selected yet, so administrators can see why the list is empty.
	for (const facultyProfile of facultyProfiles.data) {
		if (usedFacultyIds.has(facultyProfile.id)) continue;
		const userProfile = facultyProfile.profile_id ? profilesById.get(facultyProfile.profile_id) : null;
		let reason: string;
		if (!facultyProfile.profile_id) {
			reason = 'No login account is linked to this Faculty record.';
		} else if (!userProfile) {
			reason = 'The linked login account is inactive or has not completed password setup.';
		} else if (!userProfile.is_active) {
			reason = 'The linked login account is inactive.';
		} else if (userProfile.account_status !== 'active') {
			reason = 'The linked login account has not completed password setup.';
		} else if (!memberships.has(`${facultyProfile.profile_id}:${facultyProfile.college_id}`)) {
			reason = 'The linked login account has no active Faculty role for this college.';
		} else {
			reason = 'The linked login account is scoped to a different college.';
		}

		const departmentIds = new Set<string>();
		for (const membership of memberships.values()) {
			if (membership.userId !== facultyProfile.profile_id) continue;
			if (membership.collegeId !== facultyProfile.college_id) continue;
			for (const departmentId of membership.departmentIds) departmentIds.add(departmentId);
		}
		if (!departmentIds.size && facultyProfile.primary_department_id) {
			departmentIds.add(facultyProfile.primary_department_id);
		}

		addCandidate({
			id: facultyProfile.id,
			selectionValue: facultyProfile.id,
			userId: facultyProfile.profile_id,
			profileId: facultyProfile.profile_id,
			facultyProfileId: facultyProfile.id,
			fullName: facultyProfile.full_name || userProfile?.full_name || 'Faculty member',
			employeeCode: facultyProfile.employee_code,
			collegeId: facultyProfile.college_id,
			departmentIds: [...departmentIds],
			eligible: false,
			reason
		});
	}

	faculty.sort(
		(a, b) => Number(b.eligible) - Number(a.eligible) || a.fullName.localeCompare(b.fullName)
	);

	return { colleges: colleges.data, departments: departments.data, faculty };
}

async function loadAppointmentRows(context: PortalContext, filterStatus?: string) {
	let query = context.supabase
		.from('hod_appointments')
		.select('*')
		.eq('university_id', context.university.id)
		.order('created_at', { ascending: false })
		.limit(300);
	if (filterStatus && filterStatus !== 'all') query = query.eq('approval_status', filterStatus);
	const result = await query;
	if (result.error) error(503, `Unable to load HOD appointments: ${result.error.message}`);
	return parseAppointments(result.data);
}

export async function loadHodAppointmentsPage(event: RequestEvent) {
	const context = await requireRole(event, ['university_admin']);
	const canView = await requirePermission(context, 'hod_appointment.view');
	if (!canView) error(403, 'You do not have permission to view HOD appointments.');
	const canManage = await requirePermission(context, 'hod_appointment.manage');
	const requestedStatus = event.url.searchParams.get('status') ?? 'all';
	const status = z.enum(['all', 'draft', 'pending_approval', 'active', 'completed', 'cancelled'])
		.safeParse(requestedStatus);
	if (!status.success) error(400, 'Invalid appointment status filter.');
	const [appointments, options] = await Promise.all([
		loadAppointmentRows(context, status.data),
		loadOptions(context)
	]);

	let principalApprovalRequired = true;
	if (canManage) {
		const settings = await context.supabase
			.from('hod_appointment_settings')
			.select('principal_approval_required')
			.eq('university_id', context.university.id)
			.maybeSingle();
		if (settings.error) error(503, `Unable to load appointment policy: ${settings.error.message}`);
		if (settings.data) principalApprovalRequired = settings.data.principal_approval_required;
	}

	return {
		appointments,
		options,
		university: context.university,
		canManage,
		principalApprovalRequired,
		status: status.data
	};
}

export async function loadNewHodAppointmentPage(event: RequestEvent) {
	const context = await requireRole(event, ['university_admin']);
	const canManage = await requirePermission(context, 'hod_appointment.manage');
	if (!canManage) error(403, 'You do not have permission to create HOD appointments.');
	const options = await loadOptions(context);
	const parentId = uuidOrNull(event.url.searchParams.get('parent'));
	const changeType = event.url.searchParams.get('change');
	if (changeType && !['renewal', 'transfer'].includes(changeType)) {
		error(400, 'Invalid appointment change type.');
	}
	let parent: AppointmentRow | null = null;
	if (parentId) {
		const result = await context.supabase
			.from('hod_appointments')
			.select('*')
			.eq('id', parentId)
			.eq('university_id', context.university.id)
			.maybeSingle();
		if (result.error) error(503, `Unable to load prior appointment: ${result.error.message}`);
		if (!result.data) error(404, 'Prior appointment not found.');
		parent = appointmentRowSchema.parse(result.data);
		if (parent.approval_status !== 'active') error(400, 'Only active appointments can be renewed or transferred.');
	}
	const settings = await context.supabase
		.from('hod_appointment_settings')
		.select('principal_approval_required')
		.eq('university_id', context.university.id)
		.maybeSingle();
	if (settings.error) error(503, `Unable to load appointment policy: ${settings.error.message}`);

	return {
		options,
		university: context.university,
		principalApprovalRequired: settings.data?.principal_approval_required ?? true,
		parent,
		changeType: parent ? changeType ?? 'renewal' : 'appointment'
	};
}

async function loadAppointment(context: PortalContext, id: string) {
	const result = await context.supabase
		.from('hod_appointments')
		.select('*')
		.eq('id', id)
		.eq('university_id', context.university.id)
		.maybeSingle();
	if (result.error) error(503, `Unable to load appointment: ${result.error.message}`);
	if (!result.data) error(404, 'HOD appointment not found.');
	return appointmentRowSchema.parse(result.data);
}

async function loadAppointmentEvents(context: PortalContext, id: string) {
	const result = await context.supabase
		.from('hod_appointment_audit_logs')
		.select('id, actor_id, action, details, performed_at')
		.eq('appointment_id', id)
		.order('performed_at', { ascending: false });
	if (result.error) error(503, `Unable to load appointment history: ${result.error.message}`);
	const parsed = z.array(auditRowSchema).safeParse(result.data);
	if (!parsed.success) error(503, 'Appointment history has an unexpected data format.');
	return parsed.data;
}

export async function loadHodAppointmentDetailPage(event: RequestEvent, id: string) {
	const context = await requireRole(event, ['university_admin']);
	const canView = await requirePermission(context, 'hod_appointment.view');
	if (!canView) error(403, 'You do not have permission to view HOD appointments.');
	const canManage = await requirePermission(context, 'hod_appointment.manage');
	const appointment = await loadAppointment(context, id);
	const [events, options] = await Promise.all([
		loadAppointmentEvents(context, id),
		loadOptions(context)
	]);
	let documentUrl: string | null = null;
	if (appointment.appointment_document_path) {
		const signed = await context.supabase.storage
			.from(DOCUMENT_BUCKET)
			.createSignedUrl(appointment.appointment_document_path, 300);
		if (signed.error) error(503, `Unable to access the appointment order document: ${signed.error.message}`);
		documentUrl = signed.data.signedUrl;
	}
	return {
		appointment,
		events,
		options,
		documentUrl,
		canManage,
		university: context.university,
		principalApprovalRequired: (await loadPrincipalApprovalPolicy(context, appointment.university_id))
	};
}

export async function loadEditHodAppointmentPage(event: RequestEvent, id: string) {
	const context = await requireRole(event, ['university_admin']);
	const canManage = await requirePermission(context, 'hod_appointment.manage');
	if (!canManage) error(403, 'You do not have permission to edit HOD appointments.');
	const [appointment, options] = await Promise.all([
		loadAppointment(context, id),
		loadOptions(context)
	]);
	if (!['draft', 'pending_approval'].includes(appointment.approval_status)) {
		error(400, 'Only draft or pending appointments can be edited.');
	}
	return { appointment, options, university: context.university };
}

async function loadPrincipalApprovalPolicy(context: PortalContext, universityId: string) {
	const result = await context.supabase
		.from('hod_appointment_settings')
		.select('principal_approval_required')
		.eq('university_id', universityId)
		.maybeSingle();
	if (result.error) error(503, `Unable to load appointment policy: ${result.error.message}`);
	return result.data?.principal_approval_required ?? true;
}

async function uploadOrderDocument(context: PortalContext, formData: FormData, appointmentId: string, collegeId: string) {
	const value = formData.get('appointment_document');
	if (value === null || (value instanceof File && value.size === 0)) return null;
	if (!(value instanceof File)) return { error: 'Select a valid appointment order document.' } as const;
	if (value.size > MAX_DOCUMENT_SIZE) return { error: 'The appointment order document must be 10 MB or smaller.' } as const;
	if (!allowedDocumentTypes.has(value.type)) {
		return { error: 'Appointment order documents must be PDF, JPEG, or PNG files.' } as const;
	}

	const safeName = value.name.replace(/[^\w.-]/g, '_').slice(-100) || 'appointment-order';
	const path = `${context.university.id}/${collegeId}/${appointmentId}/${randomUUID()}-${safeName}`;
	const upload = await context.supabase.storage
		.from(DOCUMENT_BUCKET)
		.upload(path, value, { contentType: value.type, upsert: false });
	if (upload.error) return { error: `Unable to upload appointment order document: ${upload.error.message}` } as const;
	return { path } as const;
}

async function removeUploadedDocument(context: PortalContext, path: string | null) {
	if (!path) return;
	const result = await context.supabase.storage.from(DOCUMENT_BUCKET).remove([path]);
	if (result.error) console.error(`Unable to remove unused HOD appointment document: ${result.error.message}`);
}

const facultyLoginReferencePattern = /^user:([0-9a-f-]{36})$/i;

const createAppointmentSchema = z.object({
	collegeId: z.string().uuid(),
	departmentId: z.string().uuid(),
	facultyReference: z.string().trim().min(1, 'Select an active Faculty member.'),
	appointmentType: z.enum(['regular', 'acting', 'in_charge', 'temporary']),
	startDate: dateSchema,
	endDate: z.union([dateSchema, z.literal('')]).transform((value) => value || null),
	isPrimary: z.boolean(),
	orderNumber: z.string().trim().max(120),
	approvalStatus: z.enum(['draft', 'pending_approval']),
	crossDepartmentRequested: z.boolean(),
	crossDepartmentReason: z.string().trim().max(1000),
	parentAppointmentId: z.string().uuid().nullable(),
	changeType: z.enum(['appointment', 'renewal', 'transfer'])
}).refine((value) => !value.endDate || value.endDate >= value.startDate, {
	message: 'End date cannot be before start date.',
	path: ['endDate']
}).refine((value) => !value.crossDepartmentRequested || value.crossDepartmentReason.length > 0, {
	message: 'Enter a reason for the cross-department appointment.',
	path: ['crossDepartmentReason']
}).refine(
	(value) => facultyLoginReferencePattern.test(value.facultyReference) || z.string().uuid().safeParse(value.facultyReference).success,
	{ message: 'Select an active Faculty member.', path: ['facultyReference'] }
);

function parseFacultyReference(value: string) {
	const loginMatch = facultyLoginReferencePattern.exec(value);
	if (loginMatch) return { userId: loginMatch[1], facultyProfileId: null } as const;
	return { userId: null, facultyProfileId: value } as const;
}

function parseCreateAppointment(formData: FormData) {
	return createAppointmentSchema.safeParse({
		collegeId: textField(formData, 'college_id'),
		departmentId: textField(formData, 'department_id'),
		facultyReference: textField(formData, 'faculty_reference'),
		appointmentType: textField(formData, 'appointment_type'),
		startDate: textField(formData, 'start_date'),
		endDate: textField(formData, 'end_date'),
		isPrimary: textField(formData, 'is_primary') === 'true',
		orderNumber: textField(formData, 'appointment_order_number'),
		approvalStatus: textField(formData, 'approval_status'),
		crossDepartmentRequested: textField(formData, 'cross_department_requested') === 'true',
		crossDepartmentReason: textField(formData, 'cross_department_reason'),
		parentAppointmentId: uuidOrNull(formData.get('parent_appointment_id')),
		changeType: textField(formData, 'change_type') || 'appointment'
	});
}

export async function createHodAppointmentAction(event: RequestEvent) {
	assertSameOrigin(event);
	const context = await requireRole(event, ['university_admin']);
	const canManage = await requirePermission(context, 'hod_appointment.manage');
	if (!canManage) return fail(403, { error: 'You do not have permission to create HOD appointments.' });
	const formData = await event.request.formData();
	const parsed = parseCreateAppointment(formData);
	if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check appointment details.' });
	const id = randomUUID();
	const uploaded = await uploadOrderDocument(context, formData, id, parsed.data.collegeId);
	if (uploaded && 'error' in uploaded) return fail(400, { error: uploaded.error });
	const documentPath = uploaded?.path ?? null;
	const faculty = parseFacultyReference(parsed.data.facultyReference);

	const result = await context.supabase.rpc('create_hod_appointment', {
		p_id: id,
		p_university_id: context.university.id,
		p_college_id: parsed.data.collegeId,
		p_department_id: parsed.data.departmentId,
		p_faculty_profile_id: faculty.facultyProfileId,
		p_user_id: faculty.userId,
		p_appointment_type: parsed.data.appointmentType,
		p_start_date: parsed.data.startDate,
		p_end_date: parsed.data.endDate,
		p_is_primary: parsed.data.isPrimary,
		p_appointment_order_number: parsed.data.orderNumber || null,
		p_appointment_document_path: documentPath,
		p_approval_status: parsed.data.approvalStatus,
		p_cross_department_requested: parsed.data.crossDepartmentRequested,
		p_cross_department_reason: parsed.data.crossDepartmentReason || null,
		p_parent_appointment_id: parsed.data.parentAppointmentId,
		p_change_type: parsed.data.changeType
	});
	if (result.error) {
		await removeUploadedDocument(context, documentPath);
		return actionFail(result.error);
	}
	redirect(303, `/admin/hod-appointments/${id}?success=created`);
}

export async function updateHodAppointmentAction(event: RequestEvent) {
	assertSameOrigin(event);
	const context = await requireRole(event, ['university_admin']);
	const canManage = await requirePermission(context, 'hod_appointment.manage');
	if (!canManage) return fail(403, { error: 'You do not have permission to edit HOD appointments.' });
	const formData = await event.request.formData();
	const id = uuidOrNull(formData.get('id'));
	if (!id) return fail(400, { error: 'Select a valid appointment.' });
	const parsed = parseCreateAppointment(formData);
	if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check appointment details.' });
	const current = await loadAppointment(context, id);
	const uploaded = await uploadOrderDocument(context, formData, id, current.college_id);
	if (uploaded && 'error' in uploaded) return fail(400, { error: uploaded.error });
	const documentPath = uploaded?.path ?? current.appointment_document_path;

	const result = await context.supabase.rpc('update_hod_appointment', {
		p_id: id,
		p_appointment_type: parsed.data.appointmentType,
		p_start_date: parsed.data.startDate,
		p_end_date: parsed.data.endDate,
		p_is_primary: parsed.data.isPrimary,
		p_appointment_order_number: parsed.data.orderNumber || null,
		p_appointment_document_path: documentPath,
		p_approval_status: parsed.data.approvalStatus
	});
	if (result.error) {
		await removeUploadedDocument(context, uploaded?.path ?? null);
		return actionFail(result.error);
	}
	redirect(303, `/admin/hod-appointments/${id}?success=updated`);
}

export async function approveHodAppointmentAction(event: RequestEvent) {
	assertSameOrigin(event);
	const context = await requireRole(event, ['university_admin']);
	const canManage = await requirePermission(context, 'hod_appointment.manage');
	if (!canManage) return fail(403, { error: 'You do not have permission to approve HOD appointments.' });
	const formData = await event.request.formData();
	const id = uuidOrNull(formData.get('id'));
	if (!id) return fail(400, { error: 'Select a valid appointment.' });
	const result = await context.supabase.rpc('approve_hod_appointment', {
		p_id: id,
		p_cross_department_approved: textField(formData, 'cross_department_approved') === 'true',
		p_cross_department_reason: textField(formData, 'cross_department_reason') || null,
		p_multiple_departments_authorized: textField(formData, 'multiple_departments_authorized') === 'true',
		p_multiple_departments_reason: textField(formData, 'multiple_departments_reason') || null,
		p_overlap_exception_authorized: textField(formData, 'overlap_exception_authorized') === 'true',
		p_overlap_exception_reason: textField(formData, 'overlap_exception_reason') || null
	});
	if (result.error) return actionFail(result.error);
	redirect(303, `/admin/hod-appointments/${id}?success=approved`);
}

export async function rejectHodAppointmentAction(event: RequestEvent) {
	assertSameOrigin(event);
	const context = await requireRole(event, ['university_admin']);
	const canManage = await requirePermission(context, 'hod_appointment.manage');
	if (!canManage) return fail(403, { error: 'You do not have permission to reject HOD appointments.' });
	const formData = await event.request.formData();
	const id = uuidOrNull(formData.get('id'));
	const reason = textField(formData, 'reason');
	if (!id || !reason) return fail(400, { error: 'Select an appointment and enter a rejection reason.' });
	const result = await context.supabase.rpc('reject_hod_appointment', { p_id: id, p_reason: reason });
	if (result.error) return actionFail(result.error);
	redirect(303, `/admin/hod-appointments/${id}?success=rejected`);
}

export async function cancelHodAppointmentAction(event: RequestEvent) {
	assertSameOrigin(event);
	const context = await requireRole(event, ['university_admin']);
	const canManage = await requirePermission(context, 'hod_appointment.manage');
	if (!canManage) return fail(403, { error: 'You do not have permission to cancel HOD appointments.' });
	const formData = await event.request.formData();
	const id = uuidOrNull(formData.get('id'));
	const reason = textField(formData, 'reason');
	if (!id || !reason) return fail(400, { error: 'Select an appointment and enter a cancellation reason.' });
	const result = await context.supabase.rpc('cancel_hod_appointment', { p_id: id, p_reason: reason });
	if (result.error) return actionFail(result.error);
	redirect(303, `/admin/hod-appointments/${id}?success=cancelled`);
}

export async function setHodAppointmentPolicyAction(event: RequestEvent) {
	assertSameOrigin(event);
	const context = await requireRole(event, ['university_admin']);
	const canManage = await requirePermission(context, 'hod_appointment.manage');
	if (!canManage) return fail(403, { error: 'You do not have permission to change appointment policy.' });
	const formData = await event.request.formData();
	const required = textField(formData, 'principal_approval_required');
	if (required !== 'true' && required !== 'false') {
		return fail(400, { error: 'Choose whether Principal approval is required.' });
	}
	const result = await context.supabase.rpc('set_hod_appointment_policy', {
		p_university_id: context.university.id,
		p_principal_approval_required: required === 'true'
	});
	if (result.error) return actionFail(result.error);
	redirect(303, '/admin/hod-appointments?success=policy');
}

export async function loadPrincipalHodAppointmentsPage(event: RequestEvent) {
	const context = await requireRole(event, ['principal']);
	const collegeId = context.roleAssignments.find((role) => role.id === context.selectedRoleId)?.college_id;
	if (!collegeId) error(403, 'A college-scoped Principal role is required.');
	const canRecommend = await requirePermission(context, 'hod_appointment.recommend', collegeId);
	if (!canRecommend) error(403, 'You do not have permission to recommend HOD appointments.');
	const result = await context.supabase
		.from('hod_appointments')
		.select('*')
		.eq('university_id', context.university.id)
		.eq('college_id', collegeId)
		.eq('approval_status', 'pending_approval')
		.order('created_at', { ascending: false });
	if (result.error) error(503, `Unable to load appointment recommendations: ${result.error.message}`);
	const [appointments, options] = await Promise.all([
		Promise.resolve(parseAppointments(result.data)),
		loadOptions(context)
	]);
	return { appointments, options };
}

export async function recommendHodAppointmentAction(event: RequestEvent) {
	assertSameOrigin(event);
	const context = await requireRole(event, ['principal']);
	const formData = await event.request.formData();
	const id = uuidOrNull(formData.get('id'));
	const note = textField(formData, 'recommendation_note');
	if (!id || !note) return fail(400, { error: 'Select an appointment and enter a recommendation.' });
	const result = await context.supabase.rpc('recommend_hod_appointment', {
		p_id: id,
		p_recommendation_note: note
	});
	if (result.error) return actionFail(result.error);
	redirect(303, '/principal/hod-appointments?success=recommended');
}
