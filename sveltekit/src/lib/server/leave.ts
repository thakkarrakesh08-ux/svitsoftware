import { error, fail } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { loadPortalContext, type PortalContext } from './admin';
import {
	extensionOf,
	validateUpload
} from '../shared/assignment-utils';
import {
	isOfficialAbsence,
	isPendingLike,
	leaveStatusLabel,
	type SessionKind
} from '../shared/leave-utils';

export { toCsv, toExcelHtml } from './assignments';

export const LEAVE_MIGRATION_HINT =
	'This module needs migration 202612110023_phase12_faculty_leave_management.sql. Apply it in the Supabase SQL Editor, then reload.';

export const LEAVE_BUCKET = 'faculty-leave-documents';
export const ZERO_UUID = '00000000-0000-0000-0000-000000000000';

export type LeaveFacultyInfo = {
	id: string;
	college_id: string | null;
	department_id: string | null;
	employment_type_id: string | null;
	employment_code: string | null;
	designation_id: string | null;
	designation_code: string | null;
	gender: string | null;
	employee_code: string | null;
	full_name: string | null;
};

export type LeaveContext = PortalContext & {
	collegeId: string | null;
	departmentId: string | null;
	isAdmin: boolean;
	faculty: LeaveFacultyInfo | null;
};

export function sanitizeSearch(value: string): string {
	return value.replace(/[(),%]/g, ' ').trim();
}

function friendlyRpcError(message: string): string {
	if (/does not exist|schema cache|could not find the function/i.test(message)) return LEAVE_MIGRATION_HINT;
	return message;
}

function rpcFail(err: { message: string }) {
	return fail(400, { error: friendlyRpcError(err.message) });
}

export async function leaveContext(
	event: RequestEvent,
	allowedRoles?: string[]
): Promise<LeaveContext> {
	const base = await loadPortalContext(event);
	const { redirect } = await import('@sveltejs/kit');
	if (allowedRoles && (!base.role || !allowedRoles.includes(base.role))) {
		redirect(303, '/unauthorized');
	}
	const selected = base.roleAssignments.find((a) => a.id === base.selectedRoleId);
	const ctx: LeaveContext = {
		...base,
		collegeId: selected?.college_id ?? null,
		departmentId: selected?.department_id ?? null,
		isAdmin: base.role === 'university_admin',
		faculty: null
	};
	ctx.faculty = await resolveOwnFaculty(ctx);
	return ctx;
}

export async function resolveOwnFaculty(ctx: LeaveContext): Promise<LeaveFacultyInfo | null> {
	const { data, error: err } = await ctx.supabase
		.from('faculty_profiles')
		.select(
			'id, college_id, primary_department_id, employment_type_id, designation_id, gender, employee_code, full_name'
		)
		.eq('profile_id', ctx.user.id)
		.eq('university_id', ctx.university.id)
		.order('created_at', { ascending: true })
		.limit(1)
		.maybeSingle();
	if (err || !data) return null;
	let employment_code: string | null = null;
	let designation_code: string | null = null;
	if (data.employment_type_id) {
		const { data: row } = await ctx.supabase
			.from('employment_types')
			.select('employment_type_code')
			.eq('id', data.employment_type_id)
			.maybeSingle();
		employment_code = row?.employment_type_code ?? null;
	}
	if (data.designation_id) {
		const { data: row } = await ctx.supabase
			.from('faculty_designations')
			.select('designation_code')
			.eq('id', data.designation_id)
			.maybeSingle();
		designation_code = row?.designation_code ?? null;
	}
	return {
		id: data.id,
		college_id: data.college_id,
		department_id: data.primary_department_id,
		employment_type_id: data.employment_type_id,
		employment_code,
		designation_id: data.designation_id,
		designation_code,
		gender: data.gender,
		employee_code: data.employee_code,
		full_name: data.full_name
	};
}

export function leaveBasePathForRole(role: string | null): string {
	if (role === 'principal') return '/principal/leave';
	if (role === 'university_admin') return '/admin/leave';
	if (role === 'hod') return '/hod/leave';
	return '/faculty/leave';
}

export type LeaveListFilters = {
	status?: string;
	leaveTypeId?: string;
	facultyId?: string;
	collegeId?: string;
	departmentId?: string;
	q?: string;
	from?: string;
	to?: string;
	emergency?: boolean;
	page?: number;
	pageSize?: number;
};

export function leaveFiltersFromUrl(url: URL): LeaveListFilters {
	return {
		status: url.searchParams.get('status') ?? 'all',
		leaveTypeId: url.searchParams.get('leave_type') ?? '',
		facultyId: url.searchParams.get('faculty') ?? '',
		collegeId: url.searchParams.get('college') ?? '',
		departmentId: url.searchParams.get('department') ?? '',
		q: url.searchParams.get('q') ?? '',
		from: url.searchParams.get('from') ?? '',
		to: url.searchParams.get('to') ?? '',
		emergency: url.searchParams.get('emergency') === '1',
		page: Math.max(1, Number(url.searchParams.get('page') ?? '1') || 1),
		pageSize: Math.min(100, Math.max(1, Number(url.searchParams.get('pageSize') ?? '25') || 25))
	};
}

export async function loadEffectiveLeaveSettings(
	ctx: LeaveContext,
	collegeIdOverride?: string | null
) {
	const { data, error: err } = await ctx.supabase
		.from('leave_settings')
		.select('*')
		.eq('university_id', ctx.university.id);
	if (err) throw new Error(`Unable to load leave settings: ${err.message}. ${LEAVE_MIGRATION_HINT}`);
	const rows = data ?? [];
	const selectedCollegeId =
		collegeIdOverride !== undefined ? collegeIdOverride : ctx.isAdmin ? null : ctx.collegeId;
	const collegeRow = selectedCollegeId
		? rows.find((r: any) => r.college_id === selectedCollegeId) ?? null
		: null;
	const universityRow = rows.find((r: any) => r.college_id === null) ?? null;
	const effective = collegeRow ?? universityRow;
	return {
		collegeRow,
		universityRow,
		rows,
		selectedCollegeId,
		effective: effective ?? {
			numbering_format: 'LV-{YYYY}-{SEQ5}',
			leave_year_type: 'calendar',
			leave_year_start_month: 1,
			first_half_name: 'First Half',
			second_half_name: 'Second Half',
			allow_half_day: true,
			count_holidays_as_leave: false,
			count_weekly_off_as_leave: false,
			allow_overlap_pending: false,
			pending_reservation_enabled: true,
			cancellation_requires_approval: true,
			max_file_size_bytes: 10485760
		}
	};
}

export type FacultyPerson = {
	id: string;
	profile_id: string | null;
	full_name: string;
	employee_code: string | null;
	college_id: string | null;
	college_name: string | null;
	department_id: string | null;
	department_name: string | null;
	employment_type_id: string | null;
	employment_code: string | null;
	designation_id: string | null;
	designation_code: string | null;
	gender: string | null;
};

export async function loadFacultyPeople(ctx: LeaveContext): Promise<FacultyPerson[]> {
	let query = ctx.supabase
		.from('faculty_profiles')
		.select(
			'id, profile_id, full_name, employee_code, college_id, primary_department_id, employment_type_id, designation_id, gender'
		)
		.eq('university_id', ctx.university.id)
		.order('full_name');
	if (ctx.role === 'hod') query = query.eq('primary_department_id', ctx.departmentId ?? ZERO_UUID);
	else if (ctx.role === 'principal') query = query.eq('college_id', ctx.collegeId ?? ZERO_UUID);
	else if (ctx.role === 'faculty') query = query.eq('profile_id', ctx.user.id);
	const [peopleRes, collegesRes, deptsRes, empRes, desRes] = await Promise.all([
		query.limit(2000),
		ctx.supabase.from('colleges').select('id, college_name').eq('university_id', ctx.university.id),
		ctx.supabase
			.from('departments')
			.select('id, department_name, college_id')
			.eq('university_id', ctx.university.id),
		ctx.supabase
			.from('employment_types')
			.select('id, employment_type_code')
			.eq('university_id', ctx.university.id),
		ctx.supabase
			.from('faculty_designations')
			.select('id, designation_code')
			.eq('university_id', ctx.university.id)
	]);
	if (peopleRes.error) throw new Error(`Unable to load faculty: ${peopleRes.error.message}. ${LEAVE_MIGRATION_HINT}`);
	const collegeNames = new Map((collegesRes.data ?? []).map((c: any) => [c.id, c.college_name]));
	const deptNames = new Map((deptsRes.data ?? []).map((d: any) => [d.id, d.department_name]));
	const empCodes = new Map((empRes.data ?? []).map((e: any) => [e.id, e.employment_type_code]));
	const desCodes = new Map((desRes.data ?? []).map((d: any) => [d.id, d.designation_code]));
	const profileIds = (peopleRes.data ?? []).map((p: any) => p.profile_id).filter(Boolean);
	const profileNames = new Map<string, string>();
	if (profileIds.length) {
		const { data: profs } = await ctx.supabase.from('profiles').select('id, full_name').in('id', profileIds);
		for (const p of profs ?? []) profileNames.set(p.id, p.full_name);
	}
	return (peopleRes.data ?? []).map((p: any) => ({
		id: p.id,
		profile_id: p.profile_id,
		full_name: profileNames.get(p.profile_id) ?? p.full_name ?? 'Faculty',
		employee_code: p.employee_code,
		college_id: p.college_id,
		college_name: p.college_id ? collegeNames.get(p.college_id) ?? null : null,
		department_id: p.primary_department_id,
		department_name: p.primary_department_id ? deptNames.get(p.primary_department_id) ?? null : null,
		employment_type_id: p.employment_type_id,
		employment_code: p.employment_type_id ? empCodes.get(p.employment_type_id) ?? null : null,
		designation_id: p.designation_id,
		designation_code: p.designation_id ? desCodes.get(p.designation_id) ?? null : null,
		gender: p.gender
	}));
}

export async function loadRoleUsers(ctx: LeaveContext) {
	const { data, error: err } = await ctx.supabase
		.from('user_roles')
		.select('user_id, role, college_id, department_id, profile:profiles(full_name, is_active)')
		.eq('university_id', ctx.university.id)
		.eq('is_active', true)
		.order('user_id')
		.limit(1000);
	if (err) throw new Error(`Unable to load role users: ${err.message}. ${LEAVE_MIGRATION_HINT}`);
	const byUser = new Map<string, any>();
	for (const row of (data ?? []) as any[]) {
		const profile = Array.isArray(row.profile) ? row.profile[0] : row.profile;
		if (profile && profile.is_active === false) continue;
		const existing = byUser.get(row.user_id);
		if (existing && existing.role === ctx.role) continue;
		byUser.set(row.user_id, {
			user_id: row.user_id,
			full_name: profile?.full_name ?? 'User',
			role: row.role,
			college_id: row.college_id,
			department_id: row.department_id
		});
	}
	return Array.from(byUser.values());
}

export function isTypeApplicable(
	type: any,
	faculty: LeaveFacultyInfo | FacultyPerson | null
): boolean {
	if (!type?.is_active) return false;
	if (!faculty) return type.is_active === true;
	if (type.college_id && faculty.college_id && type.college_id !== faculty.college_id) return false;
	if (type.gender_restriction && faculty.gender) {
		if (String(faculty.gender).toLowerCase() !== String(type.gender_restriction).toLowerCase()) return false;
	}
	const empList: string[] = Array.isArray(type.applicable_employment_types)
		? type.applicable_employment_types.map(String)
		: [];
	if (empList.length) {
		const codes = new Set<string>();
		if ('employment_code' in faculty && faculty.employment_code) codes.add(faculty.employment_code);
		if ('employment_type_id' in faculty && faculty.employment_type_id) codes.add(faculty.employment_type_id);
		if (!empList.some((x) => codes.has(x))) return false;
	}
	const desList: string[] = Array.isArray(type.applicable_designations)
		? type.applicable_designations.map(String)
		: [];
	if (desList.length) {
		const codes = new Set<string>();
		if ('designation_code' in faculty && faculty.designation_code) codes.add(faculty.designation_code);
		if ('designation_id' in faculty && faculty.designation_id) codes.add(faculty.designation_id);
		if (!desList.some((x) => codes.has(x))) return false;
	}
	return true;
}

export async function loadLeaveMasters(ctx: LeaveContext) {
	const uni = ctx.university.id;
	const scoped = (collegeAware: boolean) => (q: any) => {
		let query = q.eq('university_id', uni);
		if (collegeAware && ctx.role !== 'university_admin' && ctx.collegeId) {
			query = query.or(`college_id.is.null,college_id.eq.${ctx.collegeId}`);
		}
		return query;
	};
	const [typesRes, policiesRes, holidaysRes, weeklyRes, workflowsRes, collegesRes, deptsRes, empRes, desRes, settings] =
		await Promise.all([
			scoped(true)(ctx.supabase.from('leave_types').select('*').order('display_order')).then((r: any) => r),
			scoped(true)(ctx.supabase.from('leave_policies').select('*').order('effective_from', { ascending: false })).then((r: any) => r),
			scoped(true)(
				ctx.supabase.from('leave_holidays').select('*').order('holiday_date', { ascending: false }).limit(500)
			).then((r: any) => r),
			scoped(true)(ctx.supabase.from('leave_weekly_off_rules').select('*').order('weekday')).then((r: any) => r),
			// Workflows for admin: all in university. Others: scoped in TS below.
			ctx.supabase.from('leave_approval_workflows').select('*').eq('university_id', uni).order('created_at', { ascending: false }),
			ctx.supabase.from('colleges').select('id, college_name, college_code, is_active').eq('university_id', uni).order('college_name'),
			ctx.supabase
				.from('departments')
				.select('id, college_id, department_name, department_code, is_active')
				.eq('university_id', uni)
				.order('department_name'),
			ctx.supabase.from('employment_types').select('*').eq('university_id', uni).order('employment_type_code'),
			ctx.supabase.from('faculty_designations').select('*').eq('university_id', uni).order('designation_code'),
			loadEffectiveLeaveSettings(ctx)
		]);
	for (const r of [typesRes, policiesRes, holidaysRes, weeklyRes, workflowsRes]) {
		if (r.error) throw new Error(`Unable to load leave masters: ${r.error.message}. ${LEAVE_MIGRATION_HINT}`);
	}
	const workflows = (workflowsRes.data ?? []).filter(
		(w: any) =>
			ctx.role === 'university_admin' ||
			w.college_id === null ||
			(ctx.collegeId !== null && w.college_id === ctx.collegeId)
	);
	let workflowSteps: any[] = [];
	if (workflows.length) {
		const { data } = await ctx.supabase
			.from('leave_approval_workflow_steps')
			.select('*')
			.in('workflow_id', workflows.map((w: any) => w.id))
			.order('step_order');
		workflowSteps = data ?? [];
	}
	const departments = (deptsRes.data ?? []).filter((d: any) =>
		ctx.role === 'principal' || ctx.role === 'hod' ? d.college_id === ctx.collegeId : true
	);
	const applicableTypes = (typesRes.data ?? []).filter((t: any) => isTypeApplicable(t, ctx.faculty ?? null));
	return {
		types: typesRes.data ?? [],
		applicableTypes,
		policies: policiesRes.data ?? [],
		holidays: holidaysRes.data ?? [],
		weeklyOffRules: weeklyRes.data ?? [],
		workflows: workflows.map((w: any) => ({
			...w,
			steps: workflowSteps.filter((s: any) => s.workflow_id === w.id)
		})),
		colleges: collegesRes.data ?? [],
		departments,
		employmentTypes: empRes.data ?? [],
		designations: desRes.data ?? [],
		settings
	};
}

function applyLeaveScope(ctx: LeaveContext, query: any) {
	if (ctx.role === 'faculty') return query.eq('applicant_user_id', ctx.user.id);
	if (ctx.role === 'hod') return query.eq('department_id', ctx.departmentId ?? ZERO_UUID);
	if (ctx.role === 'principal') return query.eq('college_id', ctx.collegeId ?? ZERO_UUID);
	return query;
}

async function loadNameMaps(ctx: LeaveContext) {
	const [typesRes, deptsRes, collegesRes] = await Promise.all([
		ctx.supabase.from('leave_types').select('id, leave_name, leave_code').eq('university_id', ctx.university.id),
		ctx.supabase
			.from('departments')
			.select('id, department_name')
			.eq('university_id', ctx.university.id),
		ctx.supabase.from('colleges').select('id, college_name').eq('university_id', ctx.university.id)
	]);
	return {
		types: new Map((typesRes.data ?? []).map((t: any) => [t.id, t])),
		departments: new Map((deptsRes.data ?? []).map((d: any) => [d.id, d.department_name])),
		colleges: new Map((collegesRes.data ?? []).map((c: any) => [c.id, c.college_name]))
	};
}

function enrichApplication(row: any, people: Map<string, FacultyPerson>, maps: Awaited<ReturnType<typeof loadNameMaps>>) {
	const person = people.get(row.faculty_id);
	const type = maps.types.get(row.leave_type_id);
	return {
		...row,
		faculty_name: person?.full_name ?? 'Faculty',
		employee_code: person?.employee_code ?? null,
		department_name: row.department_id ? maps.departments.get(row.department_id) ?? person?.department_name ?? null : null,
		college_name: row.college_id ? maps.colleges.get(row.college_id) ?? null : null,
		leave_type_name: type?.leave_name ?? 'Leave',
		leave_code: type?.leave_code ?? '',
		status_label: leaveStatusLabel(row.status)
	};
}

export async function loadLeaveList(ctx: LeaveContext, filters: LeaveListFilters = {}) {
	const page = Math.max(1, filters.page ?? 1);
	const pageSize = Math.min(500, Math.max(1, filters.pageSize ?? 25));
	let query = applyLeaveScope(
		ctx,
		ctx.supabase.from('leave_applications').select('*', { count: 'exact' }).eq('university_id', ctx.university.id)
	);
	if (filters.status && filters.status !== 'all') query = query.eq('status', filters.status);
	if (filters.leaveTypeId) query = query.eq('leave_type_id', filters.leaveTypeId);
	if (filters.facultyId && ctx.role !== 'faculty') query = query.eq('faculty_id', filters.facultyId);
	if (filters.collegeId && ctx.isAdmin) query = query.eq('college_id', filters.collegeId);
	if (filters.departmentId) query = query.eq('department_id', filters.departmentId);
	if (filters.from) query = query.gte('to_date', filters.from);
	if (filters.to) query = query.lte('from_date', filters.to);
	if (filters.emergency) query = query.eq('is_emergency', true);
	const q = sanitizeSearch(filters.q ?? '');
	if (q) {
		const p = `%${q}%`;
		query = query.or(`leave_application_number.ilike.${p},reason.ilike.${p}`);
	}
	const { data, error: err, count } = await query
		.order('submitted_at', { ascending: false })
		.range((page - 1) * pageSize, page * pageSize - 1);
	if (err) throw new Error(`Unable to load leave applications: ${err.message}. ${LEAVE_MIGRATION_HINT}`);
	const rows = data ?? [];
	const [people, maps] = await Promise.all([
		loadFacultyPeople(ctx),
		loadNameMaps(ctx)
	]);
	const peopleMap = new Map(people.map((p) => [p.id, p]));
	return {
		rows: rows.map((r: any) => enrichApplication(r, peopleMap, maps)),
		total: count ?? rows.length,
		page,
		pageSize
	};
}

export async function attachLeaveSignedUrls(ctx: LeaveContext, docs: any[]) {
	const urls = new Map<string, string>();
	await Promise.all(
		docs.slice(0, 200).map(async (doc) => {
			const { data } = await ctx.supabase.storage.from(LEAVE_BUCKET).createSignedUrl(doc.storage_path, 3600);
			if (data?.signedUrl) urls.set(doc.storage_path, data.signedUrl);
		})
	);
	return urls;
}

export async function stepApproverIds(
	ctx: LeaveContext,
	app: { university_id: string; college_id: string; department_id: string | null },
	role: string
): Promise<string[]> {
	let query = ctx.supabase
		.from('user_roles')
		.select('user_id')
		.eq('university_id', app.university_id)
		.eq('role', role)
		.eq('is_active', true);
	if (role === 'hod') query = query.eq('department_id', app.department_id ?? ZERO_UUID);
	if (role === 'principal') query = query.eq('college_id', app.college_id);
	const { data } = await query.limit(200);
	const holders = new Set((data ?? []).map((r: any) => r.user_id as string));
	const today = new Date().toISOString().slice(0, 10);
	const { data: delegations } = await ctx.supabase
		.from('leave_delegations')
		.select('original_approver_id, delegated_approver_id, valid_from, valid_to')
		.eq('university_id', app.university_id)
		.eq('is_active', true)
		.lte('valid_from', today)
		.gte('valid_to', today)
		.limit(200);
	for (const d of delegations ?? []) {
		if (holders.has(d.original_approver_id)) holders.add(d.delegated_approver_id);
	}
	return Array.from(holders);
}

export async function loadLeaveDetail(ctx: LeaveContext, applicationId: string) {
	const { data: app, error: err } = await ctx.supabase
		.from('leave_applications')
		.select('*')
		.eq('id', applicationId)
		.eq('university_id', ctx.university.id)
		.maybeSingle();
	if (err) throw new Error(`Unable to load leave application: ${err.message}. ${LEAVE_MIGRATION_HINT}`);
	if (!app) error(404, 'Leave application not found in your scope.');

	const [daysRes, stepsRes, docsRes, eventsRes, accountRes, approvedRes, tentativeRes, maps, people] =
		await Promise.all([
			ctx.supabase.from('leave_application_days').select('*').eq('leave_application_id', applicationId).order('leave_date'),
			ctx.supabase.from('leave_approval_steps').select('*').eq('leave_application_id', applicationId).order('step_order'),
			ctx.supabase.from('leave_documents').select('*').eq('leave_application_id', applicationId).order('created_at'),
			ctx.supabase.from('leave_events').select('*').eq('leave_application_id', applicationId).order('created_at').limit(300),
			ctx.supabase
				.from('leave_balance_accounts')
				.select('*')
				.eq('faculty_id', app.faculty_id)
				.eq('leave_type_id', app.leave_type_id)
				.lte('period_start', app.from_date)
				.gte('period_end', app.from_date)
				.order('period_start', { ascending: false })
				.limit(1)
				.maybeSingle(),
			ctx.supabase
				.from('leave_applications')
				.select('id, leave_application_number, faculty_id, from_date, to_date, total_leave_days, status')
				.eq('university_id', ctx.university.id)
				.eq('department_id', app.department_id ?? ZERO_UUID)
				.in('status', ['approved', 'cancellation_requested'])
				.neq('id', applicationId)
				.lte('from_date', app.to_date)
				.gte('to_date', app.from_date)
				.limit(50),
			ctx.supabase
				.from('leave_applications')
				.select('id, leave_application_number, faculty_id, from_date, to_date, total_leave_days, status')
				.eq('university_id', ctx.university.id)
				.eq('department_id', app.department_id ?? ZERO_UUID)
				.in('status', ['pending', 'clarification_requested'])
				.neq('id', applicationId)
				.lte('from_date', app.to_date)
				.gte('to_date', app.from_date)
				.limit(50),
			loadNameMaps(ctx),
			loadFacultyPeople(ctx)
		]);

	const steps = stepsRes.data ?? [];
	const userIds = Array.from(
		new Set([
			app.applicant_user_id,
			...steps.flatMap((s: any) => [s.acted_by, s.delegated_from_user_id, s.approver_user_id].filter(Boolean))
		])
	) as string[];
	const profileNames = new Map<string, string>();
	if (userIds.length) {
		const { data: profs } = await ctx.supabase.from('profiles').select('id, full_name').in('id', userIds);
		for (const p of profs ?? []) profileNames.set(p.id, p.full_name);
	}
	const peopleMap = new Map(people.map((p) => [p.id, p]));
	const withName = (r: any) => ({
		...r,
		faculty_name: peopleMap.get(r.faculty_id)?.full_name ?? 'Faculty'
	});

	let impact: any[] = [];
	let impactError: string | null = null;
	try {
		const { data, error: rpcError } = await ctx.supabase.rpc('get_leave_timetable_impact', {
			p_application_id: applicationId
		});
		if (rpcError) impactError = friendlyRpcError(rpcError.message);
		else impact = (data ?? []) as any[];
	} catch (e) {
		impactError = e instanceof Error ? e.message : 'Timetable impact unavailable.';
	}

	const currentStep =
		steps.find((s: any) => s.approval_status === 'Pending') ?? null;
	let canAct = false;
	if (currentStep && app.applicant_user_id !== ctx.user.id) {
		const approvers = await stepApproverIds(ctx, app, currentStep.approver_role);
		canAct =
			approvers.includes(ctx.user.id) ||
			(currentStep.approver_user_id !== null && currentStep.approver_user_id === ctx.user.id);
	}

	const signed = await attachLeaveSignedUrls(ctx, docsRes.data ?? []);
	return {
		application: enrichApplication(app, peopleMap, maps),
		days: daysRes.data ?? [],
		steps: steps.map((s: any) => ({
			...s,
			acted_by_name: s.acted_by ? profileNames.get(s.acted_by) ?? null : null,
			delegated_from_name: s.delegated_from_user_id
				? profileNames.get(s.delegated_from_user_id) ?? null
				: null
		})),
		documents: (docsRes.data ?? []).map((d: any) => ({
			...d,
			signed_url: signed.get(d.storage_path) ?? null
		})),
		events: eventsRes.data ?? [],
		account: accountRes.data ?? null,
		conflictsApproved: (approvedRes.data ?? []).map(withName),
		conflictsTentative: (tentativeRes.data ?? []).map(withName),
		impact,
		impactError,
		canAct,
		currentStep,
		isApplicant: app.applicant_user_id === ctx.user.id,
		applicantName: profileNames.get(app.applicant_user_id) ?? null
	};
}

export async function loadBalance(ctx: LeaveContext, facultyIdParam?: string) {
	const targetId = facultyIdParam || ctx.faculty?.id || null;
	if (!targetId) {
		return { accounts: [] as any[], transactions: [] as any[], facultyId: null as string | null, person: null as FacultyPerson | null };
	}
	const [accountsRes, txnsRes, people, typesRes, policiesRes] = await Promise.all([
		ctx.supabase
			.from('leave_balance_accounts')
			.select('*')
			.eq('university_id', ctx.university.id)
			.eq('faculty_id', targetId)
			.order('period_start', { ascending: false })
			.limit(100),
		ctx.supabase
			.from('leave_balance_transactions')
			.select('*')
			.eq('faculty_id', targetId)
			.order('created_at', { ascending: false })
			.limit(500),
		loadFacultyPeople(ctx),
		ctx.supabase.from('leave_types').select('id, leave_name, leave_code').eq('university_id', ctx.university.id),
		ctx.supabase.from('leave_policies').select('id, policy_name').eq('university_id', ctx.university.id)
	]);
	if (accountsRes.error) throw new Error(`Unable to load leave balance: ${accountsRes.error.message}. ${LEAVE_MIGRATION_HINT}`);
	const typeNames = new Map((typesRes.data ?? []).map((t: any) => [t.id, t]));
	const policyNames = new Map((policiesRes.data ?? []).map((p: any) => [p.id, p.policy_name]));
	const person = people.find((p) => p.id === targetId) ?? null;
	return {
		facultyId: targetId,
		person,
		accounts: (accountsRes.data ?? []).map((a: any) => ({
			...a,
			leave_name: typeNames.get(a.leave_type_id)?.leave_name ?? 'Leave',
			leave_code: typeNames.get(a.leave_type_id)?.leave_code ?? '',
			policy_name: a.policy_id ? policyNames.get(a.policy_id) ?? null : null,
			available_balance: Number(a.closing_balance) - Number(a.pending)
		})),
		transactions: (txnsRes.data ?? []).map((t: any) => ({
			...t,
			leave_name: typeNames.get(t.leave_type_id)?.leave_name ?? 'Leave'
		}))
	};
}

export async function loadAvailability(
	ctx: LeaveContext,
	range: { from: string; to: string; departmentId?: string; collegeId?: string }
) {
	const from = range.from || new Date().toISOString().slice(0, 10);
	const to = range.to || from;
	const days: string[] = [];
	{
		const cursor = new Date(`${from}T00:00:00Z`);
		const end = new Date(`${to}T00:00:00Z`);
		while (cursor <= end && days.length < 62) {
			days.push(cursor.toISOString().slice(0, 10));
			cursor.setUTCDate(cursor.getUTCDate() + 1);
		}
	}
	let people = await loadFacultyPeople(ctx);
	if (range.departmentId) people = people.filter((p) => p.department_id === range.departmentId);
	if (range.collegeId) people = people.filter((p) => p.college_id === range.collegeId);
	const ids = people.map((p) => p.id);
	if (!ids.length) return { people, applications: [] as any[], days, from, to };
	const { data, error: err } = await applyLeaveScope(
		ctx,
		ctx.supabase
			.from('leave_applications')
			.select('id, leave_application_number, faculty_id, from_date, to_date, start_session, end_session, total_leave_days, status, is_emergency')
			.eq('university_id', ctx.university.id)
			.in('faculty_id', ids)
			.in('status', ['approved', 'cancellation_requested', 'pending', 'clarification_requested'])
			.lte('from_date', to)
			.gte('to_date', from)
	).limit(2000);
	if (err) throw new Error(`Unable to load availability: ${err.message}. ${LEAVE_MIGRATION_HINT}`);
	return { people, applications: data ?? [], days, from, to };
}

export { isOfficialAbsence, isPendingLike, type SessionKind };

// ---------------------------------------------------------------------------
// Form parsing + actions
// ---------------------------------------------------------------------------

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const sessionSchema = z.enum(['full_day', 'first_half', 'second_half']);

function text(fd: FormData, name: string): string {
	const v = fd.get(name);
	return typeof v === 'string' ? v.trim() : '';
}
function checked(fd: FormData, name: string): boolean {
	return fd.get(name) === 'on' || fd.get(name) === 'true';
}
function num(fd: FormData, name: string, fallback = 0): number {
	const n = Number(text(fd, name));
	return Number.isFinite(n) && text(fd, name) !== '' ? n : fallback;
}
function csvList(fd: FormData, name: string): string[] {
	return text(fd, name)
		.split(',')
		.map((x) => x.trim())
		.filter(Boolean);
}

export function parseLeavePayload(fd: FormData, requireReason: boolean) {
	const payload = {
		leave_type_id: text(fd, 'leave_type_id'),
		from_date: text(fd, 'from_date'),
		to_date: text(fd, 'to_date'),
		start_session: text(fd, 'start_session') || 'full_day',
		end_session: text(fd, 'end_session') || 'full_day',
		is_emergency: checked(fd, 'is_emergency'),
		reason: text(fd, 'reason'),
		contact_during_leave: text(fd, 'contact_during_leave'),
		emergency_contact: text(fd, 'emergency_contact'),
		address_during_leave: text(fd, 'address_during_leave')
	};
	const schema = z.object({
		leave_type_id: z.string().uuid('Select a leave type.'),
		from_date: z.string().regex(ISO_DATE, 'Enter a valid From date.'),
		to_date: z.string().regex(ISO_DATE, 'Enter a valid To date.'),
		start_session: sessionSchema,
		end_session: sessionSchema,
		reason: requireReason
			? z.string().min(5, 'Leave reason is required (at least 5 characters).').max(2000)
			: z.string().max(2000).optional().default(''),
		contact_during_leave: z.string().max(300).optional().default(''),
		emergency_contact: z.string().max(300).optional().default(''),
		address_during_leave: z.string().max(1000).optional().default('')
	});
	const parsed = schema.safeParse(payload);
	if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the leave details.' };
	if (parsed.data.to_date < parsed.data.from_date) {
		return { error: 'To date must be on or after From date.' };
	}
	return { data: { ...parsed.data, is_emergency: payload.is_emergency } };
}

export async function previewLeaveAction(ctx: LeaveContext, fd: FormData) {
	const parsed = parseLeavePayload(fd, false);
	if ('error' in parsed) return fail(400, { error: parsed.error });
	const d = parsed.data;
	const { data, error: err } = await ctx.supabase.rpc('preview_leave', {
		p_payload: {
			leave_type_id: d.leave_type_id,
			from_date: d.from_date,
			to_date: d.to_date,
			start_session: d.start_session,
			end_session: d.end_session,
			is_emergency: d.is_emergency
		}
	});
	if (err) {
		return fail(400, {
			error: friendlyRpcError(err.message),
			values: {
				leave_type_id: d.leave_type_id,
				from_date: d.from_date,
				to_date: d.to_date,
				start_session: d.start_session,
				end_session: d.end_session,
				is_emergency: d.is_emergency ? 'on' : '',
				reason: d.reason ?? '',
				contact_during_leave: d.contact_during_leave ?? '',
				emergency_contact: d.emergency_contact ?? '',
				address_during_leave: d.address_during_leave ?? ''
			}
		});
	}
	return {
		preview: data,
		values: {
			leave_type_id: d.leave_type_id,
			from_date: d.from_date,
			to_date: d.to_date,
			start_session: d.start_session,
			end_session: d.end_session,
			is_emergency: d.is_emergency ? 'on' : '',
			reason: d.reason ?? '',
			contact_during_leave: d.contact_during_leave ?? '',
			emergency_contact: d.emergency_contact ?? '',
			address_during_leave: d.address_during_leave ?? ''
		}
	};
}

function safeFileName(name: string): string {
	return name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-100) || 'document';
}

export async function uploadLeaveDocuments(
	ctx: LeaveContext,
	applicationId: string,
	files: File[]
): Promise<{ error?: string; uploadedPaths: string[] }> {
	const uploadedPaths: string[] = [];
	const rows: any[] = [];
	if (!files.length) return { uploadedPaths };
	const settings = await loadEffectiveLeaveSettings(ctx);
	const maxBytes = Number(settings.effective.max_file_size_bytes ?? 10485760);
	const allowed = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'jpg', 'jpeg', 'png', 'txt', 'zip'];
	for (const file of files) {
		if (!file || file.size === 0) continue;
		const validationError = validateUpload(
			{ name: file.name, size: file.size },
			{ allowedExtensions: allowed, maxBytes }
		);
		if (validationError) return { error: validationError, uploadedPaths };
		const path = `${applicationId}/${ctx.user.id}/${crypto.randomUUID()}-${safeFileName(file.name)}`;
		const { error: upErr } = await ctx.supabase.storage.from(LEAVE_BUCKET).upload(path, file, {
			contentType: file.type || undefined,
			upsert: false
		});
		if (upErr) return { error: `Upload failed for "${file.name}": ${upErr.message}`, uploadedPaths };
		uploadedPaths.push(path);
		rows.push({
			leave_application_id: applicationId,
			storage_path: path,
			original_file_name: file.name,
			mime_type: file.type ?? '',
			file_size: file.size,
			uploaded_by: ctx.user.id
		});
	}
	if (rows.length) {
		const { error: insErr } = await ctx.supabase.from('leave_documents').insert(rows);
		if (insErr) return { error: `Could not save document record: ${insErr.message}`, uploadedPaths };
	}
	return { uploadedPaths };
}

export async function submitLeaveAction(ctx: LeaveContext, fd: FormData) {
	const parsed = parseLeavePayload(fd, true);
	if ('error' in parsed) return fail(400, { error: parsed.error });
	const d = parsed.data;
	const { data: applicationId, error: err } = await ctx.supabase.rpc('submit_leave_application', {
		p_payload: {
			leave_type_id: d.leave_type_id,
			from_date: d.from_date,
			to_date: d.to_date,
			start_session: d.start_session,
			end_session: d.end_session,
			is_emergency: d.is_emergency,
			reason: d.reason,
			contact_during_leave: d.contact_during_leave ?? '',
			emergency_contact: d.emergency_contact ?? '',
			address_during_leave: d.address_during_leave ?? ''
		}
	});
	if (err) return rpcFail(err);
	const files = fd.getAll('documents').filter((f): f is File => f instanceof File && f.size > 0);
	if (files.length) {
		const uploaded = await uploadLeaveDocuments(ctx, applicationId as string, files);
		if (uploaded.error) {
			if (uploaded.uploadedPaths.length) {
				await ctx.supabase.storage.from(LEAVE_BUCKET).remove(uploaded.uploadedPaths);
			}
			// Roll back the just-created pending application so the applicant
			// is never left with a half-submitted request and no documents.
			await ctx.supabase.rpc('cancel_leave_application', {
				p_payload: { application_id: applicationId, reason: 'Cancelled by system: document upload failed' }
			});
			return fail(400, { error: uploaded.error });
		}
	}
	return { success: 'submitted', applicationId: applicationId as string };
}

export async function uploadLeaveDocumentsAction(ctx: LeaveContext, fd: FormData) {
	const applicationId = text(fd, 'application_id');
	if (!applicationId) return fail(400, { error: 'Leave application is required.' });
	const { data: app } = await ctx.supabase
		.from('leave_applications')
		.select('applicant_user_id, status')
		.eq('id', applicationId)
		.maybeSingle();
	if (!app) return fail(404, { error: 'Leave application not found in your scope.' });
	if (app.applicant_user_id !== ctx.user.id) {
		return fail(403, { error: 'Only the applicant can upload documents to this application.' });
	}
	if (!['pending', 'clarification_requested'].includes(app.status)) {
		return fail(400, { error: 'Documents can only be uploaded while the application is pending or awaiting clarification.' });
	}
	const files = fd.getAll('documents').filter((f): f is File => f instanceof File && f.size > 0);
	if (!files.length) return fail(400, { error: 'Choose at least one file to upload.' });
	const uploaded = await uploadLeaveDocuments(ctx, applicationId, files);
	if (uploaded.error) {
		if (uploaded.uploadedPaths.length) {
			await ctx.supabase.storage.from(LEAVE_BUCKET).remove(uploaded.uploadedPaths);
		}
		return fail(400, { error: uploaded.error });
	}
	return { success: 'document_uploaded' };
}

export async function approvalLeaveAction(ctx: LeaveContext, fd: FormData) {
	const applicationId = text(fd, 'application_id');
	const decision = text(fd, 'decision');
	const remarks = text(fd, 'remarks');
	if (!applicationId || !['approved', 'rejected', 'clarification'].includes(decision)) {
		return fail(400, { error: 'Invalid approval action.' });
	}
	const { error: err } = await ctx.supabase.rpc('act_leave_approval', {
		p_payload: { application_id: applicationId, decision, remarks }
	});
	if (err) return rpcFail(err);
	return { success: decision === 'clarification' ? 'clarification_sent' : decision };
}

export async function clarificationLeaveAction(ctx: LeaveContext, fd: FormData) {
	const { error: err } = await ctx.supabase.rpc('resubmit_leave_clarification', {
		p_payload: {
			application_id: text(fd, 'application_id'),
			clarification_text: text(fd, 'clarification_text')
		}
	});
	if (err) return rpcFail(err);
	return { success: 'clarification_submitted' };
}

export async function cancelLeaveAction(ctx: LeaveContext, fd: FormData) {
	const { error: err } = await ctx.supabase.rpc('cancel_leave_application', {
		p_payload: { application_id: text(fd, 'application_id'), reason: text(fd, 'reason') }
	});
	if (err) return rpcFail(err);
	return { success: 'cancelled' };
}

export async function requestCancellationLeaveAction(ctx: LeaveContext, fd: FormData) {
	const { error: err } = await ctx.supabase.rpc('request_leave_cancellation', {
		p_payload: { application_id: text(fd, 'application_id'), reason: text(fd, 'reason') }
	});
	if (err) return rpcFail(err);
	return { success: 'cancellation_requested' };
}

export async function decideCancellationLeaveAction(ctx: LeaveContext, fd: FormData) {
	const { error: err } = await ctx.supabase.rpc('decide_leave_cancellation', {
		p_payload: {
			application_id: text(fd, 'application_id'),
			decision: text(fd, 'decision'),
			remarks: text(fd, 'remarks')
		}
	});
	if (err) return rpcFail(err);
	return { success: text(fd, 'decision') === 'approve' ? 'cancellation_approved' : 'cancellation_rejected' };
}

export async function amendLeaveAction(ctx: LeaveContext, fd: FormData) {
	const payload: Record<string, string> = { application_id: text(fd, 'application_id') };
	for (const key of ['from_date', 'to_date', 'start_session', 'end_session', 'reason']) {
		const v = text(fd, key);
		if (v) payload[key] = v;
	}
	const { error: err } = await ctx.supabase.rpc('amend_pending_leave', { p_payload: payload });
	if (err) return rpcFail(err);
	return { success: 'modified' };
}

// ---------------------------------------------------------------------------
// Master management (University Admin / Principal per RPC scope checks)
// ---------------------------------------------------------------------------

function requireLeaveManager(ctx: LeaveContext) {
	if (!ctx.isAdmin && ctx.role !== 'principal') {
		return fail(403, { error: 'Only University Admin or Principal can manage leave masters.' });
	}
	return null;
}

async function toggleOrDeleteMaster(
	ctx: LeaveContext,
	table: string,
	fd: FormData
): Promise<{ success: string } | ReturnType<typeof fail>> {
	const intent = text(fd, 'intent');
	const id = text(fd, 'id');
	if (!id) return fail(400, { error: 'Record is required.' });
	if (intent === 'delete') {
		const { error: err } = await ctx.supabase
			.from(table)
			.delete()
			.eq('id', id)
			.eq('university_id', ctx.university.id);
		if (err) return fail(400, { error: friendlyRpcError(err.message) });
		return { success: 'deleted' };
	}
	if (intent === 'toggle') {
		const { data: current } = await ctx.supabase
			.from(table)
			.select('is_active')
			.eq('id', id)
			.eq('university_id', ctx.university.id)
			.maybeSingle();
		const { error: err } = await ctx.supabase
			.from(table)
			.update({ is_active: !(current as any)?.is_active })
			.eq('id', id)
			.eq('university_id', ctx.university.id);
		if (err) return fail(400, { error: friendlyRpcError(err.message) });
		return { success: 'saved' };
	}
	return { success: 'saved' };
}

export async function leaveTypeAction(ctx: LeaveContext, fd: FormData) {
	const denied = requireLeaveManager(ctx);
	if (denied) return denied;
	const intent = text(fd, 'intent');
	if (intent === 'toggle' || intent === 'delete') return toggleOrDeleteMaster(ctx, 'leave_types', fd);
	const row = {
		id: text(fd, 'id') || null,
		college_id: text(fd, 'college_id') || null,
		leave_code: text(fd, 'leave_code'),
		leave_name: text(fd, 'leave_name'),
		description: text(fd, 'description'),
		is_paid: checked(fd, 'is_paid'),
		requires_approval: checked(fd, 'requires_approval'),
		requires_document: checked(fd, 'requires_document'),
		document_required_after_days: num(fd, 'document_required_after_days'),
		maximum_consecutive_days: Math.round(num(fd, 'maximum_consecutive_days')),
		minimum_notice_days: Math.round(num(fd, 'minimum_notice_days')),
		maximum_days_per_application: num(fd, 'maximum_days_per_application'),
		allow_half_day: checked(fd, 'allow_half_day'),
		allow_past_date_application: checked(fd, 'allow_past_date_application'),
		allow_negative_balance: checked(fd, 'allow_negative_balance'),
		carry_forward_allowed: checked(fd, 'carry_forward_allowed'),
		maximum_carry_forward_days: num(fd, 'maximum_carry_forward_days'),
		encashment_allowed: checked(fd, 'encashment_allowed'),
		gender_restriction: text(fd, 'gender_restriction') || null,
		applicable_employment_types: csvList(fd, 'applicable_employment_types'),
		applicable_designations: csvList(fd, 'applicable_designations'),
		is_active: checked(fd, 'is_active'),
		display_order: Math.round(num(fd, 'display_order'))
	};
	const { error: err } = await ctx.supabase.rpc('upsert_leave_type', { p_row: row });
	if (err) return rpcFail(err);
	return { success: 'saved' };
}

export async function leavePolicyAction(ctx: LeaveContext, fd: FormData) {
	const denied = requireLeaveManager(ctx);
	if (denied) return denied;
	const intent = text(fd, 'intent');
	if (intent === 'toggle' || intent === 'delete') return toggleOrDeleteMaster(ctx, 'leave_policies', fd);
	const row = {
		id: text(fd, 'id') || null,
		college_id: text(fd, 'college_id') || null,
		policy_name: text(fd, 'policy_name'),
		effective_from: text(fd, 'effective_from'),
		effective_to: text(fd, 'effective_to') || null,
		employment_type_id: text(fd, 'employment_type_id') || null,
		designation_id: text(fd, 'designation_id') || null,
		leave_type_id: text(fd, 'leave_type_id'),
		annual_entitlement: num(fd, 'annual_entitlement'),
		monthly_accrual: num(fd, 'monthly_accrual'),
		accrual_method: text(fd, 'accrual_method') || 'annual_credit',
		carry_forward_allowed: checked(fd, 'carry_forward_allowed'),
		maximum_carry_forward: num(fd, 'maximum_carry_forward'),
		allow_negative_balance: checked(fd, 'allow_negative_balance'),
		maximum_negative_balance: num(fd, 'maximum_negative_balance'),
		minimum_service_days: Math.round(num(fd, 'minimum_service_days')),
		probation_applicable: checked(fd, 'probation_applicable'),
		encashment_allowed: checked(fd, 'encashment_allowed'),
		is_active: checked(fd, 'is_active')
	};
	const { error: err } = await ctx.supabase.rpc('upsert_leave_policy', { p_row: row });
	if (err) return rpcFail(err);
	return { success: 'saved' };
}

export async function leaveHolidayAction(ctx: LeaveContext, fd: FormData) {
	const denied = requireLeaveManager(ctx);
	if (denied) return denied;
	const intent = text(fd, 'intent');
	if (intent === 'toggle' || intent === 'delete') return toggleOrDeleteMaster(ctx, 'leave_holidays', fd);
	const deptIds = fd.getAll('applicable_department').map(String).filter(Boolean);
	const row = {
		id: text(fd, 'id') || null,
		college_id: text(fd, 'college_id') || null,
		holiday_name: text(fd, 'holiday_name'),
		holiday_date: text(fd, 'holiday_date'),
		holiday_type: text(fd, 'holiday_type') || 'public',
		applicable_departments: deptIds.length ? deptIds : null,
		applicable_employment_types: csvList(fd, 'applicable_employment_types').length
			? csvList(fd, 'applicable_employment_types')
			: null,
		is_active: checked(fd, 'is_active')
	};
	const { error: err } = await ctx.supabase.rpc('upsert_leave_holiday', { p_row: row });
	if (err) return rpcFail(err);
	return { success: 'saved' };
}

export async function importLeaveHolidaysAction(ctx: LeaveContext, fd: FormData) {
	const denied = requireLeaveManager(ctx);
	if (denied) return denied;
	const file = fd.get('holiday_file');
	if (!(file instanceof File) || file.size === 0) {
		return fail(400, { error: 'Choose a CSV file with columns: holiday_name, holiday_date, holiday_type (optional).' });
	}
	const content = await file.text();
	const lines = content.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
	let imported = 0;
	let firstError = '';
	for (const line of lines) {
		const cells = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
		const [name, date, type] = cells;
		if (!name || !ISO_DATE.test(date ?? '')) continue; // header / blank rows
		const { error: err } = await ctx.supabase.rpc('upsert_leave_holiday', {
			p_row: {
				college_id: text(fd, 'college_id') || null,
				holiday_name: name,
				holiday_date: date,
				holiday_type: type && ['public', 'college', 'department', 'restricted', 'festival', 'other'].includes(type) ? type : 'public',
				is_active: true
			}
		});
		if (err) firstError ||= err.message;
		else imported += 1;
	}
	if (!imported && firstError) return fail(400, { error: friendlyRpcError(firstError) });
	return { success: 'holidays_imported', imported, error: firstError || undefined };
}

export async function leaveWeeklyOffAction(ctx: LeaveContext, fd: FormData) {
	const denied = requireLeaveManager(ctx);
	if (denied) return denied;
	const intent = text(fd, 'intent');
	if (intent === 'delete') {
		const { error: err } = await ctx.supabase
			.from('leave_weekly_off_rules')
			.delete()
			.eq('id', text(fd, 'id'))
			.eq('university_id', ctx.university.id);
		if (err) return fail(400, { error: friendlyRpcError(err.message) });
		return { success: 'deleted' };
	}
	const row = {
		id: text(fd, 'id') || null,
		college_id: text(fd, 'college_id') || (ctx.role === 'principal' ? ctx.collegeId : null),
		department_id: text(fd, 'department_id') || null,
		weekday: Math.round(num(fd, 'weekday')),
		is_weekly_off: checked(fd, 'is_weekly_off'),
		effective_from: text(fd, 'effective_from') || null,
		effective_to: text(fd, 'effective_to') || null
	};
	const { error: err } = await ctx.supabase.rpc('upsert_leave_weekly_off', { p_row: row });
	if (err) return rpcFail(err);
	return { success: 'saved' };
}

export async function leaveWorkflowAction(ctx: LeaveContext, fd: FormData) {
	const denied = requireLeaveManager(ctx);
	if (denied) return denied;
	const intent = text(fd, 'intent');
	if (intent === 'toggle' || intent === 'delete') return toggleOrDeleteMaster(ctx, 'leave_approval_workflows', fd);
	const roles = fd
		.getAll('step_role')
		.map(String)
		.filter((r) => ['hod', 'principal', 'university_admin'].includes(r));
	const row = {
		id: text(fd, 'id') || null,
		college_id: text(fd, 'college_id') || null,
		department_id: text(fd, 'department_id') || null,
		leave_type_id: text(fd, 'leave_type_id') || null,
		employment_type_id: text(fd, 'employment_type_id') || null,
		designation_id: text(fd, 'designation_id') || null,
		workflow_name: text(fd, 'workflow_name'),
		workflow_code: text(fd, 'workflow_code'),
		min_leave_days: text(fd, 'min_leave_days') ? num(fd, 'min_leave_days') : null,
		max_leave_days: text(fd, 'max_leave_days') ? num(fd, 'max_leave_days') : null,
		effective_from: text(fd, 'effective_from') || null,
		effective_to: text(fd, 'effective_to') || null,
		is_active: checked(fd, 'is_active'),
		steps: roles.map((approver_role, i) => ({ step_order: i + 1, approver_role }))
	};
	const { error: err } = await ctx.supabase.rpc('upsert_leave_workflow', { p_row: row });
	if (err) return rpcFail(err);
	return { success: 'saved' };
}

export async function leaveSettingsAction(ctx: LeaveContext, fd: FormData) {
	const denied = requireLeaveManager(ctx);
	if (denied) return denied;
	const row = {
		college_id: ctx.isAdmin ? text(fd, 'college_id') || null : ctx.collegeId,
		numbering_format: text(fd, 'numbering_format') || 'LV-{YYYY}-{SEQ5}',
		leave_year_type: text(fd, 'leave_year_type') || 'calendar',
		leave_year_start_month: Math.round(num(fd, 'leave_year_start_month', 1)),
		first_half_name: text(fd, 'first_half_name') || 'First Half',
		second_half_name: text(fd, 'second_half_name') || 'Second Half',
		allow_half_day: checked(fd, 'allow_half_day'),
		count_holidays_as_leave: checked(fd, 'count_holidays_as_leave'),
		count_weekly_off_as_leave: checked(fd, 'count_weekly_off_as_leave'),
		allow_overlap_pending: checked(fd, 'allow_overlap_pending'),
		pending_reservation_enabled: checked(fd, 'pending_reservation_enabled'),
		cancellation_requires_approval: checked(fd, 'cancellation_requires_approval'),
		max_file_size_bytes: Math.round(num(fd, 'max_file_size_bytes', 10485760))
	};
	const { error: err } = await ctx.supabase.rpc('upsert_leave_settings', { p_row: row });
	if (err) return rpcFail(err);
	return { success: 'settings_saved' };
}

export async function leaveDelegationAction(ctx: LeaveContext, fd: FormData) {
	const { error: err } = await ctx.supabase.rpc('upsert_leave_delegation', {
		p_row: {
			id: text(fd, 'id') || null,
			college_id: text(fd, 'college_id') || null,
			original_approver_id: text(fd, 'original_approver_id'),
			delegated_approver_id: text(fd, 'delegated_approver_id'),
			valid_from: text(fd, 'valid_from'),
			valid_to: text(fd, 'valid_to'),
			reason: text(fd, 'reason'),
			is_active: checked(fd, 'is_active')
		}
	});
	if (err) return rpcFail(err);
	return { success: 'delegation_saved' };
}

export async function leaveAdjustmentRequestAction(ctx: LeaveContext, fd: FormData) {
	const { error: err } = await ctx.supabase.rpc('request_leave_adjustment', {
		p_payload: {
			faculty_id: text(fd, 'faculty_id'),
			leave_type_id: text(fd, 'leave_type_id'),
			adjustment_type: text(fd, 'adjustment_type'),
			units: num(fd, 'units'),
			reason: text(fd, 'reason')
		}
	});
	if (err) return rpcFail(err);
	return { success: 'adjustment_requested' };
}

export async function leaveAdjustmentDecideAction(ctx: LeaveContext, fd: FormData) {
	const { error: err } = await ctx.supabase.rpc('decide_leave_adjustment', {
		p_payload: {
			adjustment_id: text(fd, 'adjustment_id'),
			decision: text(fd, 'decision'),
			remarks: text(fd, 'remarks')
		}
	});
	if (err) return rpcFail(err);
	return { success: text(fd, 'decision') === 'approve' ? 'adjustment_approved' : 'adjustment_rejected' };
}

export async function handleLeaveAction(ctx: LeaveContext, name: string, fd: FormData) {
	switch (name) {
		case 'preview':
			return previewLeaveAction(ctx, fd);
		case 'submit':
			return submitLeaveAction(ctx, fd);
		case 'upload':
			return uploadLeaveDocumentsAction(ctx, fd);
		case 'approve':
			return approvalLeaveAction(ctx, fd);
		case 'clarification':
			return clarificationLeaveAction(ctx, fd);
		case 'cancel':
			return cancelLeaveAction(ctx, fd);
		case 'requestCancellation':
			return requestCancellationLeaveAction(ctx, fd);
		case 'decideCancellation':
			return decideCancellationLeaveAction(ctx, fd);
		case 'amend':
			return amendLeaveAction(ctx, fd);
		case 'type':
			return leaveTypeAction(ctx, fd);
		case 'policy':
			return leavePolicyAction(ctx, fd);
		case 'holiday':
			return leaveHolidayAction(ctx, fd);
		case 'importHolidays':
			return importLeaveHolidaysAction(ctx, fd);
		case 'weeklyOff':
			return leaveWeeklyOffAction(ctx, fd);
		case 'workflow':
			return leaveWorkflowAction(ctx, fd);
		case 'settings':
			return leaveSettingsAction(ctx, fd);
		case 'delegation':
			return leaveDelegationAction(ctx, fd);
		case 'adjustmentRequest':
			return leaveAdjustmentRequestAction(ctx, fd);
		case 'adjustmentDecide':
			return leaveAdjustmentDecideAction(ctx, fd);
		default:
			return fail(400, { error: 'Unknown leave action.' });
	}
}

export function leaveSuccessText(key: string): string {
	const map: Record<string, string> = {
		submitted: 'Leave application submitted successfully.',
		approved: 'Leave approved.',
		rejected: 'Leave application rejected.',
		clarification_sent: 'Returned for clarification.',
		clarification_submitted: 'Clarification submitted. The approver has been notified.',
		cancelled: 'Leave application cancelled.',
		cancellation_requested: 'Cancellation requested. An approver will decide.',
		cancellation_approved: 'Cancellation approved. Balance credited back.',
		cancellation_rejected: 'Cancellation rejected. Leave remains approved.',
		modified: 'Pending application dates updated.',
		document_uploaded: 'Document uploaded.',
		saved: 'Saved successfully.',
		deleted: 'Deleted.',
		settings_saved: 'Leave settings saved.',
		delegation_saved: 'Delegation saved.',
		adjustment_requested: 'Adjustment requested. An authorized administrator must approve it.',
		adjustment_approved: 'Adjustment approved and posted to the ledger.',
		adjustment_rejected: 'Adjustment rejected.',
		holidays_imported: 'Holidays imported.'
	};
	return map[key] ?? (key ? key.replace(/_/g, ' ') : '');
}

// ---------------------------------------------------------------------------
// Reports (role-scoped by the same loaders; used by /api/leave/export.*)
// ---------------------------------------------------------------------------

export const REPORT_KEYS = [
	'register',
	'faculty_history',
	'department',
	'college',
	'university',
	'leave_type',
	'monthly',
	'yearly',
	'pending',
	'approved',
	'rejected',
	'emergency',
	'on_leave_today',
	'upcoming',
	'balance',
	'adjustments',
	'approval_pending',
	'availability',
	'timetable_impact'
] as const;
export type LeaveReportKey = (typeof REPORT_KEYS)[number];

function detailReportRows(rows: any[]): Array<Record<string, unknown>> {
	return rows.map((r) => ({
		'Application No': r.leave_application_number,
		Faculty: r.faculty_name ?? '',
		'Employee Code': r.employee_code ?? '',
		Department: r.department_name ?? '',
		College: r.college_name ?? '',
		'Leave Type': r.leave_type_name ?? '',
		From: r.from_date,
		To: r.to_date,
		Sessions: `${r.start_session} to ${r.end_session}`,
		'Calendar Days': r.total_calendar_days,
		'Leave Units': r.total_leave_days,
		Status: leaveStatusLabel(r.status),
		Emergency: r.is_emergency ? 'Yes' : 'No',
		Reason: r.reason ?? '',
		Submitted: r.submitted_at ? String(r.submitted_at).slice(0, 10) : ''
	}));
}

function aggregateRows(rows: any[], keyFn: (r: any) => string, label: string) {
	const groups = new Map<string, { count: number; units: number; approved: number }>();
	for (const r of rows) {
		const key = keyFn(r) || 'Unspecified';
		const g = groups.get(key) ?? { count: 0, units: 0, approved: 0 };
		g.count += 1;
		g.units += Number(r.total_leave_days ?? 0) || 0;
		if (isOfficialAbsence(r.status)) g.approved += 1;
		groups.set(key, g);
	}
	return Array.from(groups.entries())
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([key, g]) => ({
			[label]: key,
			Applications: g.count,
			Approved: g.approved,
			'Leave Units': g.units
		}));
}

export async function loadLeaveReportRows(
	ctx: LeaveContext,
	report: LeaveReportKey,
	filters: LeaveListFilters = {}
): Promise<Array<Record<string, unknown>>> {
	const today = new Date().toISOString().slice(0, 10);

	if (report === 'balance') {
		const people = await loadFacultyPeople(ctx);
		const ids = people.map((p) => p.id);
		if (!ids.length) return [];
		let q = ctx.supabase
			.from('leave_balance_accounts')
			.select('*')
			.eq('university_id', ctx.university.id)
			.in('faculty_id', ids)
			.order('period_start', { ascending: false })
			.limit(2000);
		const { data } = await q;
		const peopleMap = new Map(people.map((p) => [p.id, p]));
		const { types } = await loadNameMaps(ctx);
		return (data ?? []).map((a: any) => ({
			Faculty: peopleMap.get(a.faculty_id)?.full_name ?? '',
			Department: peopleMap.get(a.faculty_id)?.department_name ?? '',
			College: peopleMap.get(a.faculty_id)?.college_name ?? '',
			'Leave Type': types.get(a.leave_type_id)?.leave_name ?? '',
			Period: `${a.period_start} to ${a.period_end}`,
			Opening: a.opening_balance,
			Credited: a.credited,
			Used: a.used,
			Pending: a.pending,
			Adjusted: a.adjusted,
			'Carry Forward': a.carry_forward,
			Closing: a.closing_balance,
			Available: Number(a.closing_balance) - Number(a.pending)
		}));
	}

	if (report === 'adjustments') {
		let q = ctx.supabase
			.from('leave_balance_adjustments')
			.select('*')
			.eq('university_id', ctx.university.id)
			.order('created_at', { ascending: false })
			.limit(1000);
		if (ctx.role === 'faculty') q = q.eq('faculty_id', ctx.faculty?.id ?? ZERO_UUID);
		else if (ctx.role === 'principal') q = q.eq('college_id', ctx.collegeId ?? ZERO_UUID);
		const { data } = await q;
		const people = await loadFacultyPeople(ctx);
		const peopleMap = new Map(people.map((p) => [p.id, p]));
		const { types } = await loadNameMaps(ctx);
		const profileIds = Array.from(
			new Set((data ?? []).flatMap((a: any) => [a.requested_by, a.approved_by].filter(Boolean)))
		) as string[];
		const names = new Map<string, string>();
		if (profileIds.length) {
			const { data: profs } = await ctx.supabase.from('profiles').select('id, full_name').in('id', profileIds);
			for (const p of profs ?? []) names.set(p.id, p.full_name);
		}
		return (data ?? []).map((a: any) => ({
			Faculty: peopleMap.get(a.faculty_id)?.full_name ?? '',
			'Leave Type': types.get(a.leave_type_id)?.leave_name ?? '',
			Type: a.adjustment_type,
			Units: a.units,
			Reason: a.reason,
			Status: a.status,
			RequestedBy: names.get(a.requested_by) ?? '',
			ApprovedBy: a.approved_by ? names.get(a.approved_by) ?? '' : '',
			Date: String(a.created_at).slice(0, 10)
		}));
	}

	const { rows } = await loadLeaveList(ctx, { ...filters, status: 'all', page: 1, pageSize: 500 });
	const todayStr = today;
	const filtered = (fn: (r: any) => boolean) => rows.filter(fn);

	switch (report) {
		case 'register':
		case 'faculty_history':
			return detailReportRows(rows);
		case 'pending':
			return detailReportRows(filtered((r) => r.status === 'pending'));
		case 'approval_pending':
			return detailReportRows(filtered((r) => isPendingLike(r.status)));
		case 'approved':
			return detailReportRows(filtered((r) => r.status === 'approved'));
		case 'rejected':
			return detailReportRows(filtered((r) => r.status === 'rejected'));
		case 'emergency':
			return detailReportRows(filtered((r) => r.is_emergency));
		case 'on_leave_today':
			return detailReportRows(
				filtered((r) => isOfficialAbsence(r.status) && r.from_date <= todayStr && todayStr <= r.to_date)
			);
		case 'upcoming':
			return detailReportRows(filtered((r) => isOfficialAbsence(r.status) && r.from_date > todayStr));
		case 'department':
			return aggregateRows(rows, (r) => r.department_name ?? 'Unspecified', 'Department');
		case 'college':
			return aggregateRows(rows, (r) => r.college_name ?? 'Unspecified', 'College');
		case 'university':
			return aggregateRows(rows, () => 'University', 'University');
		case 'leave_type':
			return aggregateRows(rows, (r) => r.leave_type_name ?? 'Leave', 'Leave Type');
		case 'monthly':
			return aggregateRows(rows, (r) => String(r.from_date).slice(0, 7), 'Month');
		case 'yearly':
			return aggregateRows(rows, (r) => String(r.from_date).slice(0, 4), 'Year');
		case 'availability': {
			const avail = await loadAvailability(ctx, {
				from: filters.from || `${todayStr.slice(0, 8)}01`,
				to: filters.to || todayStr.slice(0, 8) + '28',
				departmentId: filters.departmentId || undefined,
				collegeId: filters.collegeId || undefined
			});
			const byFaculty = new Map<string, any[]>();
			for (const a of avail.applications) {
				if (!isOfficialAbsence(a.status)) continue;
				const list = byFaculty.get(a.faculty_id) ?? [];
				list.push(a);
				byFaculty.set(a.faculty_id, list);
			}
			return avail.people.map((p) => {
				const list = byFaculty.get(p.id) ?? [];
				return {
					Faculty: p.full_name,
					Department: p.department_name ?? '',
					College: p.college_name ?? '',
					'Approved Leaves In Period': list.length,
					'Leave Units': list.reduce((s, a) => s + (Number(a.total_leave_days) || 0), 0),
					Dates: list.map((a) => `${a.from_date} to ${a.to_date}`).join('; ')
				};
			});
		}
		case 'timetable_impact': {
			const approved = filtered((r) => r.status === 'approved').slice(0, 50);
			const out: Array<Record<string, unknown>> = [];
			for (const app of approved) {
				const { data } = await ctx.supabase.rpc('get_leave_timetable_impact', { p_application_id: app.id });
				for (const lecture of (data ?? []) as any[]) {
					out.push({
						'Application No': app.leave_application_number,
						Faculty: app.faculty_name ?? '',
						Date: lecture.lecture_date,
						'Start Time': lecture.start_time,
						'End Time': lecture.end_time,
						Subject: lecture.subject_label,
						Room: lecture.room_label,
						Session: lecture.session_type,
						'Published Version': lecture.is_published_version ? 'Yes' : 'No'
					});
				}
			}
			return out;
		}
		default:
			return detailReportRows(rows);
	}
}

export function leaveReportTitle(report: LeaveReportKey): string {
	const titles: Record<LeaveReportKey, string> = {
		register: 'Faculty Leave Register',
		faculty_history: 'Faculty Leave History',
		department: 'Department-wise Leave Report',
		college: 'College-wise Leave Report',
		university: 'University-wide Leave Report',
		leave_type: 'Leave Type-wise Report',
		monthly: 'Monthly Leave Report',
		yearly: 'Yearly Leave Report',
		pending: 'Pending Leave Applications',
		approved: 'Approved Leave Applications',
		rejected: 'Rejected Leave Applications',
		emergency: 'Emergency Leave Report',
		on_leave_today: 'Faculty On Leave Today',
		upcoming: 'Upcoming Leave Report',
		balance: 'Leave Balance Report',
		adjustments: 'Leave Adjustment Report',
		approval_pending: 'Approval Pending Report',
		availability: 'Department Availability Report',
		timetable_impact: 'Timetable Impact Report'
	};
	return titles[report];
}



// ---------------------------------------------------------------------------
// Scoped adjustment / delegation / audit listings
// ---------------------------------------------------------------------------

export async function loadLeaveAdjustments(ctx: LeaveContext, status?: string) {
	let q = ctx.supabase
		.from('leave_balance_adjustments')
		.select('*')
		.eq('university_id', ctx.university.id)
		.order('created_at', { ascending: false })
		.limit(300);
	if (status && status !== 'all') q = q.eq('status', status);
	if (ctx.role === 'faculty') q = q.eq('faculty_id', ctx.faculty?.id ?? ZERO_UUID);
	else if (ctx.role === 'hod') {
		const people = await loadFacultyPeople(ctx);
		q = q.in('faculty_id', people.map((p) => p.id).length ? people.map((p) => p.id) : [ZERO_UUID]);
	} else if (ctx.role === 'principal') q = q.eq('college_id', ctx.collegeId ?? ZERO_UUID);
	const { data, error: err } = await q;
	if (err) throw new Error(`Unable to load leave adjustments: ${err.message}. ${LEAVE_MIGRATION_HINT}`);
	const people = await loadFacultyPeople(ctx);
	const peopleMap = new Map(people.map((p) => [p.id, p]));
	const { types } = await loadNameMaps(ctx);
	const profileIds = Array.from(
		new Set((data ?? []).flatMap((a: any) => [a.requested_by, a.approved_by].filter(Boolean)))
	) as string[];
	const names = new Map<string, string>();
	if (profileIds.length) {
		const { data: profs } = await ctx.supabase.from('profiles').select('id, full_name').in('id', profileIds);
		for (const p of profs ?? []) names.set(p.id, p.full_name);
	}
	return (data ?? []).map((a: any) => ({
		...a,
		faculty_name: peopleMap.get(a.faculty_id)?.full_name ?? 'Faculty',
		leave_type_name: types.get(a.leave_type_id)?.leave_name ?? 'Leave',
		requested_by_name: names.get(a.requested_by) ?? '',
		approved_by_name: a.approved_by ? names.get(a.approved_by) ?? '' : ''
	}));
}

export async function loadLeaveDelegations(ctx: LeaveContext) {
	let q = ctx.supabase
		.from('leave_delegations')
		.select('*')
		.eq('university_id', ctx.university.id)
		.order('valid_from', { ascending: false })
		.limit(200);
	if (ctx.role === 'principal') q = q.eq('college_id', ctx.collegeId ?? ZERO_UUID);
	else if (ctx.role === 'hod' || ctx.role === 'faculty') {
		q = q.or(`original_approver_id.eq.${ctx.user.id},delegated_approver_id.eq.${ctx.user.id}`);
	}
	const { data, error: err } = await q;
	if (err) throw new Error(`Unable to load leave delegations: ${err.message}. ${LEAVE_MIGRATION_HINT}`);
	const profileIds = Array.from(
		new Set((data ?? []).flatMap((d: any) => [d.original_approver_id, d.delegated_approver_id, d.approved_by].filter(Boolean)))
	) as string[];
	const names = new Map<string, string>();
	if (profileIds.length) {
		const { data: profs } = await ctx.supabase.from('profiles').select('id, full_name').in('id', profileIds);
		for (const p of profs ?? []) names.set(p.id, p.full_name);
	}
	const { colleges } = await loadNameMaps(ctx);
	return (data ?? []).map((d: any) => ({
		...d,
		original_name: names.get(d.original_approver_id) ?? '',
		delegated_name: names.get(d.delegated_approver_id) ?? '',
		college_name: colleges.get(d.college_id) ?? null
	}));
}

export async function loadLeaveHistory(
	ctx: LeaveContext,
	filters: LeaveListFilters & { eventType?: string } = {}
) {
	let q = ctx.supabase
		.from('leave_events')
		.select('*, application:leave_applications(leave_application_number, faculty_id, department_id, college_id, status)')
		.eq('university_id', ctx.university.id)
		.order('created_at', { ascending: false })
		.limit(500);
	if (ctx.role === 'faculty') {
		const { rows } = await loadLeaveList(ctx, { page: 1, pageSize: 500 });
		const ids = rows.map((r: any) => r.id);
		q = ids.length ? q.in('leave_application_id', ids) : q.eq('leave_application_id', ZERO_UUID);
	} else if (ctx.role === 'hod' || ctx.role === 'principal') {
		q = q.not('leave_application_id', 'is', null);
	}
	if (filters.eventType && filters.eventType !== 'all') q = q.eq('event_type', filters.eventType);
	if (filters.status && filters.status !== 'all') q = q.eq('new_status', filters.status);
	const { data, error: err } = await q;
	if (err) throw new Error(`Unable to load leave history: ${err.message}. ${LEAVE_MIGRATION_HINT}`);
	const rows = (data ?? []).filter((e: any) => {
		const app = e.application as any;
		if (!app) return ctx.isAdmin;
		if (ctx.role === 'hod') return app.department_id === ctx.departmentId;
		if (ctx.role === 'principal') return app.college_id === ctx.collegeId;
		return true;
	});
	const profileIds = Array.from(new Set(rows.map((e: any) => e.performed_by).filter(Boolean))) as string[];
	const names = new Map<string, string>();
	if (profileIds.length) {
		const { data: profs } = await ctx.supabase.from('profiles').select('id, full_name').in('id', profileIds);
		for (const p of profs ?? []) names.set(p.id, p.full_name);
	}
	return rows.map((e: any) => ({ ...e, performed_by_name: e.performed_by ? names.get(e.performed_by) ?? '' : 'System' }));
}
