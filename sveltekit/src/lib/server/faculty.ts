import { fail, redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { actionFail, formContext, textField, uuidOrNull } from './module-utils';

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

export async function loadFacultyOptions(
	supabase: Awaited<ReturnType<typeof formContext>>['supabase'],
	universityId: string
) {
	const [colleges, departments, designations, employmentTypes] = await Promise.all([
		supabase.from('colleges').select('id, college_name, college_code, is_active').eq('university_id', universityId).order('college_name'),
		supabase.from('departments').select('id, department_name, college_id, is_active').eq('university_id', universityId).order('department_name'),
		supabase.from('faculty_designations').select('id, designation_name, designation_code').eq('university_id', universityId).order('designation_name'),
		supabase.from('employment_types').select('id, employment_type_name, employment_type_code').eq('university_id', universityId).order('employment_type_name')
	]);
	for (const r of [colleges, departments, designations, employmentTypes]) {
		if (r.error) {
			throw new Error(
				`Unable to load faculty options: ${r.error.message}. Apply 202612100015_phase6_faculty_management.sql and 202612100019_phase10_warnings_leave_proxy.sql.`
			);
		}
	}
	return {
		colleges: colleges.data ?? [],
		departments: departments.data ?? [],
		designations: designations.data ?? [],
		employmentTypes: employmentTypes.data ?? []
	};
}

export async function loadFacultyPage(
	supabase: Awaited<ReturnType<typeof formContext>>['supabase'],
	universityId: string,
	filters: { q: string; college_id: string; status: string; page: number }
) {
	const pageSize = 20;
	const page = Math.max(1, filters.page || 1);
	let query = supabase
		.from('faculty_profiles')
		.select('*', { count: 'exact' })
		.eq('university_id', universityId);
	if (filters.college_id) query = query.eq('college_id', filters.college_id);
	if (filters.status && filters.status !== 'all') query = query.eq('employment_status', filters.status);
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
		loadFacultyOptions(supabase, universityId)
	]);
	if (result.error) {
		throw new Error(
			`Unable to load faculty: ${result.error.message}. Apply migration 015 (Phase 6) and 019 (Phase 10).`
		);
	}
	const collegeNames = new Map(options.colleges.map((c) => [c.id, c.college_name]));
	const departmentNames = new Map(options.departments.map((d) => [d.id, d.department_name]));
	const designationNames = new Map(options.designations.map((d) => [d.id, d.designation_name]));
	const employmentTypeNames = new Map(options.employmentTypes.map((e) => [e.id, e.employment_type_name]));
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
		return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the faculty details.' });
	}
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
		return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the faculty details.' });
	}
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
	return /^\/admin\/faculty(\/[0-9a-f-]{36}\/edit|\/new)$/i.test(raw) ? raw : '/admin/faculty/new';
}

export async function createDesignationAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const name = textField(formData, 'designation_name');
	const code = textField(formData, 'designation_code').toUpperCase();
	if (!name || !code) return fail(400, { error: 'Designation name and code are required.' });
	const result = await context.supabase
		.from('faculty_designations')
		.insert({ university_id: context.university.id, designation_code: code, designation_name: name })
		.select('id')
		.maybeSingle();
	if (result.error) return actionFail(result.error);
	redirect(303, `${facultyMastersRedirect(formData)}?success=designation`);
}

export async function createEmploymentTypeAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const name = textField(formData, 'employment_type_name');
	const code = textField(formData, 'employment_type_code').toUpperCase();
	if (!name || !code) return fail(400, { error: 'Employment type name and code are required.' });
	const result = await context.supabase
		.from('employment_types')
		.insert({ university_id: context.university.id, employment_type_code: code, employment_type_name: name })
		.select('id')
		.maybeSingle();
	if (result.error) return actionFail(result.error);
	redirect(303, `${facultyMastersRedirect(formData)}?success=employment-type`);
}
