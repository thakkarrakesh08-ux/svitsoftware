import { fail, redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { actionFail, formContext, textField, uuidOrNull, isValidDateRange, csvEscape, toCsv } from './module-utils';

import { FACULTY_STATUSES } from '#lib/faculty';

const optionalUuid = z
	.union([z.literal(''), z.string().uuid()])
	.optional()
	.default('');
const optionalText = (max: number) => z.string().trim().max(max).optional().default('');
const optionalEmail = z
	.union([z.literal(''), z.string().trim().email('Enter a valid email address.').max(254)])
	.optional()
	.default('');
const optionalDate = z.union([z.literal(''), z.iso.date()]).optional().default('');

export type FacultyMasterRow = {
	id: string;
	college_id: string | null;
	code: string;
	name: string;
	description: string | null;
	is_active: boolean;
	display_order: number;
};

type FacultyLoginOption = {
	id: string;
	fullName: string;
	email: string | null;
	collegeIds: string[];
	departmentIds: string[];
};

type FacultyOptions = {
	colleges: Array<{ id: string; college_name: string; college_code?: string; is_active?: boolean }>;
	departments: Array<{ id: string; department_name: string; college_id: string | null; is_active?: boolean }>;
	designations: FacultyMasterRow[];
	employmentTypes: FacultyMasterRow[];
	facultyUsers: FacultyLoginOption[];
};

const facultySchema = z.object({
	college_id: z.string().uuid('Select a college.'),
	first_name: z.string().trim().min(1, 'First name is required.').max(80),
	middle_name: optionalText(80),
	last_name: optionalText(80),
	employee_code: optionalText(60),
	gender: z.enum(['', 'male', 'female', 'other', 'prefer_not_to_say']).optional().default(''),
	date_of_birth: optionalDate,
	personal_email: optionalEmail,
	official_email: optionalEmail,
	mobile_number: optionalText(30),
	joining_date: optionalDate,
	confirmation_date: optionalDate,
	designation_id: optionalUuid,
	employment_type_id: optionalUuid,
	employment_status: z.enum(FACULTY_STATUSES).optional().default('Active'),
	primary_department_id: optionalUuid,
	profile_id: optionalUuid,
	emergency_contact_name: optionalText(120),
	emergency_contact_number: optionalText(30)
});

type FacultyRow = Record<string, unknown> & { id: string };

function normalizeMaster(row: any, codeKey: 'designation_code' | 'employment_type_code', nameKey: 'designation_name' | 'employment_type_name'): FacultyMasterRow {
	return {
		id: String(row.id),
		college_id: row.college_id ?? null,
		code: String(row[codeKey] ?? ''),
		name: String(row[nameKey] ?? ''),
		description: row.description ?? null,
		is_active: row.is_active !== false,
		display_order: Number(row.display_order ?? 0)
	};
}

function matchesCollegeScope(rowCollegeId: string | null, selectedCollegeId: string): boolean {
	if (!selectedCollegeId) return true;
	return rowCollegeId === null || rowCollegeId === selectedCollegeId;
}

function sortMasters<T extends { name: string; display_order?: number; college_id: string | null }>(rows: T[]) {
	return [...rows].sort(
		(a, b) =>
			Number(a.college_id ? 1 : 0) - Number(b.college_id ? 1 : 0) ||
			(Number(a.display_order ?? 0) - Number(b.display_order ?? 0)) ||
			a.name.localeCompare(b.name)
	);
}

function selectMasters<T extends { college_id: string | null; is_active?: boolean; name: string; display_order?: number }>(
	rows: T[],
	selectedCollegeId: string,
	includeInactive: boolean
): T[] {
	// University-wide masters apply everywhere. College-specific masters apply to
	// their college. When no college is selected yet, show university-wide + all
	// active college-specific options (labeled) so the form is never empty.
	const source = rows.filter((r) => matchesCollegeScope(r.college_id, selectedCollegeId));
	return sortMasters(source.filter((r) => includeInactive || r.is_active !== false));
}

export async function loadFacultyOptions(
	supabase: Awaited<ReturnType<typeof formContext>>['supabase'],
	universityId: string,
	selectedCollegeId = '',
	opts?: { includeInactiveMasters?: boolean }
) {
	const [colleges, departments, designations, employmentTypes, facultyRoles] = await Promise.all([
		supabase.from('colleges').select('id, college_name, college_code, is_active').eq('university_id', universityId).order('college_name'),
		supabase.from('departments').select('id, department_name, college_id, is_active').eq('university_id', universityId).order('department_name'),
		supabase.from('faculty_designations').select('id, college_id, designation_code, designation_name, description, is_active, display_order').eq('university_id', universityId).order('display_order', { ascending: true }).order('designation_name'),
		supabase.from('employment_types').select('id, college_id, employment_type_code, employment_type_name, description, is_active, display_order').eq('university_id', universityId).order('display_order', { ascending: true }).order('employment_type_name'),
		supabase.from('user_roles').select('user_id, college_id, department_id').eq('university_id', universityId).eq('role', 'faculty').eq('is_active', true).or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`)
	]);

	// Backward compatibility: before migration 035, college_id/display_order columns don't exist.
	let designationRows: any[] = (designations.data ?? []) as any[];
	let employmentRows: any[] = (employmentTypes.data ?? []) as any[];
	if (designations.error || employmentTypes.error) {
		const missingColumn = [designations.error?.message, employmentTypes.error?.message].some((m) => /column .* does not exist/i.test(m ?? ''));
		if (!missingColumn) {
			for (const r of [colleges, departments, designations, employmentTypes]) {
				if (r.error) throw new Error(`Unable to load faculty options: ${r.error.message}. Apply 202612100015_phase6_faculty_management.sql, 202612100019_phase10_warnings_leave_proxy.sql, and 202612120035_faculty_designation_employment_type_masters.sql.`);
			}
		}
		const [legacyDes, legacyEmp] = await Promise.all([
			supabase.from('faculty_designations').select('id, designation_code, designation_name, description, is_active').eq('university_id', universityId).order('designation_name'),
			supabase.from('employment_types').select('id, employment_type_code, employment_type_name, description, is_active').eq('university_id', universityId).order('employment_type_name')
		]);
		for (const r of [colleges, departments, legacyDes, legacyEmp]) {
			if (r.error) throw new Error(`Unable to load faculty options: ${r.error.message}. Apply 202612100015_phase6_faculty_management.sql and 202612100019_phase10_warnings_leave_proxy.sql.`);
		}
		designationRows = (legacyDes.data ?? []) as any[];
		employmentRows = (legacyEmp.data ?? []) as any[];
	} else {
		for (const r of [colleges, departments]) {
			if (r.error) throw new Error(`Unable to load faculty options: ${r.error.message}. Apply 202612100015_phase6_faculty_management.sql and 202612100019_phase10_warnings_leave_proxy.sql.`);
		}
	}

	if (facultyRoles.error) {
		throw new Error(`Unable to load Faculty login accounts: ${facultyRoles.error.message}`);
	}

	const roleRows = (facultyRoles.data ?? []) as Array<{
		user_id: string;
		college_id: string | null;
		department_id: string | null;
	}>;
	const loginIds = [...new Set(roleRows.map((row) => row.user_id))];
	let loginProfiles: Array<{
		id: string;
		full_name: string;
		email: string | null;
		is_active: boolean;
		account_status: string;
	}> = [];
	if (loginIds.length) {
		const loginProfilesResult = await supabase
			.from('profiles')
			.select('id, full_name, email, is_active, account_status')
			.in('id', loginIds);
		if (loginProfilesResult.error) {
			throw new Error(`Unable to load Faculty login accounts: ${loginProfilesResult.error.message}`);
		}
		loginProfiles = (loginProfilesResult.data ?? []) as typeof loginProfiles;
	}
	const activeLogins = new Map(
		loginProfiles
			.filter((profile) => profile.is_active && profile.account_status === 'active')
			.map((profile) => [profile.id, profile])
	);
	const facultyUsersById = new Map<string, FacultyLoginOption>();
	for (const role of roleRows) {
		const profile = activeLogins.get(role.user_id);
		if (!profile) continue;
		const entry = facultyUsersById.get(role.user_id) ?? {
			id: role.user_id,
			fullName: profile.full_name,
			email: profile.email,
			collegeIds: [],
			departmentIds: []
		};
		if (role.college_id && !entry.collegeIds.includes(role.college_id)) entry.collegeIds.push(role.college_id);
		if (role.department_id && !entry.departmentIds.includes(role.department_id)) entry.departmentIds.push(role.department_id);
		facultyUsersById.set(role.user_id, entry);
	}
	const facultyUsers = [...facultyUsersById.values()].sort((a, b) => a.fullName.localeCompare(b.fullName));

	const normalizedDesignations = designationRows.map((r) => normalizeMaster(r, 'designation_code', 'designation_name'));
	const normalizedEmploymentTypes = employmentRows.map((r) => normalizeMaster(r, 'employment_type_code', 'employment_type_name'));
	const includeInactive = opts?.includeInactiveMasters === true;
	return {
		colleges: (colleges.data ?? []) as FacultyOptions['colleges'],
		departments: (departments.data ?? []) as FacultyOptions['departments'],
		designations: selectMasters(normalizedDesignations, selectedCollegeId, includeInactive),
		employmentTypes: selectMasters(normalizedEmploymentTypes, selectedCollegeId, includeInactive),
		facultyUsers,
		allDesignations: normalizedDesignations,
		allEmploymentTypes: normalizedEmploymentTypes
	} satisfies FacultyOptions & { allDesignations: FacultyMasterRow[]; allEmploymentTypes: FacultyMasterRow[] };
}

export async function loadFacultyPage(
	supabase: Awaited<ReturnType<typeof formContext>>['supabase'],
	universityId: string,
	filters: { q: string; college_id: string; status: string; designation_id: string; employment_type_id: string; page: number }
) {
	const pageSize = 20;
	const page = Math.max(1, filters.page || 1);
	let query = supabase
		.from('faculty_profiles')
		.select('*', { count: 'exact' })
		.eq('university_id', universityId);
	if (filters.college_id) query = query.eq('college_id', filters.college_id);
	if (filters.status && filters.status !== 'all') query = query.eq('employment_status', filters.status);
	if (filters.designation_id) query = query.eq('designation_id', filters.designation_id);
	if (filters.employment_type_id) query = query.eq('employment_type_id', filters.employment_type_id);
	const search = filters.q.replace(/[(),]/g, ' ').trim();
	if (search) {
		const p = `%${search}%`;
		query = query.or(
			[`full_name.ilike.${p}`, `first_name.ilike.${p}`, `employee_code.ilike.${p}`, `official_email.ilike.${p}`, `mobile_number.ilike.${p}`].join(',')
		);
	}
	const from = (page - 1) * pageSize;
	const [result, options] = await Promise.all([
		query.order('created_at', { ascending: false }).range(from, from + pageSize - 1),
		loadFacultyOptions(supabase, universityId, filters.college_id, { includeInactiveMasters: true })
	]);
	if (result.error) {
		throw new Error(
			`Unable to load faculty: ${result.error.message}. Apply migration 015 (Phase 6) and 019 (Phase 10).`
		);
	}
	const collegeNames = new Map(options.colleges.map((c) => [c.id, c.college_name]));
	const departmentNames = new Map(options.departments.map((d) => [d.id, d.department_name]));
	const designationNames = new Map(options.allDesignations.map((d) => [d.id, d.name]));
	const employmentTypeNames = new Map(options.allEmploymentTypes.map((e) => [e.id, e.name]));
	const rows: Array<
		FacultyRow & {
			college_name: string | null;
			department_name: string | null;
			designation_name: string | null;
			employment_type_name: string | null;
		}
	> = ((result.data ?? []) as FacultyRow[]).map((row) => ({
		...row,
		college_name: row.college_id ? collegeNames.get(String(row.college_id)) ?? null : null,
		department_name: row.primary_department_id
			? departmentNames.get(String(row.primary_department_id)) ?? null
			: null,
		designation_name: row.designation_id ? designationNames.get(String(row.designation_id)) ?? null : null,
		employment_type_name: row.employment_type_id
			? employmentTypeNames.get(String(row.employment_type_id)) ?? null
			: null
	}));
	const totalRows = result.count ?? rows.length;
	return {
		rows,
		options,
		filters,
		totalRows,
		page,
		pageSize,
		totalPages: Math.max(1, Math.ceil(totalRows / pageSize))
	};
}

export async function getFacultyRecord(
	supabase: Awaited<ReturnType<typeof formContext>>['supabase'],
	universityId: string,
	id: string
): Promise<FacultyRow> {
	if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('Faculty not found.');
	const result = await supabase
		.from('faculty_profiles')
		.select('*')
		.eq('id', id)
		.eq('university_id', universityId)
		.maybeSingle();
	if (result.error) throw result.error;
	if (!result.data) throw new Error('Faculty not found in this university.');
	return result.data as FacultyRow;
}

function parseFaculty(formData: FormData) {
	return facultySchema.safeParse({
		college_id: textField(formData, 'college_id'),
		first_name: textField(formData, 'first_name'),
		middle_name: textField(formData, 'middle_name'),
		last_name: textField(formData, 'last_name'),
		employee_code: textField(formData, 'employee_code'),
		gender: textField(formData, 'gender'),
		date_of_birth: textField(formData, 'date_of_birth'),
		personal_email: textField(formData, 'personal_email'),
		official_email: textField(formData, 'official_email'),
		mobile_number: textField(formData, 'mobile_number'),
		joining_date: textField(formData, 'joining_date'),
		confirmation_date: textField(formData, 'confirmation_date'),
		designation_id: textField(formData, 'designation_id'),
		employment_type_id: textField(formData, 'employment_type_id'),
		employment_status: textField(formData, 'employment_status') || 'Active',
		primary_department_id: textField(formData, 'primary_department_id'),
		profile_id: textField(formData, 'profile_id'),
		emergency_contact_name: textField(formData, 'emergency_contact_name'),
		emergency_contact_number: textField(formData, 'emergency_contact_number')
	});
}

function masterScopeOk(master: FacultyMasterRow, collegeId: string) {
	return master.college_id === null || master.college_id === collegeId;
}

async function validateMasterSelection(
	options: {
		designations: FacultyMasterRow[];
		employmentTypes: FacultyMasterRow[];
		facultyUsers: FacultyLoginOption[];
		allDesignations: FacultyMasterRow[];
		allEmploymentTypes: FacultyMasterRow[];
	},
	data: z.infer<typeof facultySchema>,
	existing?: { designation_id?: unknown; employment_type_id?: unknown; profile_id?: unknown } | null
) {
	if (data.profile_id) {
		const login = options.facultyUsers.find((user) => user.id === data.profile_id);
		const keep = String(existing?.profile_id ?? '') === data.profile_id;
		if (!login && !keep) {
			return 'Selected login account is not an active Faculty account in this university.';
		}
		if (login && !login.collegeIds.includes(data.college_id)) {
			return 'Selected login account does not have an active Faculty role in the chosen college.';
		}
	}
	if (data.designation_id) {
		const master = options.allDesignations.find((d) => d.id === data.designation_id);
		if (!master) return 'Selected designation was not found.';
		if (!masterScopeOk(master, data.college_id)) return 'Selected designation does not belong to the chosen college.';
		const keep = String(existing?.designation_id ?? '') === data.designation_id;
		if (!master.is_active && !keep) return 'Selected designation is inactive. Choose an active designation.';
	}
	if (data.employment_type_id) {
		const master = options.allEmploymentTypes.find((d) => d.id === data.employment_type_id);
		if (!master) return 'Selected employment type was not found.';
		if (!masterScopeOk(master, data.college_id)) return 'Selected employment type does not belong to the chosen college.';
		const keep = String(existing?.employment_type_id ?? '') === data.employment_type_id;
		if (!master.is_active && !keep) return 'Selected employment type is inactive. Choose an active employment type.';
	}
	if (data.confirmation_date && data.joining_date && data.confirmation_date < data.joining_date) {
		return 'Confirmation date cannot be before joining date.';
	}
	return null;
}

function buildPayload(data: z.infer<typeof facultySchema>, universityId: string, userId: string) {
	const fullName = [data.first_name, data.middle_name, data.last_name].filter(Boolean).join(' ');
	return {
		university_id: universityId,
		college_id: data.college_id,
		profile_id: data.profile_id || null,
		employee_code: data.employee_code || null,
		first_name: data.first_name,
		middle_name: data.middle_name || null,
		last_name: data.last_name || null,
		full_name: fullName,
		date_of_birth: data.date_of_birth || null,
		gender: data.gender || null,
		personal_email: data.personal_email || null,
		official_email: data.official_email || null,
		mobile_number: data.mobile_number || null,
		emergency_contact_name: data.emergency_contact_name || null,
		emergency_contact_number: data.emergency_contact_number || null,
		joining_date: data.joining_date || null,
		confirmation_date: data.confirmation_date || null,
		designation_id: data.designation_id || null,
		employment_type_id: data.employment_type_id || null,
		employment_status: data.employment_status,
		primary_department_id: data.primary_department_id || null,
		updated_by: userId
	};
}

export async function createFacultyAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const parsed = parseFaculty(formData);
	if (!parsed.success) {
		return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the faculty details.', values: Object.fromEntries(formData) as Record<string, string> });
	}
	const options = await loadFacultyOptions(context.supabase, context.university.id, parsed.data.college_id, { includeInactiveMasters: true });
	const masterError = await validateMasterSelection(options, parsed.data);
	if (masterError) return fail(400, { error: masterError, values: Object.fromEntries(formData) as Record<string, string> });
	const result = await context.supabase
		.from('faculty_profiles')
		.insert({ ...buildPayload(parsed.data, context.university.id, context.user.id), created_by: context.user.id })
		.select('id')
		.maybeSingle();
	if (result.error) {
		return actionFail(result.error, 'The faculty tables are missing. Apply migrations 015 and 019 first.');
	}
	if (!result.data) return fail(500, { error: 'Faculty was saved but no identifier was returned.' });
	redirect(303, `/admin/faculty?success=created`);
}

export async function updateFacultyAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const id = uuidOrNull(formData.get('id'));
	if (!id) return fail(400, { error: 'Invalid faculty identifier.' });
	const parsed = parseFaculty(formData);
	if (!parsed.success) {
		return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the faculty details.', values: Object.fromEntries(formData) as Record<string, string> });
	}
	const existing = await getFacultyRecord(context.supabase, context.university.id, id);
	const options = await loadFacultyOptions(context.supabase, context.university.id, parsed.data.college_id, { includeInactiveMasters: true });
	const masterError = await validateMasterSelection(options, parsed.data, { designation_id: existing.designation_id, employment_type_id: existing.employment_type_id, profile_id: existing.profile_id });
	if (masterError) return fail(400, { error: masterError, values: Object.fromEntries(formData) as Record<string, string> });
	const result = await context.supabase
		.from('faculty_profiles')
		.update(buildPayload(parsed.data, context.university.id, context.user.id))
		.eq('id', id)
		.eq('university_id', context.university.id)
		.select('id')
		.maybeSingle();
	if (result.error) return actionFail(result.error);
	if (!result.data) return fail(404, { error: 'Faculty not found in this university.' });
	redirect(303, `/admin/faculty/${id}/edit?success=updated`);
}

export async function setFacultyStatusAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const id = uuidOrNull(formData.get('id'));
	const status = textField(formData, 'employment_status');
	if (!id || !(FACULTY_STATUSES as readonly string[]).includes(status)) {
		return fail(400, { error: 'Invalid faculty status.' });
	}
	const result = await context.supabase
		.from('faculty_profiles')
		.update({ employment_status: status, updated_by: context.user.id })
		.eq('id', id)
		.eq('university_id', context.university.id)
		.select('id')
		.maybeSingle();
	if (result.error) return actionFail(result.error);
	if (!result.data) return fail(404, { error: 'Faculty not found in this university.' });
	redirect(303, `/admin/faculty?success=status`);
}

function facultyMastersRedirect(formData: FormData) {
	const raw = textField(formData, 'return_to');
	return /^\/admin\/faculty(\/[0-9a-f-]{36}\/edit|\/new)(\?.*)?$/i.test(raw) ? raw : '/admin/faculty/new';
}

function masterPayload(formData: FormData, codeField: string, nameField: string, userId: string, universityId: string) {
	const collegeId = uuidOrNull(formData.get('college_id'));
	const displayOrderRaw = textField(formData, 'display_order');
	const displayOrder = displayOrderRaw === '' ? 0 : Number(displayOrderRaw);
	return {
		university_id: universityId,
		college_id: collegeId,
		[codeField]: textField(formData, codeField).toUpperCase(),
		[nameField]: textField(formData, nameField),
		description: textField(formData, 'description') || null,
		is_active: textField(formData, 'is_active') !== 'false',
		display_order: Number.isFinite(displayOrder) ? displayOrder : 0
	};
}

export async function createDesignationAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const name = textField(formData, 'designation_name');
	const code = textField(formData, 'designation_code').toUpperCase();
	if (!name || !code) return fail(400, { error: 'Designation name and code are required.' });
	const result = await context.supabase
		.from('faculty_designations')
		.insert(masterPayload(formData, 'designation_code', 'designation_name', context.user.id, context.university.id))
		.select('id')
		.maybeSingle();
	if (result.error) return actionFail(result.error);
	redirect(303, `${facultyMastersRedirect(formData)}?success=designation`);
}

export async function updateDesignationAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const id = uuidOrNull(formData.get('id'));
	const name = textField(formData, 'designation_name');
	const code = textField(formData, 'designation_code').toUpperCase();
	if (!id || !name || !code) return fail(400, { error: 'Designation id, name and code are required.' });
	const result = await context.supabase
		.from('faculty_designations')
		.update(masterPayload(formData, 'designation_code', 'designation_name', context.user.id, context.university.id))
		.eq('id', id)
		.eq('university_id', context.university.id)
		.select('id')
		.maybeSingle();
	if (result.error) return actionFail(result.error);
	if (!result.data) return fail(404, { error: 'Designation not found.' });
	redirect(303, `${facultyMastersRedirect(formData)}?success=designation-updated`);
}

export async function createEmploymentTypeAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const name = textField(formData, 'employment_type_name');
	const code = textField(formData, 'employment_type_code').toUpperCase();
	if (!name || !code) return fail(400, { error: 'Employment type name and code are required.' });
	const result = await context.supabase
		.from('employment_types')
		.insert(masterPayload(formData, 'employment_type_code', 'employment_type_name', context.user.id, context.university.id))
		.select('id')
		.maybeSingle();
	if (result.error) return actionFail(result.error);
	redirect(303, `${facultyMastersRedirect(formData)}?success=employment-type`);
}

export async function updateEmploymentTypeAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const id = uuidOrNull(formData.get('id'));
	const name = textField(formData, 'employment_type_name');
	const code = textField(formData, 'employment_type_code').toUpperCase();
	if (!id || !name || !code) return fail(400, { error: 'Employment type id, name and code are required.' });
	const result = await context.supabase
		.from('employment_types')
		.update(masterPayload(formData, 'employment_type_code', 'employment_type_name', context.user.id, context.university.id))
		.eq('id', id)
		.eq('university_id', context.university.id)
		.select('id')
		.maybeSingle();
	if (result.error) return actionFail(result.error);
	if (!result.data) return fail(404, { error: 'Employment type not found.' });
	redirect(303, `${facultyMastersRedirect(formData)}?success=employment-type-updated`);
}
