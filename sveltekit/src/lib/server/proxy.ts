import { error, fail } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import {
	leaveContext,
	sanitizeSearch,
	ZERO_UUID,
	type FacultyPerson,
	type LeaveContext
} from './leave';
import { validateAllocationForm, validateDeclineReason } from '../shared/proxy-utils';

export { toCsv, toExcelHtml } from './assignments';

export const PROXY_MIGRATION_HINT =
	'This module needs migration 202612110024_phase13_faculty_proxy_management.sql. Apply it in the Supabase SQL Editor, then reload.';

export type ProxyContext = LeaveContext;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function friendlyRpcError(message: string): string {
	if (/does not exist|schema cache|could not find the function/i.test(message)) return PROXY_MIGRATION_HINT;
	return message;
}

function rpcFail(err: { message: string }) {
	return fail(400, { error: friendlyRpcError(err.message) });
}

export async function proxyContext(event: RequestEvent, allowedRoles?: string[]): Promise<ProxyContext> {
	return leaveContext(event, allowedRoles);
}

export function proxyBasePathForRole(role: string | null): string {
	if (role === 'principal') return '/principal/proxy';
	if (role === 'university_admin') return '/admin/proxy';
	if (role === 'hod') return '/hod/proxy';
	if (role === 'student') return '/student/proxy';
	return '/faculty/proxy';
}

function text(fd: FormData, name: string): string {
	const v = fd.get(name);
	return typeof v === 'string' ? v.trim() : '';
}
function checked(fd: FormData, name: string): boolean {
	return fd.get(name) === 'on' || fd.get(name) === 'true';
}
function num(fd: FormData, name: string, fallback = 0): number {
	const raw = text(fd, name);
	const n = Number(raw);
	return Number.isFinite(n) && raw !== '' ? n : fallback;
}

// ---------------------------------------------------------------------------
// Masters / settings
// ---------------------------------------------------------------------------

export async function loadEffectiveProxySettings(ctx: ProxyContext, collegeIdOverride?: string | null) {
	const { data, error: err } = await ctx.supabase
		.from('proxy_settings')
		.select('*')
		.eq('university_id', ctx.university.id);
	if (err) throw new Error(`Unable to load proxy settings: ${err.message}. ${PROXY_MIGRATION_HINT}`);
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
			numbering_format: 'PX-{YYYY}-{SEQ5}',
			same_department_priority: 30,
			same_subject_priority: 40,
			same_branch_priority: 20,
			verified_eligibility_priority: 10,
			cross_department_allowed: true,
			cross_college_allowed: false,
			maximum_daily_proxy_lectures: 0,
			maximum_weekly_proxy_lectures: 0,
			maximum_consecutive_lectures: 0,
			minimum_break_between_lectures: 0,
			workload_limit_enabled: false,
			workload_calculation_method: 'count_lectures',
			subject_eligibility_policy: 'allocation_or_same_subject',
			require_proxy_acceptance: true,
			require_hod_approval: true,
			require_principal_approval: false,
			allow_manual_override: true,
			allow_emergency_allocation: true,
			auto_suggest_enabled: true,
			auto_allocate_enabled: false
		}
	};
}

export async function loadProxyMasters(ctx: ProxyContext) {
	const uni = ctx.university.id;
	const scopedCollege = (q: any) => {
		let query = q.eq('university_id', uni);
		if (ctx.role !== 'university_admin' && ctx.collegeId) {
			query = query.or(`college_id.is.null,college_id.eq.${ctx.collegeId}`);
		}
		return query;
	};
	const [reasonsRes, statusesRes, collegesRes, deptsRes, settings, entries] = await Promise.all([
		scopedCollege(ctx.supabase.from('proxy_reasons').select('*').order('display_order')),
		ctx.supabase.from('proxy_statuses').select('*').eq('university_id', uni).order('display_order'),
		ctx.supabase.from('colleges').select('id, college_name, college_code').eq('university_id', uni).order('college_name'),
		ctx.supabase.from('departments').select('id, college_id, department_name').eq('university_id', uni).order('department_name'),
		loadEffectiveProxySettings(ctx),
		loadTimetableEntryOptions(ctx)
	]);
	if (reasonsRes.error) throw new Error(`Unable to load proxy reasons: ${reasonsRes.error.message}. ${PROXY_MIGRATION_HINT}`);
	if (statusesRes.error) throw new Error(`Unable to load proxy statuses: ${statusesRes.error.message}. ${PROXY_MIGRATION_HINT}`);
	const departments = (deptsRes.data ?? []).filter((d: any) =>
		ctx.role === 'principal' || ctx.role === 'hod' ? d.college_id === ctx.collegeId : true
	);
	return {
		reasons: reasonsRes.data ?? [],
		statuses: statusesRes.data ?? [],
		colleges: collegesRes.data ?? [],
		departments,
		settings,
		timetableEntries: entries
	};
}

/** College-wide candidate pool for allocation forms (SQL pool is same-college unless settings allow cross-college). */
export async function loadProxyFacultyPeople(ctx: ProxyContext): Promise<FacultyPerson[]> {
	let query = ctx.supabase
		.from('faculty_profiles')
		.select(
			'id, profile_id, full_name, employee_code, college_id, primary_department_id, employment_type_id, designation_id, gender, employment_status'
		)
		.eq('university_id', ctx.university.id)
		.order('full_name');
	if (ctx.role === 'principal' || ctx.role === 'hod') query = query.eq('college_id', ctx.collegeId ?? ZERO_UUID);
	else if (ctx.role === 'faculty') query = query.eq('profile_id', ctx.user.id);
	const [peopleRes, collegesRes, deptsRes, empRes, desRes] = await Promise.all([
		query.limit(2000),
		ctx.supabase.from('colleges').select('id, college_name').eq('university_id', ctx.university.id),
		ctx.supabase.from('departments').select('id, department_name').eq('university_id', ctx.university.id),
		ctx.supabase.from('employment_types').select('id, employment_type_code').eq('university_id', ctx.university.id),
		ctx.supabase.from('faculty_designations').select('id, designation_code').eq('university_id', ctx.university.id)
	]);
	if (peopleRes.error) throw new Error(`Unable to load faculty: ${peopleRes.error.message}. ${PROXY_MIGRATION_HINT}`);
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
		gender: p.gender,
		employment_status: p.employment_status ?? 'Active'
	})) as FacultyPerson[];
}

async function loadNameMaps(ctx: ProxyContext) {
	const [subjectsRes, deptsRes, collegesRes, reasonsRes] = await Promise.all([
		ctx.supabase.from('subjects').select('id, name').eq('university_id', ctx.university.id),
		ctx.supabase.from('departments').select('id, department_name').eq('university_id', ctx.university.id),
		ctx.supabase.from('colleges').select('id, college_name').eq('university_id', ctx.university.id),
		ctx.supabase.from('proxy_reasons').select('id, reason_name, reason_code').eq('university_id', ctx.university.id)
	]);
	return {
		subjects: new Map((subjectsRes.data ?? []).map((s: any) => [s.id, s.name])),
		departments: new Map((deptsRes.data ?? []).map((d: any) => [d.id, d.department_name])),
		colleges: new Map((collegesRes.data ?? []).map((c: any) => [c.id, c.college_name])),
		reasons: new Map((reasonsRes.data ?? []).map((r: any) => [r.id, r]))
	};
}

type NameMaps = Awaited<ReturnType<typeof loadNameMaps>>;

function enrichRequirement(row: any, people: Map<string, FacultyPerson>, maps: NameMaps) {
	const original = people.get(row.original_faculty_id);
	const reason = row.proxy_reason_id ? maps.reasons.get(row.proxy_reason_id) : null;
	return {
		...row,
		original_faculty_name: original?.full_name ?? row.original_faculty_name ?? 'Faculty',
		original_employee_code: original?.employee_code ?? null,
		department_name: row.department_id ? maps.departments.get(row.department_id) ?? null : null,
		college_name: row.college_id ? maps.colleges.get(row.college_id) ?? null : null,
		subject_name: row.subject_id ? maps.subjects.get(row.subject_id) ?? null : null,
		reason_name: reason?.reason_name ?? null,
		reason_code: reason?.reason_code ?? null,
		status_label: row.requirement_status
	};
}

function enrichAllocation(row: any, people: Map<string, FacultyPerson>, maps: NameMaps) {
	const original = people.get(row.original_faculty_id);
	const proxy = people.get(row.proxy_faculty_id);
	return {
		...row,
		original_faculty_name: proxy ? row.original_faculty_name ?? original?.full_name ?? 'Faculty' : original?.full_name ?? row.original_faculty_name ?? 'Faculty',
		proxy_faculty_name: proxy?.full_name ?? row.proxy_faculty_name ?? 'Faculty',
		proxy_employee_code: proxy?.employee_code ?? null,
		department_name: row.department_id ? maps.departments.get(row.department_id) ?? proxy?.department_name ?? null : null,
		college_name: row.college_id ? maps.colleges.get(row.college_id) ?? null : null,
		subject_name: row.subject_id ? maps.subjects.get(row.subject_id) ?? row.subject_label ?? null : row.subject_label ?? null,
		proxy_date_resolved: row.proxy_date ?? row.allocation_date,
		status_label: row.allocation_status
	};
}

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

export type ProxyListFilters = {
	status?: string;
	facultyId?: string;
	originalFacultyId?: string;
	collegeId?: string;
	departmentId?: string;
	q?: string;
	from?: string;
	to?: string;
	page?: number;
	pageSize?: number;
};

export function proxyFiltersFromUrl(url: URL): ProxyListFilters {
	return {
		status: url.searchParams.get('status') ?? 'all',
		facultyId: url.searchParams.get('faculty') ?? '',
		originalFacultyId: url.searchParams.get('original') ?? '',
		collegeId: url.searchParams.get('college') ?? '',
		departmentId: url.searchParams.get('department') ?? '',
		q: url.searchParams.get('q') ?? '',
		from: url.searchParams.get('from') ?? '',
		to: url.searchParams.get('to') ?? '',
		page: Math.max(1, Number(url.searchParams.get('page') ?? '1') || 1),
		pageSize: Math.min(100, Math.max(1, Number(url.searchParams.get('pageSize') ?? '25') || 25))
	};
}

function applyRequirementScope(ctx: ProxyContext, query: any) {
	if (ctx.role === 'faculty') return query.eq('original_faculty_id', ctx.faculty?.id ?? ZERO_UUID);
	if (ctx.role === 'hod') return query.eq('department_id', ctx.departmentId ?? ZERO_UUID);
	if (ctx.role === 'principal') return query.eq('college_id', ctx.collegeId ?? ZERO_UUID);
	return query;
}

function applyAllocationScope(ctx: ProxyContext, query: any) {
	if (ctx.role === 'faculty') {
		const fid = ctx.faculty?.id ?? ZERO_UUID;
		return query.or(`proxy_faculty_id.eq.${fid},original_faculty_id.eq.${fid}`);
	}
	if (ctx.role === 'hod') return query.eq('department_id', ctx.departmentId ?? ZERO_UUID);
	if (ctx.role === 'principal') return query.eq('college_id', ctx.collegeId ?? ZERO_UUID);
	return query;
}

export async function loadRequirementList(ctx: ProxyContext, filters: ProxyListFilters = {}) {
	const page = Math.max(1, filters.page ?? 1);
	const pageSize = Math.min(500, Math.max(1, filters.pageSize ?? 25));
	let query = applyRequirementScope(
		ctx,
		ctx.supabase.from('proxy_requirements').select('*', { count: 'exact' }).eq('university_id', ctx.university.id)
	);
	if (filters.status && filters.status !== 'all') query = query.eq('requirement_status', filters.status);
	if (filters.originalFacultyId && ctx.role !== 'faculty') query = query.eq('original_faculty_id', filters.originalFacultyId);
	if (filters.collegeId && ctx.isAdmin) query = query.eq('college_id', filters.collegeId);
	if (filters.departmentId) query = query.eq('department_id', filters.departmentId);
	if (filters.from) query = query.gte('proxy_date', filters.from);
	if (filters.to) query = query.lte('proxy_date', filters.to);
	const q = sanitizeSearch(filters.q ?? '');
	if (q) {
		const p = `%${q}%`;
		query = query.or(`requirement_number.ilike.${p},reason_details.ilike.${p}`);
	}
	const { data, error: err, count } = await query
		.order('proxy_date', { ascending: false })
		.order('start_time', { ascending: true })
		.range((page - 1) * pageSize, page * pageSize - 1);
	if (err) throw new Error(`Unable to load proxy requirements: ${err.message}. ${PROXY_MIGRATION_HINT}`);
	const [people, maps] = await Promise.all([loadProxyFacultyPeople(ctx), loadNameMaps(ctx)]);
	const peopleMap = new Map(people.map((p) => [p.id, p]));
	return {
		rows: (data ?? []).map((r: any) => enrichRequirement(r, peopleMap, maps)),
		total: count ?? (data ?? []).length,
		page,
		pageSize
	};
}

export async function loadAllocationList(ctx: ProxyContext, filters: ProxyListFilters = {}) {
	const page = Math.max(1, filters.page ?? 1);
	const pageSize = Math.min(500, Math.max(1, filters.pageSize ?? 25));
	let query = applyAllocationScope(
		ctx,
		ctx.supabase.from('proxy_allocations').select('*', { count: 'exact' }).eq('university_id', ctx.university.id)
	);
	if (filters.status && filters.status !== 'all') query = query.eq('allocation_status', filters.status);
	if (filters.facultyId && ctx.role !== 'faculty') query = query.eq('proxy_faculty_id', filters.facultyId);
	if (filters.originalFacultyId) query = query.eq('original_faculty_id', filters.originalFacultyId);
	if (filters.collegeId && ctx.isAdmin) query = query.eq('college_id', filters.collegeId);
	if (filters.departmentId) query = query.eq('department_id', filters.departmentId);
	if (filters.from) query = query.gte('proxy_date', filters.from);
	if (filters.to) query = query.lte('proxy_date', filters.to);
	const q = sanitizeSearch(filters.q ?? '');
	if (q) {
		const p = `%${q}%`;
		query = query.or(
			`allocation_reason.ilike.${p},allocation_remarks.ilike.${p},original_faculty_name.ilike.${p},proxy_faculty_name.ilike.${p}`
		);
	}
	const { data, error: err, count } = await query
		.order('proxy_date', { ascending: false })
		.order('allocation_date', { ascending: false })
		.range((page - 1) * pageSize, page * pageSize - 1);
	if (err) throw new Error(`Unable to load proxy allocations: ${err.message}. ${PROXY_MIGRATION_HINT}`);
	const [people, maps] = await Promise.all([loadProxyFacultyPeople(ctx), loadNameMaps(ctx)]);
	const peopleMap = new Map(people.map((p) => [p.id, p]));
	return {
		rows: (data ?? []).map((r: any) => enrichAllocation(r, peopleMap, maps)),
		total: count ?? (data ?? []).length,
		page,
		pageSize
	};
}

// ---------------------------------------------------------------------------
// Detail loaders
// ---------------------------------------------------------------------------

export async function loadRequirementDetail(ctx: ProxyContext, requirementId: string) {
	const { data: req, error: err } = await ctx.supabase
		.from('proxy_requirements')
		.select('*')
		.eq('id', requirementId)
		.eq('university_id', ctx.university.id)
		.maybeSingle();
	if (err) throw new Error(`Unable to load proxy requirement: ${err.message}. ${PROXY_MIGRATION_HINT}`);
	if (!req) error(404, 'Proxy requirement not found in your scope.');

	const [suggRes, allocRes, eventsRes, maps, people] = await Promise.all([
		ctx.supabase
			.from('proxy_suggestions')
			.select('*')
			.eq('proxy_requirement_id', requirementId)
			.eq('status', 'active')
			.order('priority_rank', { ascending: true })
			.order('priority_score', { ascending: false })
			.limit(200),
		ctx.supabase.from('proxy_allocations').select('*').eq('proxy_requirement_id', requirementId).order('created_at', { ascending: false }),
		ctx.supabase.from('proxy_events').select('*').eq('proxy_requirement_id', requirementId).order('created_at').limit(300),
		loadNameMaps(ctx),
		loadProxyFacultyPeople(ctx)
	]);
	const peopleMap = new Map(people.map((p) => [p.id, p]));

	let leaveInfo: any = null;
	if (req.leave_application_id) {
		const { data } = await ctx.supabase
			.from('leave_applications')
			.select('id, leave_application_number, status, from_date, to_date, reason')
			.eq('id', req.leave_application_id)
			.maybeSingle();
		leaveInfo = data ?? null;
	}

	const canManage =
		ctx.isAdmin ||
		(ctx.role === 'principal' && req.college_id === ctx.collegeId) ||
		(ctx.role === 'hod' && req.department_id === ctx.departmentId);

	return {
		requirement: enrichRequirement(req, peopleMap, maps),
		suggestions: (suggRes.data ?? []).map((s: any) => ({
			...s,
			faculty_name: peopleMap.get(s.suggested_faculty_id)?.full_name ?? 'Faculty',
			employee_code: peopleMap.get(s.suggested_faculty_id)?.employee_code ?? null,
			department_name: peopleMap.get(s.suggested_faculty_id)?.department_name ?? null
		})),
		allocations: (allocRes.data ?? []).map((a: any) => enrichAllocation(a, peopleMap, maps)),
		events: eventsRes.data ?? [],
		leaveInfo,
		canManage,
		isOriginalFaculty: ctx.faculty?.id === req.original_faculty_id
	};
}

export async function loadAllocationDetail(ctx: ProxyContext, allocationId: string) {
	const { data: alloc, error: err } = await ctx.supabase
		.from('proxy_allocations')
		.select('*')
		.eq('id', allocationId)
		.eq('university_id', ctx.university.id)
		.maybeSingle();
	if (err) throw new Error(`Unable to load proxy allocation: ${err.message}. ${PROXY_MIGRATION_HINT}`);
	if (!alloc) error(404, 'Proxy allocation not found in your scope.');

	const [stepsRes, responsesRes, eventsRes, overridesRes, maps, people] = await Promise.all([
		ctx.supabase.from('proxy_approval_steps').select('*').eq('proxy_allocation_id', allocationId).order('step_order'),
		ctx.supabase.from('proxy_responses').select('*').eq('proxy_allocation_id', allocationId).order('created_at'),
		ctx.supabase.from('proxy_events').select('*').eq('proxy_allocation_id', allocationId).order('created_at').limit(300),
		ctx.supabase.from('proxy_manual_overrides').select('*').eq('proxy_allocation_id', allocationId),
		loadNameMaps(ctx),
		loadProxyFacultyPeople(ctx)
	]);
	const peopleMap = new Map(people.map((p) => [p.id, p]));
	const steps = stepsRes.data ?? [];

	const pendingStep = steps.find((s: any) => s.step_kind === 'approval' && s.approval_status === 'Pending') ?? null;
	const stepRoleMatches =
		pendingStep &&
		((pendingStep.approver_role === 'hod' && ctx.role === 'hod' && alloc.department_id === ctx.departmentId) ||
			(pendingStep.approver_role === 'principal' && ctx.role === 'principal' && alloc.college_id === ctx.collegeId) ||
			ctx.isAdmin);
	const canActApproval = Boolean(
		pendingStep && stepRoleMatches && alloc.allocated_by && alloc.allocated_by !== ctx.user.id
	);

	const proxyPerson = peopleMap.get(alloc.proxy_faculty_id);
	const canRespond = Boolean(
		ctx.role === 'faculty' &&
			ctx.faculty?.id === alloc.proxy_faculty_id &&
			alloc.allocation_status === 'Awaiting Acceptance'
	);
	const canManage =
		ctx.isAdmin ||
		alloc.allocated_by === ctx.user.id ||
		(ctx.role === 'principal' && alloc.college_id === ctx.collegeId) ||
		(ctx.role === 'hod' && alloc.department_id === ctx.departmentId);

	let requirement: any = null;
	if (alloc.proxy_requirement_id) {
		const { data } = await ctx.supabase
			.from('proxy_requirements')
			.select('*')
			.eq('id', alloc.proxy_requirement_id)
			.maybeSingle();
		requirement = data ? enrichRequirement(data, peopleMap, maps) : null;
	}

	return {
		allocation: enrichAllocation(alloc, peopleMap, maps),
		requirement,
		steps,
		responses: responsesRes.data ?? [],
		events: eventsRes.data ?? [],
		overrides: overridesRes.data ?? [],
		pendingStep,
		canActApproval,
		canRespond,
		canManage,
		isProxyFaculty: ctx.faculty?.id === alloc.proxy_faculty_id,
		isOriginalFaculty: ctx.faculty?.id === alloc.original_faculty_id,
		proxyProfileId: proxyPerson?.profile_id ?? null
	};
}

export async function loadTimetableEntryOptions(ctx: ProxyContext) {
	let query = ctx.supabase
		.from('timetable_entries')
		.select('id, faculty_id, subject_id, start_time, end_time, day_id, room_id, semester_id, division_id, timetable_version_id')
		.eq('university_id', ctx.university.id)
		.order('start_time')
		.limit(1000);
	if (ctx.role === 'principal' || ctx.role === 'hod') query = query.eq('college_id', ctx.collegeId ?? ZERO_UUID);
	const { data, error: err } = await query;
	if (err) {
		// Older scratch schemas may lack scoped columns; fall back to unscoped read.
		const fallback = await ctx.supabase
			.from('timetable_entries')
			.select('id, faculty_id, subject_id, start_time, end_time, day_id, room_id, semester_id, division_id, timetable_version_id')
			.limit(1000);
		if (fallback.error) return [];
		return annotateEntries(ctx, fallback.data ?? []);
	}
	return annotateEntries(ctx, data ?? []);
}

async function annotateEntries(ctx: ProxyContext, rows: any[]) {
	const [people, maps, daysRes] = await Promise.all([
		loadProxyFacultyPeople(ctx),
		loadNameMaps(ctx),
		ctx.supabase.from('working_days').select('id, day_code, day_name')
	]);
	const peopleMap = new Map(people.map((p) => [p.id, p]));
	const dayMap = new Map((daysRes.data ?? []).map((d: any) => [d.id, d]));
	let entries = rows.map((e: any) => ({
		...e,
		faculty_name: peopleMap.get(e.faculty_id)?.full_name ?? 'Faculty',
		department_id: peopleMap.get(e.faculty_id)?.department_id ?? null,
		subject_name: e.subject_id ? maps.subjects.get(e.subject_id) ?? null : null,
		day_code: dayMap.get(e.day_id)?.day_code ?? null,
		day_name: dayMap.get(e.day_id)?.day_name ?? null
	}));
	if (ctx.role === 'hod') entries = entries.filter((e: any) => e.department_id === ctx.departmentId);
	return entries;
}

export async function loadWorkloadSnapshots(ctx: ProxyContext, facultyId?: string, date?: string) {
	let query = ctx.supabase
		.from('proxy_workload_snapshots')
		.select('*')
		.eq('university_id', ctx.university.id)
		.order('proxy_date', { ascending: false })
		.limit(500);
	if (ctx.role === 'faculty') query = query.eq('faculty_id', ctx.faculty?.id ?? ZERO_UUID);
	else if (ctx.role === 'hod' || ctx.role === 'principal') {
		const people = await loadProxyFacultyPeople(ctx);
		const ids = people.map((p) => p.id);
		if (!ids.length) return [];
		query = query.in('faculty_id', ids);
	}
	if (facultyId) query = query.eq('faculty_id', facultyId);
	if (date) query = query.eq('proxy_date', date);
	const { data, error: err } = await query;
	if (err) throw new Error(`Unable to load workload snapshots: ${err.message}. ${PROXY_MIGRATION_HINT}`);
	const people = await loadProxyFacultyPeople(ctx);
	const peopleMap = new Map(people.map((p) => [p.id, p]));
	return (data ?? []).map((s: any) => ({
		...s,
		faculty_name: peopleMap.get(s.faculty_id)?.full_name ?? 'Faculty'
	}));
}

export async function loadProxyHistory(ctx: ProxyContext, limit = 300) {
	let query = ctx.supabase
		.from('proxy_events')
		.select('*')
		.eq('university_id', ctx.university.id)
		.order('created_at', { ascending: false })
		.limit(limit);
	if (ctx.role === 'hod') query = query.eq('department_id', ctx.departmentId ?? ZERO_UUID);
	if (ctx.role === 'principal') query = query.eq('college_id', ctx.collegeId ?? ZERO_UUID);
	if (ctx.role === 'faculty') {
		// Events carry no faculty column; filter in TS via linked allocations/requirements.
		const mine = await loadAllocationList(ctx, { pageSize: 500 });
		const allocIds = new Set(mine.rows.map((r: any) => r.id));
		const { data, error: err } = await query.limit(2000);
		if (err) throw new Error(`Unable to load proxy history: ${err.message}. ${PROXY_MIGRATION_HINT}`);
		return (data ?? []).filter((e: any) => allocIds.has(e.proxy_allocation_id)).slice(0, limit);
	}
	const { data, error: err } = await query;
	if (err) throw new Error(`Unable to load proxy history: ${err.message}. ${PROXY_MIGRATION_HINT}`);
	return data ?? [];
}

export async function loadStudentPublished(ctx: ProxyContext, from: string, to: string) {
	const { data, error: err } = await ctx.supabase.rpc('student_published_proxy', {
		p_from: from,
		p_to: to
	});
	if (err) throw new Error(`Unable to load published proxy lectures: ${err.message}. ${PROXY_MIGRATION_HINT}`);
	return (data ?? []) as any[];
}

export async function loadAttendanceContext(ctx: ProxyContext, timetableEntryId: string, date: string) {
	const { data, error: err } = await ctx.supabase.rpc('get_proxy_attendance_context', {
		p_timetable_entry_id: timetableEntryId,
		p_date: date
	});
	if (err) return { error: friendlyRpcError(err.message), rows: [] as any[] };
	return { error: null, rows: (data ?? []) as any[] };
}

export async function evaluateCandidate(ctx: ProxyContext, requirementId: string, facultyId: string) {
	const { data, error: err } = await ctx.supabase.rpc('evaluate_proxy_candidate', {
		p_requirement_id: requirementId,
		p_faculty_id: facultyId
	});
	if (err) throw new Error(friendlyRpcError(err.message));
	return data as any;
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

function requireProxyManager(ctx: ProxyContext) {
	if (!ctx.isAdmin && ctx.role !== 'principal') {
		return fail(403, { error: 'Only University Admin or Principal can manage proxy settings and reasons.' });
	}
	return null;
}

function parseAllocatePayload(fd: FormData) {
	const payload = {
		proxy_requirement_id: text(fd, 'proxy_requirement_id'),
		proxy_faculty_id: text(fd, 'proxy_faculty_id'),
		allocation_type: text(fd, 'allocation_type') || 'Manual Allocation',
		allocation_reason: text(fd, 'allocation_reason'),
		remarks: text(fd, 'remarks'),
		override_type: text(fd, 'override_type'),
		override_reason: text(fd, 'override_reason')
	};
	const check = validateAllocationForm({
		proxyFacultyId: payload.proxy_faculty_id,
		allocationReason: payload.allocation_reason,
		remarks: payload.remarks,
		overrideType: payload.override_type,
		overrideReason: payload.override_reason,
		isEmergency: payload.allocation_type === 'Emergency Allocation'
	});
	if (check) return { error: check };
	if (!UUID_RE.test(payload.proxy_requirement_id)) return { error: 'Select a proxy requirement.' };
	const schema = z.object({
		proxy_requirement_id: z.string().uuid(),
		proxy_faculty_id: z.string().uuid(),
		allocation_type: z.enum(['Manual Allocation', 'Automatic Suggestion', 'Emergency Allocation']),
		allocation_reason: z.string().min(5).max(2000),
		remarks: z.string().max(2000).optional().default(''),
		override_type: z.string().max(120).optional().default(''),
		override_reason: z.string().max(1000).optional().default('')
	});
	const parsed = schema.safeParse(payload);
	if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the allocation details.' };
	return { data: parsed.data };
}

export async function allocateAction(ctx: ProxyContext, fd: FormData) {
	const parsed = parseAllocatePayload(fd);
	if ('error' in parsed) return fail(400, { error: parsed.error });
	const { error: err } = await ctx.supabase.rpc('allocate_proxy', {
		p_payload: {
			...parsed.data,
			override_type: parsed.data.override_type || null,
			override_reason: parsed.data.override_reason || null
		}
	});
	if (err) return rpcFail(err);
	return { success: 'allocated' };
}

export async function evaluateAction(ctx: ProxyContext, fd: FormData) {
	const requirementId = text(fd, 'proxy_requirement_id');
	const facultyId = text(fd, 'proxy_faculty_id');
	if (!UUID_RE.test(requirementId) || !UUID_RE.test(facultyId)) {
		return fail(400, { error: 'Select a requirement and a faculty member to evaluate.' });
	}
	try {
		const evaluation = await evaluateCandidate(ctx, requirementId, facultyId);
		return { success: 'evaluated', evaluation: JSON.stringify(evaluation) };
	} catch (e) {
		return fail(400, { error: e instanceof Error ? e.message : 'Evaluation failed.' });
	}
}

export async function approvalAction(ctx: ProxyContext, fd: FormData) {
	const allocationId = text(fd, 'proxy_allocation_id') || text(fd, 'allocation_id');
	const decision = text(fd, 'decision');
	const remarks = text(fd, 'remarks');
	if (!UUID_RE.test(allocationId)) return fail(400, { error: 'Proxy allocation not found.' });
	if (!['approve', 'reject'].includes(decision)) return fail(400, { error: 'Choose Approve or Reject.' });
	if (decision === 'reject' && remarks.length < 5)
		return fail(400, { error: 'Remarks are required when rejecting a proxy allocation.' });
	const { error: err } = await ctx.supabase.rpc('act_proxy_approval', {
		p_allocation_id: allocationId,
		p_decision: decision,
		p_remarks: remarks
	});
	if (err) return rpcFail(err);
	return { success: decision === 'approve' ? 'approved' : 'rejected' };
}

export async function respondAction(ctx: ProxyContext, fd: FormData) {
	const allocationId = text(fd, 'proxy_allocation_id') || text(fd, 'allocation_id');
	const response = text(fd, 'response');
	const remarks = text(fd, 'remarks');
	if (!UUID_RE.test(allocationId)) return fail(400, { error: 'Proxy allocation not found.' });
	if (!['Accepted', 'Rejected'].includes(response)) return fail(400, { error: 'Choose Accept or Decline.' });
	if (response === 'Rejected') {
		const check = validateDeclineReason(remarks);
		if (check) return fail(400, { error: check });
	}
	const { error: err } = await ctx.supabase.rpc('respond_proxy', {
		p_allocation_id: allocationId,
		p_response: response,
		p_remarks: remarks
	});
	if (err) return rpcFail(err);
	return { success: response === 'Accepted' ? 'accepted' : 'declined' };
}

export async function cancelAction(ctx: ProxyContext, fd: FormData) {
	const allocationId = text(fd, 'proxy_allocation_id') || text(fd, 'allocation_id');
	const reason = text(fd, 'reason') || text(fd, 'remarks');
	if (!UUID_RE.test(allocationId)) return fail(400, { error: 'Proxy allocation not found.' });
	if (reason.length < 5) return fail(400, { error: 'A cancellation reason (at least 5 characters) is required.' });
	const { error: err } = await ctx.supabase.rpc('cancel_proxy_allocation', {
		p_allocation_id: allocationId,
		p_reason: reason
	});
	if (err) return rpcFail(err);
	return { success: 'cancelled' };
}

export async function reassignAction(ctx: ProxyContext, fd: FormData) {
	const allocationId = text(fd, 'proxy_allocation_id') || text(fd, 'allocation_id');
	const newFacultyId = text(fd, 'new_faculty_id') || text(fd, 'proxy_faculty_id');
	const remarks = text(fd, 'remarks');
	if (!UUID_RE.test(allocationId) || !UUID_RE.test(newFacultyId))
		return fail(400, { error: 'Select the new proxy faculty member.' });
	const { error: err } = await ctx.supabase.rpc('reassign_proxy', {
		p_allocation_id: allocationId,
		p_new_faculty_id: newFacultyId,
		p_remarks: remarks,
		p_override_type: text(fd, 'override_type') || null,
		p_override_reason: text(fd, 'override_reason') || null
	});
	if (err) return rpcFail(err);
	return { success: 'reassigned' };
}

export async function createRequirementAction(ctx: ProxyContext, fd: FormData) {
	const payload = {
		timetable_entry_id: text(fd, 'timetable_entry_id'),
		proxy_date: text(fd, 'proxy_date'),
		proxy_reason_id: text(fd, 'proxy_reason_id') || null,
		reason_details: text(fd, 'reason_details')
	};
	if (!UUID_RE.test(payload.timetable_entry_id)) return fail(400, { error: 'Select a timetable lecture.' });
	if (!ISO_DATE.test(payload.proxy_date)) return fail(400, { error: 'Enter a valid lecture date.' });
	if (payload.reason_details.length < 5) return fail(400, { error: 'Reason details are required (at least 5 characters).' });
	const { error: err } = await ctx.supabase.rpc('create_proxy_requirement', { p_payload: payload });
	if (err) return rpcFail(err);
	return { success: 'requirement_created' };
}

export async function generateSuggestionsAction(ctx: ProxyContext, fd: FormData) {
	const requirementId = text(fd, 'proxy_requirement_id') || text(fd, 'requirement_id');
	if (!UUID_RE.test(requirementId)) return fail(400, { error: 'Proxy requirement not found.' });
	const { error: err } = await ctx.supabase.rpc('generate_proxy_suggestions', { p_requirement_id: requirementId });
	if (err) return rpcFail(err);
	return { success: 'suggestions_generated' };
}

export async function generateForLeaveAction(ctx: ProxyContext, fd: FormData) {
	const applicationId = text(fd, 'leave_application_id') || text(fd, 'application_id');
	if (!UUID_RE.test(applicationId)) return fail(400, { error: 'Select an approved leave application.' });
	const { error: err } = await ctx.supabase.rpc('generate_proxy_requirements_for_leave', {
		p_application_id: applicationId
	});
	if (err) return rpcFail(err);
	return { success: 'requirements_generated' };
}

export async function generateRangeAction(ctx: ProxyContext, fd: FormData) {
	const from = text(fd, 'from_date');
	const to = text(fd, 'to_date');
	if (!ISO_DATE.test(from) || !ISO_DATE.test(to) || to < from)
		return fail(400, { error: 'Enter a valid date range.' });
	const { error: err } = await ctx.supabase.rpc('generate_proxy_requirements_for_range', { p_from: from, p_to: to });
	if (err) return rpcFail(err);
	return { success: 'requirements_generated' };
}

export async function refreshWorkloadAction(ctx: ProxyContext, fd: FormData) {
	const facultyId = text(fd, 'faculty_id');
	const date = text(fd, 'proxy_date') || new Date().toISOString().slice(0, 10);
	if (!UUID_RE.test(facultyId)) return fail(400, { error: 'Select a faculty member.' });
	if (!ISO_DATE.test(date)) return fail(400, { error: 'Enter a valid date.' });
	const { error: err } = await ctx.supabase.rpc('refresh_proxy_workload', { p_faculty_id: facultyId, p_date: date });
	if (err) return rpcFail(err);
	return { success: 'workload_refreshed' };
}

export async function refreshCompletionsAction(ctx: ProxyContext, _fd: FormData) {
	const { error: err } = await ctx.supabase.rpc('refresh_proxy_completions');
	if (err) return rpcFail(err);
	return { success: 'completions_refreshed' };
}

export async function proxySettingsAction(ctx: ProxyContext, fd: FormData) {
	const denied = requireProxyManager(ctx);
	if (denied) return denied;
	const collegeId = ctx.isAdmin ? text(fd, 'college_id') || null : ctx.collegeId;
	const { effective } = await loadEffectiveProxySettings(ctx, collegeId);
	const existing = ctx.isAdmin && !collegeId
		? (await loadEffectiveProxySettings(ctx, null)).universityRow
		: collegeId
			? (await loadEffectiveProxySettings(ctx, collegeId)).collegeRow
			: effective;
	const base: any = existing ?? effective ?? {};
	const row = {
		...base,
		id: base?.id ?? null,
		college_id: collegeId,
		setting_name: text(fd, 'setting_name') || base?.setting_name || 'Proxy Settings',
		same_department_priority: num(fd, 'same_department_priority', Number(base?.same_department_priority ?? 30)),
		same_subject_priority: num(fd, 'same_subject_priority', Number(base?.same_subject_priority ?? 40)),
		same_branch_priority: num(fd, 'same_branch_priority', Number(base?.same_branch_priority ?? 20)),
		verified_eligibility_priority: num(fd, 'verified_eligibility_priority', Number(base?.verified_eligibility_priority ?? 10)),
		cross_department_allowed: checked(fd, 'cross_department_allowed'),
		cross_college_allowed: checked(fd, 'cross_college_allowed'),
		maximum_daily_proxy_lectures: Math.round(num(fd, 'maximum_daily_proxy_lectures', Number(base?.maximum_daily_proxy_lectures ?? 0))),
		maximum_weekly_proxy_lectures: Math.round(num(fd, 'maximum_weekly_proxy_lectures', Number(base?.maximum_weekly_proxy_lectures ?? 0))),
		maximum_consecutive_lectures: Math.round(num(fd, 'maximum_consecutive_lectures', Number(base?.maximum_consecutive_lectures ?? 0))),
		minimum_break_between_lectures: Math.round(num(fd, 'minimum_break_between_lectures', Number(base?.minimum_break_between_lectures ?? 0))),
		workload_limit_enabled: checked(fd, 'workload_limit_enabled'),
		workload_calculation_method: text(fd, 'workload_calculation_method') || base?.workload_calculation_method || 'count_lectures',
		subject_eligibility_policy: text(fd, 'subject_eligibility_policy') || base?.subject_eligibility_policy || 'allocation_or_same_subject',
		require_proxy_acceptance: checked(fd, 'require_proxy_acceptance'),
		require_hod_approval: checked(fd, 'require_hod_approval'),
		require_principal_approval: checked(fd, 'require_principal_approval'),
		allow_manual_override: checked(fd, 'allow_manual_override'),
		allow_emergency_allocation: checked(fd, 'allow_emergency_allocation'),
		auto_suggest_enabled: checked(fd, 'auto_suggest_enabled'),
		auto_allocate_enabled: checked(fd, 'auto_allocate_enabled'),
		numbering_format: text(fd, 'numbering_format') || base?.numbering_format || 'PX-{YYYY}-{SEQ5}',
		is_active: true
	};
	if (row.maximum_daily_proxy_lectures < 0 || row.maximum_weekly_proxy_lectures < 0 || row.maximum_consecutive_lectures < 0 || row.minimum_break_between_lectures < 0) {
		return fail(400, { error: 'Limits and break minutes cannot be negative (0 means unlimited where applicable).' });
	}
	const { error: err } = await ctx.supabase.rpc('upsert_proxy_settings', { p_row: row });
	if (err) return rpcFail(err);
	return { success: 'settings_saved' };
}

export async function proxyReasonAction(ctx: ProxyContext, fd: FormData) {
	const denied = requireProxyManager(ctx);
	if (denied) return denied;
	const intent = text(fd, 'intent');
	if (intent === 'toggle') {
		const reasonId = text(fd, 'reason_id');
		if (!UUID_RE.test(reasonId)) return fail(400, { error: 'Proxy reason not found.' });
		const { error: err } = await ctx.supabase.rpc('set_proxy_reason_active', {
			p_reason_id: reasonId,
			p_is_active: checked(fd, 'is_active')
		});
		if (err) return rpcFail(err);
		return { success: 'reason_saved' };
	}
	const row = {
		id: text(fd, 'reason_id') || null,
		college_id: ctx.isAdmin ? text(fd, 'college_id') || null : ctx.collegeId,
		reason_code: text(fd, 'reason_code').toUpperCase(),
		reason_name: text(fd, 'reason_name'),
		description: text(fd, 'description'),
		display_order: Math.round(num(fd, 'display_order', 0)),
		is_active: checked(fd, 'is_active')
	};
	if (!row.reason_code || row.reason_name.length < 2)
		return fail(400, { error: 'Reason code and name are required.' });
	const { error: err } = await ctx.supabase.rpc('upsert_proxy_reason', { p_row: row });
	if (err) return rpcFail(err);
	return { success: 'reason_saved' };
}

export async function handleProxyAction(ctx: ProxyContext, name: string, fd: FormData) {
	switch (name) {
		case 'allocate':
			return allocateAction(ctx, fd);
		case 'evaluate':
			return evaluateAction(ctx, fd);
		case 'approve':
			return approvalAction(ctx, fd);
		case 'respond':
			return respondAction(ctx, fd);
		case 'cancel':
			return cancelAction(ctx, fd);
		case 'reassign':
			return reassignAction(ctx, fd);
		case 'createRequirement':
			return createRequirementAction(ctx, fd);
		case 'generateSuggestions':
			return generateSuggestionsAction(ctx, fd);
		case 'generateForLeave':
			return generateForLeaveAction(ctx, fd);
		case 'generateRange':
			return generateRangeAction(ctx, fd);
		case 'refreshWorkload':
			return refreshWorkloadAction(ctx, fd);
		case 'refreshCompletions':
			return refreshCompletionsAction(ctx, fd);
		case 'settings':
			return proxySettingsAction(ctx, fd);
		case 'reason':
			return proxyReasonAction(ctx, fd);
		default:
			return fail(400, { error: 'Unknown proxy action.' });
	}
}

export function proxySuccessText(key: string): string {
	const map: Record<string, string> = {
		allocated: 'Proxy allocated.',
		approved: 'Proxy allocation approved.',
		rejected: 'Proxy allocation rejected.',
		accepted: 'Proxy accepted. The lecture is now yours to conduct.',
		declined: 'Proxy declined. The requirement has returned for reassignment.',
		cancelled: 'Proxy allocation cancelled.',
		reassigned: 'Proxy reassigned.',
		requirement_created: 'Proxy requirement created.',
		suggestions_generated: 'Eligibility suggestions generated.',
		requirements_generated: 'Proxy requirements generated from approved leave.',
		workload_refreshed: 'Workload snapshot refreshed.',
		completions_refreshed: 'Past accepted proxy lectures marked as completed.',
		settings_saved: 'Proxy settings saved.',
		reason_saved: 'Proxy reason saved.',
		evaluated: 'Eligibility evaluated.'
	};
	return map[key] ?? (key ? key.replace(/_/g, ' ') : '');
}

// ---------------------------------------------------------------------------
// Reports (role-scoped by the same loaders; used by /api/proxy/export.*)
// ---------------------------------------------------------------------------

export const REPORT_KEYS = [
	'register',
	'requirements',
	'suggestions',
	'acceptance',
	'pending_approval',
	'faculty_workload',
	'department',
	'college',
	'unresolved',
	'completed',
	'cancelled',
	'override',
	'daily',
	'monthly'
] as const;
export type ProxyReportKey = (typeof REPORT_KEYS)[number];

function allocationReportRows(rows: any[]): Array<Record<string, unknown>> {
	return rows.map((r) => ({
		Date: r.proxy_date_resolved ?? '',
		'Requirement No': r.requirement_number ?? '',
		'Original Faculty': r.original_faculty_name ?? '',
		'Proxy Faculty': r.proxy_faculty_name ?? '',
		Department: r.department_name ?? '',
		College: r.college_name ?? '',
		Subject: r.subject_name ?? '',
		Time: `${(r.start_time ?? '').slice(0, 5)}-${(r.end_time ?? '').slice(0, 5)}`,
		'Allocation Type': r.allocation_type ?? '',
		Status: r.allocation_status ?? '',
		Reason: r.allocation_reason ?? '',
		Remarks: r.allocation_remarks ?? ''
	}));
}

function requirementReportRows(rows: any[]): Array<Record<string, unknown>> {
	return rows.map((r) => ({
		Date: r.proxy_date ?? '',
		'Requirement No': r.requirement_number ?? '',
		'Original Faculty': r.original_faculty_name ?? '',
		Department: r.department_name ?? '',
		College: r.college_name ?? '',
		Subject: r.subject_name ?? '',
		Time: `${(r.start_time ?? '').slice(0, 5)}-${(r.end_time ?? '').slice(0, 5)}`,
		Reason: r.reason_name ?? r.reason_details ?? '',
		Status: r.requirement_status ?? '',
		'Leave Application': r.leave_application_id ?? ''
	}));
}

function aggregateAllocations(rows: any[], keyFn: (r: any) => string, label: string) {
	const groups = new Map<string, { count: number; accepted: number; completed: number; pending: number }>();
	for (const r of rows) {
		const key = keyFn(r) || 'Unspecified';
		const g = groups.get(key) ?? { count: 0, accepted: 0, completed: 0, pending: 0 };
		g.count += 1;
		if (r.allocation_status === 'Accepted') g.accepted += 1;
		if (r.allocation_status === 'Completed') g.completed += 1;
		if (r.allocation_status === 'Pending Approval' || r.allocation_status === 'Awaiting Acceptance') g.pending += 1;
		groups.set(key, g);
	}
	return Array.from(groups.entries())
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([key, g]) => ({
			[label]: key,
			Allocations: g.count,
			Accepted: g.accepted,
			Completed: g.completed,
			Pending: g.pending
		}));
}

export async function loadProxyReportRows(
	ctx: ProxyContext,
	report: ProxyReportKey,
	filters: ProxyListFilters = {}
): Promise<Array<Record<string, unknown>>> {
	const today = new Date().toISOString().slice(0, 10);

	if (report === 'requirements' || report === 'unresolved') {
		const merged: ProxyListFilters = { ...filters };
		if (report === 'unresolved') merged.status = 'Unresolved';
		const list = await loadRequirementList(ctx, { ...merged, pageSize: 500 });
		let rows = list.rows;
		if (report === 'unresolved') {
			rows = rows.filter((r: any) => r.requirement_status === 'Unresolved' || r.requirement_status === 'Required');
		}
		return requirementReportRows(rows);
	}

	if (report === 'faculty_workload') {
		const snapshots = await loadWorkloadSnapshots(ctx, filters.facultyId || undefined, filters.from || undefined);
		return snapshots.map((s: any) => ({
			Faculty: s.faculty_name ?? '',
			Date: s.proxy_date ?? '',
			'Scheduled Lectures': s.scheduled_lecture_count ?? '',
			Allocated: s.allocated_proxy_count ?? '',
			Completed: s.completed_proxy_count ?? '',
			'Daily Workload': s.daily_workload ?? '',
			'Weekly Workload': s.weekly_workload ?? '',
			Calculated: s.calculated_at ? String(s.calculated_at).slice(0, 10) : ''
		}));
	}

	if (report === 'suggestions') {
		const reqs = await loadRequirementList(ctx, { ...filters, pageSize: 500 });
		if (!reqs.rows.length) return [];
		const ids = reqs.rows.map((r: any) => r.id);
		const { data } = await ctx.supabase
			.from('proxy_suggestions')
			.select('*')
			.in('proxy_requirement_id', ids)
			.eq('status', 'active')
			.order('priority_rank', { ascending: true })
			.limit(2000);
		const people = await loadProxyFacultyPeople(ctx);
		const peopleMap = new Map(people.map((p) => [p.id, p]));
		const reqMap = new Map<string, Record<string, unknown>>();
		for (const requirement of reqs.rows) {
			reqMap.set(String(requirement.id), requirement);
		}
		return (data ?? []).map((s: any) => ({
			'Requirement No': reqMap.get(s.proxy_requirement_id)?.requirement_number ?? '',
			Date: reqMap.get(s.proxy_requirement_id)?.proxy_date ?? '',
			'Original Faculty': reqMap.get(s.proxy_requirement_id)?.original_faculty_name ?? '',
			'Suggested Faculty': peopleMap.get(s.suggested_faculty_id)?.full_name ?? '',
			Rank: s.priority_rank ?? '',
			Score: s.priority_score ?? '',
			Eligible: s.is_eligible ? 'Yes' : 'No',
			Reason: s.suggestion_reason ?? ''
		}));
	}

	const merged: ProxyListFilters = { ...filters, pageSize: 500 };
	if (report === 'pending_approval') merged.status = filters.status && filters.status !== 'all' ? filters.status : 'Pending Approval';
	if (report === 'completed') merged.status = 'Completed';
	if (report === 'cancelled') merged.status = 'Cancelled';
	const list = await loadAllocationList(ctx, merged);
	let rows = list.rows;

	if (report === 'acceptance') {
		return rows.map((r: any) => ({
			Date: r.proxy_date_resolved ?? '',
			'Original Faculty': r.original_faculty_name ?? '',
			'Proxy Faculty': r.proxy_faculty_name ?? '',
			Department: r.department_name ?? '',
			Status: r.allocation_status ?? '',
			Responded: r.responded_at ? String(r.responded_at).slice(0, 10) : '',
			'Response Reason': r.response_reason ?? ''
		}));
	}
	if (report === 'override') {
		const { data } = await ctx.supabase
			.from('proxy_manual_overrides')
			.select('*')
			.eq('university_id', ctx.university.id)
			.limit(2000);
		const byAlloc = new Map<string, Record<string, unknown>>();
		for (const allocation of rows) {
			byAlloc.set(String(allocation.id), allocation);
		}
		return (data ?? [])
			.filter((o: any) => byAlloc.has(o.proxy_allocation_id))
			.map((o: any) => ({
				Date: byAlloc.get(o.proxy_allocation_id)?.proxy_date_resolved ?? '',
				'Proxy Faculty': byAlloc.get(o.proxy_allocation_id)?.proxy_faculty_name ?? '',
				'Override Type': o.override_type ?? '',
				Reason: o.reason ?? '',
				'Approval Status': o.approval_status ?? ''
			}));
	}
	if (report === 'department') return aggregateAllocations(rows, (r) => r.department_name ?? '', 'Department');
	if (report === 'college') return aggregateAllocations(rows, (r) => r.college_name ?? '', 'College');
	if (report === 'daily') return aggregateAllocations(rows, (r) => String(r.proxy_date_resolved ?? today).slice(0, 10), 'Date');
	if (report === 'monthly') return aggregateAllocations(rows, (r) => String(r.proxy_date_resolved ?? today).slice(0, 7), 'Month');
	if (report === 'pending_approval') {
		rows = rows.filter((r: any) => r.allocation_status === 'Pending Approval' || r.allocation_status === 'Awaiting Acceptance');
	}
	return allocationReportRows(rows);
}

export function proxyReportTitle(report: ProxyReportKey): string {
	const map: Record<ProxyReportKey, string> = {
		register: 'Proxy allocation register',
		requirements: 'Proxy requirements',
		suggestions: 'Proxy suggestions and eligibility',
		acceptance: 'Proxy acceptance report',
		pending_approval: 'Pending proxy approvals',
		faculty_workload: 'Faculty proxy workload',
		department: 'Proxy by department',
		college: 'Proxy by college',
		unresolved: 'Unresolved proxy requirements',
		completed: 'Completed proxy lectures',
		cancelled: 'Cancelled proxy allocations',
		override: 'Manual override report',
		daily: 'Daily proxy summary',
		monthly: 'Monthly proxy summary'
	};
	return map[report];
}
