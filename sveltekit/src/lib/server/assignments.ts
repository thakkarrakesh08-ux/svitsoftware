import { error, fail, redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { loadPortalContext, type PortalContext } from './admin';
import {
	canCreateAssignmentType,
	computeAssignmentStats,
	computeEffectiveStatus,
	extensionOf,
	isRecipientOverdue,
	normalizeExtensions,
	overdueDays,
	parseReminderDays,
	validateSchedule,
	validateUpload,
	type AssignmentStats,
	type RecipientLike
} from '../shared/assignment-utils';

export const ASSIGNMENT_MIGRATION_HINT =
	'This module needs migration 202612100022_phase11_assignment_management.sql. Apply it in the Supabase SQL Editor, then reload.';

export const ASSIGNMENT_BUCKET = 'assignment-documents';

export type AssignmentContext = PortalContext & {
	collegeId: string | null;
	departmentId: string | null;
	isAdmin: boolean;
	isManager: boolean;
};

export function sanitizeSearch(value: string): string {
	return value.replace(/[(),%]/g, ' ').trim();
}

function friendlyRpcError(message: string): string {
	if (/does not exist|schema cache|could not find the function/i.test(message)) return ASSIGNMENT_MIGRATION_HINT;
	return message;
}

export async function assignmentContext(
	event: RequestEvent,
	allowedRoles?: string[]
): Promise<AssignmentContext> {
	const base = await loadPortalContext(event);
	if (allowedRoles && (!base.role || !allowedRoles.includes(base.role))) {
		redirect(303, '/unauthorized');
	}
	const selected = base.roleAssignments.find((a) => a.id === base.selectedRoleId);
	const ctx: AssignmentContext = {
		...base,
		collegeId: selected?.college_id ?? null,
		departmentId: selected?.department_id ?? null,
		isAdmin: base.role === 'university_admin',
		isManager: base.role === 'university_admin' || base.role === 'principal' || base.role === 'hod'
	};
	return ctx;
}

/** Server-side overdue + scheduled-reminder processing (never browser-only). */
export async function refreshOverdue(ctx: AssignmentContext): Promise<void> {
	const { error: rpcError } = await ctx.supabase.rpc('refresh_assignment_overdue', {
		p_university_id: ctx.university.id
	});
	if (rpcError && !/does not exist|schema cache/i.test(rpcError.message)) {
		// Overdue derivation also happens at read time; surface real errors quietly.
		console.warn('refresh_assignment_overdue failed', rpcError.message);
	}
}

export type MasterRow = {
	id: string;
	name: string;
	code: string;
	is_active: boolean;
	[key: string]: unknown;
};

export async function loadMasters(ctx: AssignmentContext) {
	const uni = ctx.university.id;
	const scope = (q: any) => {
		let query = q.eq('university_id', uni);
		if ((ctx.role === 'principal' || ctx.role === 'hod') && ctx.collegeId) {
			query = query.or(`college_id.is.null,college_id.eq.${ctx.collegeId}`);
		}
		return query;
	};
	const [categories, priorities, statuses, types, colleges, departments, years] = await Promise.all([
		scope(ctx.supabase.from('assignment_categories').select('*').order('sort_order')).then((r: any) => r),
		scope(ctx.supabase.from('assignment_priorities').select('*').order('display_order')).then((r: any) => r),
		scope(ctx.supabase.from('assignment_statuses').select('*').order('display_order')).then((r: any) => r),
		scope(ctx.supabase.from('assignment_types').select('*').order('sort_order')).then((r: any) => r),
		ctx.supabase.from('colleges').select('id, college_name, college_code, is_active').eq('university_id', uni).order('college_name'),
		ctx.supabase.from('departments').select('id, college_id, department_name, department_code, is_active').eq('university_id', uni).order('department_name'),
		ctx.supabase.from('academic_years').select('id, college_id, year_name, is_current').eq('university_id', uni).order('year_name', { ascending: false })
	]);
	for (const r of [categories, priorities, statuses, types]) {
		if (r.error) throw new Error(`Unable to load assignment masters: ${r.error.message}. ${ASSIGNMENT_MIGRATION_HINT}`);
	}
	const active = (rows: any[]) => (rows ?? []).filter((x) => x.is_active !== false);
	return {
		categories: categories.data ?? [],
		priorities: active(priorities.data ?? []),
		statuses: active(statuses.data ?? []),
		types: active(types.data ?? []),
		colleges: colleges.data ?? [],
		departments: (departments.data ?? []).filter((d: any) =>
			ctx.role === 'principal' || ctx.role === 'hod' ? d.college_id === ctx.collegeId : true
		),
		academicYears: (years.data ?? []).filter((y: any) =>
			ctx.collegeId ? y.college_id === ctx.collegeId || y.college_id === null : true
		)
	};
}

export async function loadEffectiveSettings(ctx: AssignmentContext, collegeIdOverride?: string | null) {
	const { data, error: err } = await ctx.supabase
		.from('assignment_settings')
		.select('*')
		.eq('university_id', ctx.university.id);
	if (err) throw new Error(`Unable to load assignment settings: ${err.message}. ${ASSIGNMENT_MIGRATION_HINT}`);
	const rows = data ?? [];
	const selectedCollegeId =
		collegeIdOverride !== undefined ? collegeIdOverride : ctx.isAdmin ? null : ctx.collegeId;
	const collegeRow = selectedCollegeId ? rows.find((r: any) => r.college_id === selectedCollegeId) ?? null : null;
	const universityRow = rows.find((r: any) => r.college_id === null) ?? null;
	return { collegeRow, universityRow, effective: collegeRow ?? universityRow, selectedCollegeId };
}

export type EligibleRecipient = {
	user_id: string;
	full_name: string;
	role: string;
	college_id: string | null;
	department_id: string | null;
	employee_code: string | null;
	designation: string | null;
	employment_type: string | null;
	employment_status: string | null;
	department_name: string | null;
};

export async function loadEligibleRecipients(
	ctx: AssignmentContext,
	filters: { collegeId?: string; departmentId?: string; q?: string; role?: string } = {}
): Promise<EligibleRecipient[]> {
	let query = ctx.supabase
		.from('user_roles')
		.select('user_id, role, college_id, department_id, profile:profiles(full_name, is_active)')
		.eq('university_id', ctx.university.id)
		.eq('is_active', true)
		.in('role', ['faculty', 'hod', 'principal'])
		.order('user_id');
	if (ctx.role === 'hod') {
		query = query.eq('department_id', ctx.departmentId ?? '00000000-0000-0000-0000-000000000000');
	} else if (ctx.role === 'principal') {
		query = query.eq('college_id', ctx.collegeId ?? '00000000-0000-0000-0000-000000000000');
	}
	if (filters.collegeId && ctx.isAdmin) query = query.eq('college_id', filters.collegeId);
	if (filters.departmentId) query = query.eq('department_id', filters.departmentId);
	if (filters.role && filters.role !== 'all') query = query.eq('role', filters.role);
	const { data, error: err } = await query.limit(1000);
	if (err) throw new Error(`Unable to load recipients: ${err.message}. ${ASSIGNMENT_MIGRATION_HINT}`);

	const byUser = new Map<string, EligibleRecipient>();
	for (const row of (data ?? []) as any[]) {
		const profile = Array.isArray(row.profile) ? row.profile[0] : row.profile;
		if (profile && profile.is_active === false) continue;
		const existing = byUser.get(row.user_id);
		// Prefer a faculty role row when a user holds several roles.
		if (existing && existing.role === 'faculty') continue;
		byUser.set(row.user_id, {
			user_id: row.user_id,
			full_name: profile?.full_name ?? 'Faculty',
			role: row.role,
			college_id: row.college_id,
			department_id: row.department_id,
			employee_code: null,
			designation: null,
			employment_type: null,
			employment_status: null,
			department_name: null
		});
	}

	const userIds = Array.from(byUser.keys());
	if (userIds.length) {
		const [{ data: facultyRows }, { data: deptRows }] = await Promise.all([
			ctx.supabase
				.from('faculty_profiles')
				.select('profile_id, employee_code, designation, employment_type, employment_status, primary_department_id')
				.in('profile_id', userIds),
			ctx.supabase.from('departments').select('id, department_name').eq('university_id', ctx.university.id)
		]);
		const deptName = new Map((deptRows ?? []).map((d: any) => [d.id, d.department_name]));
		for (const fp of facultyRows ?? []) {
			const person = byUser.get(fp.profile_id);
			if (!person) continue;
			person.employee_code = fp.employee_code ?? person.employee_code;
			person.designation = fp.designation ?? person.designation;
			person.employment_type = fp.employment_type ?? person.employment_type;
			person.employment_status = fp.employment_status ?? person.employment_status;
			if (!person.department_name && fp.primary_department_id) {
				person.department_name = deptName.get(fp.primary_department_id) ?? null;
			}
		}
		for (const person of byUser.values()) {
			if (!person.department_name && person.department_id) {
				person.department_name = deptName.get(person.department_id) ?? null;
			}
		}
	}

	let rows = Array.from(byUser.values()).filter((r) => r.user_id !== ctx.user.id || ctx.role === 'faculty');
	const q = sanitizeSearch(filters.q ?? '');
	if (q) {
		const needle = q.toLowerCase();
		rows = rows.filter(
			(r) =>
				r.full_name.toLowerCase().includes(needle) ||
				(r.employee_code ?? '').toLowerCase().includes(needle)
		);
	}
	return rows.sort((a, b) => a.full_name.localeCompare(b.full_name));
}

export type AssignmentListFilters = {
	q?: string;
	status?: string;
	recipientStatus?: string;
	categoryId?: string;
	priorityId?: string;
	collegeId?: string;
	departmentId?: string;
	facultyId?: string;
	from?: string;
	to?: string;
	page?: number;
	pageSize?: number;
};

const ASSIGNMENT_SELECT =
	'*, category:assignment_categories(name, code), priority:assignment_priorities(name, code, color), department:departments(department_name), college:colleges(college_name)';

function scopeAssignmentQuery(ctx: AssignmentContext, query: any) {
	if (ctx.role === 'hod') return query.eq('department_id', ctx.departmentId);
	if (ctx.role === 'principal') return query.eq('college_id', ctx.collegeId);
	return query;
}

export async function loadAssignmentsList(ctx: AssignmentContext, filters: AssignmentListFilters = {}) {
	const page = Math.max(1, filters.page ?? 1);
	const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25));
	let query = scopeAssignmentQuery(
		ctx,
		ctx.supabase.from('faculty_assignments').select(ASSIGNMENT_SELECT, { count: 'exact' }).eq('university_id', ctx.university.id)
	);
	if (filters.status && filters.status !== 'all') query = query.eq('status', filters.status);
	if (filters.categoryId) query = query.eq('category_id', filters.categoryId);
	if (filters.priorityId) query = query.eq('priority_id', filters.priorityId);
	if (filters.collegeId && ctx.isAdmin) query = query.eq('college_id', filters.collegeId);
	if (filters.departmentId) query = query.eq('department_id', filters.departmentId);
	if (filters.from) query = query.gte('due_at', filters.from);
	if (filters.to) query = query.lte('due_at', `${filters.to}T23:59:59`);
	const q = sanitizeSearch(filters.q ?? '');
	if (q) {
		const p = `%${q}%`;
		query = query.or(`title.ilike.${p},assignment_number.ilike.${p}`);
	}
	const filterByRecipientStatus = !!filters.recipientStatus && filters.recipientStatus !== 'all';
	let pageQuery = query.order('created_at', { ascending: false });
	pageQuery = filterByRecipientStatus
		? pageQuery.limit(500)
		: pageQuery.range((page - 1) * pageSize, page * pageSize - 1);
	const { data, error: err, count } = await pageQuery;
	if (err) throw new Error(`Unable to load assignments: ${err.message}. ${ASSIGNMENT_MIGRATION_HINT}`);
	const rows = data ?? [];

	// Recipient aggregates + recipient-status filter (applied in-process so the
	// stored status and the time-derived effective status agree).
	let enriched = rows.map((r: any) => ({ ...r, recipient_count: 0, approved_count: 0, overdue_count: 0, submitted_count: 0 }));
	if (rows.length) {
		let rq = ctx.supabase
			.from('assignment_recipients')
			.select('assignment_id, recipient_status, recipient_user_id, current_due_at, revision_due_at, is_overdue')
			.in('assignment_id', rows.map((r: any) => r.id));
		if (filters.facultyId) rq = rq.eq('recipient_user_id', filters.facultyId);
		const { data: recipients, error: rErr } = await rq.limit(10000);
		if (rErr) throw new Error(`Unable to load assignment recipients: ${rErr.message}. ${ASSIGNMENT_MIGRATION_HINT}`);
		const byAssignment = new Map<string, any[]>();
		for (const rec of recipients ?? []) {
			const list = byAssignment.get(rec.assignment_id) ?? [];
			list.push(rec);
			byAssignment.set(rec.assignment_id, list);
		}
		const now = new Date();
		enriched = rows.map((r: any) => {
			const list = byAssignment.get(r.id) ?? [];
			const effective = list.map((x: any) => computeEffectiveStatus(x, r, now));
			return {
				...r,
				recipient_count: list.length,
				approved_count: effective.filter((s: string) => s === 'approved').length,
				overdue_count: effective.filter((s: string) => s === 'overdue').length,
				submitted_count: effective.filter((s: string) =>
					['submitted', 'late_submitted', 'resubmitted', 'under_review'].includes(s)
				).length,
				_effective: effective
			};
		});
		if (filterByRecipientStatus) {
			enriched = enriched.filter((r: any) => r._effective?.includes(filters.recipientStatus));
		}
	}
	for (const r of enriched as any[]) delete r._effective;
	if (filterByRecipientStatus) {
		const filteredTotal = enriched.length;
		enriched = enriched.slice((page - 1) * pageSize, page * pageSize);
		return { rows: enriched, total: filteredTotal, page, pageSize };
	}
	return { rows: enriched, total: count ?? enriched.length, page, pageSize };
}

export type MonitorRow = {
	id: string;
	assignment_id: string;
	assignment_number: string;
	title: string;
	faculty_id: string | null;
	faculty_name: string;
	employee_code: string | null;
	department_name: string | null;
	department_id: string | null;
	hod_name: string | null;
	college_id: string | null;
	assigned_at: string;
	due_at: string;
	priority_name: string;
	priority_color: string | null;
	acknowledged: boolean;
	progress_percentage: number;
	recipient_status: string;
	effective_status: string;
	submission_status: string;
	submission_at: string | null;
	review_status: string | null;
	overdue_days: number;
	is_overdue: boolean;
	recipient_user_id: string;
	submission_id: string | null;
	[key: string]: unknown;
};

export async function loadMonitorRows(
	ctx: AssignmentContext,
	filters: AssignmentListFilters = {}
): Promise<{ rows: MonitorRow[]; stats: AssignmentStats }> {
	await refreshOverdue(ctx);
	let query = ctx.supabase
		.from('assignment_recipients')
		.select(
			'*, assignment:faculty_assignments!inner(id, title, assignment_number, status, start_at, due_at, category_id, priority_id, created_by, priority:assignment_priorities(name, color), category:assignment_categories(name))'
		)
		.eq('university_id', ctx.university.id)
		.order('current_due_at', { ascending: true })
		.limit(5000);
	if (ctx.role === 'hod') query = query.eq('department_id', ctx.departmentId);
	if (ctx.role === 'principal') query = query.eq('college_id', ctx.collegeId);
	if (filters.collegeId && ctx.isAdmin) query = query.eq('college_id', filters.collegeId);
	if (filters.departmentId) query = query.eq('department_id', filters.departmentId);
	if (filters.facultyId) query = query.eq('recipient_user_id', filters.facultyId);
	if (filters.from) query = query.gte('current_due_at', filters.from);
	if (filters.to) query = query.lte('current_due_at', `${filters.to}T23:59:59`);
	const { data, error: err } = await query;
	if (err) throw new Error(`Unable to load monitoring rows: ${err.message}. ${ASSIGNMENT_MIGRATION_HINT}`);

	const recipients = (data ?? []) as any[];
	const now = new Date();

	// Latest submission + latest review per recipient.
	const recipientIds = recipients.map((r) => r.id);
	const latestSubmission = new Map<string, any>();
	const latestReview = new Map<string, any>();
	if (recipientIds.length) {
		const [{ data: subs }, { data: revs }] = await Promise.all([
			ctx.supabase
				.from('assignment_submissions')
				.select('id, assignment_recipient_id, status, submitted_at, submission_version, is_late')
				.in('assignment_recipient_id', recipientIds)
				.order('submission_version', { ascending: false })
				.limit(10000),
			ctx.supabase
				.from('assignment_reviews')
				.select('assignment_recipient_id, review_status, reviewed_at')
				.in('assignment_recipient_id', recipientIds)
				.order('reviewed_at', { ascending: false })
				.limit(10000)
		]);
		for (const s of subs ?? []) {
			if (!latestSubmission.has(s.assignment_recipient_id) && s.status !== 'draft') {
				latestSubmission.set(s.assignment_recipient_id, s);
			}
		}
		for (const s of subs ?? []) {
			if (!latestSubmission.has(s.assignment_recipient_id)) {
				latestSubmission.set(s.assignment_recipient_id, s);
			}
		}
		for (const r of revs ?? []) {
			if (!latestReview.has(r.assignment_recipient_id)) {
				latestReview.set(r.assignment_recipient_id, r);
			}
		}
	}

	const facultyCodes = new Map<string, string>();
	const profileNames = new Map<string, string>();
	const userIds = Array.from(new Set(recipients.map((r) => r.recipient_user_id)));
	if (userIds.length) {
		const [{ data: fps }, { data: profs }] = await Promise.all([
			ctx.supabase
				.from('faculty_profiles')
				.select('profile_id, employee_code')
				.in('profile_id', userIds),
			ctx.supabase.from('profiles').select('id, full_name').in('id', userIds)
		]);
		for (const fp of fps ?? []) facultyCodes.set(fp.profile_id, fp.employee_code);
		for (const p of profs ?? []) profileNames.set(p.id, p.full_name);
	}
	const { data: deptRows } = await ctx.supabase
		.from('departments')
		.select('id, department_name')
		.eq('university_id', ctx.university.id);
	const deptNames = new Map((deptRows ?? []).map((d: any) => [d.id, d.department_name]));

	// HOD per department, resolved from active HOD role assignments (distinct
	// from the department rollup used on principal/admin dashboards).
	const hodByDepartment = new Map<string, string>();
	{
		const { data: hodRoles } = await ctx.supabase
			.from('user_roles')
			.select('user_id, department_id')
			.eq('university_id', ctx.university.id)
			.eq('role', 'hod')
			.eq('is_active', true)
			.not('department_id', 'is', null);
		const missingIds = Array.from(new Set((hodRoles ?? []).map((r: any) => r.user_id))).filter(
			(id: string) => !profileNames.has(id)
		);
		if (missingIds.length) {
			const { data: extraProfiles } = await ctx.supabase
				.from('profiles')
				.select('id, full_name')
				.in('id', missingIds);
			for (const p of extraProfiles ?? []) profileNames.set(p.id, p.full_name);
		}
		for (const r of hodRoles ?? []) {
			if (r.department_id && !hodByDepartment.has(r.department_id)) {
				hodByDepartment.set(r.department_id, profileNames.get(r.user_id) ?? 'HOD');
			}
		}
	}

	const rows: MonitorRow[] = recipients
		.filter((r) => !filters.categoryId || r.assignment?.category_id === filters.categoryId || r.assignment_id === filters.categoryId)
		.map((r) => {
			const assignment = r.assignment;
			const priority = Array.isArray(assignment?.priority) ? assignment.priority[0] : assignment?.priority;
			const effective = computeEffectiveStatus(r as RecipientLike, assignment, now);
			const sub = latestSubmission.get(r.id);
			const review = latestReview.get(r.id);
			return {
				id: r.id,
				assignment_id: r.assignment_id,
				assignment_number: assignment?.assignment_number ?? '',
				title: assignment?.title ?? '',
				faculty_id: r.faculty_id,
				faculty_name: profileNames.get(r.recipient_user_id) ?? 'Faculty',
				employee_code: facultyCodes.get(r.recipient_user_id) ?? null,
				department_name: r.department_id ? deptNames.get(r.department_id) ?? null : null,
				department_id: r.department_id,
				hod_name: r.department_id ? hodByDepartment.get(r.department_id) ?? null : null,
				college_id: r.college_id,
				assigned_at: r.assigned_at,
				due_at: r.current_due_at,
				priority_name: priority?.name ?? '',
				priority_color: priority?.color ?? null,
				acknowledged: !!r.acknowledged_at,
				progress_percentage: r.progress_percentage ?? 0,
				recipient_status: r.recipient_status,
				effective_status: effective,
				submission_status: sub?.status ?? 'not_submitted',
				submission_id: sub?.id ?? null,
				submission_at: sub?.submitted_at ?? r.last_submitted_at ?? null,
				review_status: review?.review_status ?? null,
				overdue_days: overdueDays(r as RecipientLike, now),
				is_overdue: effective === 'overdue',
				recipient_user_id: r.recipient_user_id
			};
		});

	const filtered = filters.recipientStatus && filters.recipientStatus !== 'all'
		? rows.filter((r) => r.effective_status === filters.recipientStatus)
		: rows;
	const q = sanitizeSearch(filters.q ?? '');
	const searched = q
		? filtered.filter((r) => `${r.title} ${r.faculty_name} ${r.assignment_number}`.toLowerCase().includes(q.toLowerCase()))
		: filtered;

	const { data: settingsRows } = await ctx.supabase
		.from('assignment_settings')
		.select('completion_rule, college_id')
		.eq('university_id', ctx.university.id);
	const rule =
		settingsRows?.find((s: any) => s.college_id === ctx.collegeId)?.completion_rule ??
		settingsRows?.find((s: any) => s.college_id === null)?.completion_rule ??
		'approved_over_eligible';
	const stats = computeAssignmentStats(rows as unknown as RecipientLike[], rule, now);
	return { rows: searched, stats };
}

/** Department/HOD/faculty/college rollups for principal + admin dashboards. */
export function rollupBy<K extends string>(rows: MonitorRow[], key: (r: MonitorRow) => K) {
	const map = new Map<K, MonitorRow[]>();
	for (const row of rows) {
		const k = key(row);
		const list = map.get(k) ?? [];
		list.push(row);
		map.set(k, list);
	}
	return Array.from(map.entries()).map(([name, list]) => ({
		name,
		total: list.length,
		approved: list.filter((r) => r.effective_status === 'approved').length,
		submitted: list.filter((r) => ['submitted', 'late_submitted', 'resubmitted', 'under_review'].includes(r.effective_status)).length,
		pending: list.filter((r) => !['approved', 'rejected', 'cancelled', 'submitted', 'late_submitted', 'resubmitted', 'under_review'].includes(r.effective_status)).length,
		overdue: list.filter((r) => r.effective_status === 'overdue').length,
		late: list.filter((r) => r.effective_status === 'late_submitted').length,
		completion:
			list.filter((r) => r.effective_status !== 'cancelled').length === 0
				? 0
				: Math.round(
						(list.filter((r) => r.effective_status === 'approved').length /
							list.filter((r) => r.effective_status !== 'cancelled').length) *
							1000
					) / 10
	}));
}

export async function loadMyAssignments(ctx: AssignmentContext, filters: AssignmentListFilters = {}) {
	await refreshOverdue(ctx);
	const { data, error: err } = await ctx.supabase
		.from('assignment_recipients')
		.select(
			'*, assignment:faculty_assignments!inner(*, category:assignment_categories(name, code), priority:assignment_priorities(name, code, color))'
		)
		.eq('recipient_user_id', ctx.user.id)
		.eq('university_id', ctx.university.id)
		.order('current_due_at', { ascending: true })
		.limit(2000);
	if (err) throw new Error(`Unable to load your assignments: ${err.message}. ${ASSIGNMENT_MIGRATION_HINT}`);
	const now = new Date();
	let rows = (data ?? []).map((r: any) => ({
		...r,
		effective_status: computeEffectiveStatus(r as RecipientLike, r.assignment, now),
		is_overdue_now: isRecipientOverdue(r as RecipientLike, now)
	}));
	const { data: settingsRows } = await ctx.supabase
		.from('assignment_settings')
		.select('completion_rule, college_id')
		.eq('university_id', ctx.university.id);
	const rule =
		settingsRows?.find((s: any) => s.college_id === ctx.collegeId)?.completion_rule ??
		settingsRows?.find((s: any) => s.college_id === null)?.completion_rule ??
		'approved_over_eligible';
	const stats = computeAssignmentStats(rows as unknown as RecipientLike[], rule, now);
	if (filters.status && filters.status !== 'all') rows = rows.filter((r: any) => r.effective_status === filters.status);
	if (filters.categoryId) rows = rows.filter((r: any) => r.assignment?.category_id === filters.categoryId);
	if (filters.priorityId) rows = rows.filter((r: any) => r.assignment?.priority_id === filters.priorityId);
	if (filters.from) rows = rows.filter((r: any) => r.current_due_at >= filters.from!);
	if (filters.to) rows = rows.filter((r: any) => r.current_due_at <= `${filters.to}T23:59:59`);
	const q = sanitizeSearch(filters.q ?? '');
	if (q) rows = rows.filter((r: any) => `${r.assignment?.title} ${r.assignment?.assignment_number}`.toLowerCase().includes(q.toLowerCase()));
	return { rows, stats, counts: {
		total: stats.total,
		newAssignments: rows.filter((r: any) => !r.acknowledged_at && !['approved','rejected','cancelled'].includes(r.effective_status)).length,
		awaitingAcknowledgement: rows.filter((r: any) => ['assigned','pending','not_submitted','scheduled'].includes(r.effective_status)).length
	}};
}

export async function attachSignedUrls(ctx: AssignmentContext, docs: any[]) {
	const urls = new Map<string, string>();
	const limited = docs.slice(0, 200);
	await Promise.all(
		limited.map(async (doc) => {
			const { data } = await ctx.supabase.storage.from(ASSIGNMENT_BUCKET).createSignedUrl(doc.storage_path, 3600);
			if (data?.signedUrl) urls.set(doc.storage_path, data.signedUrl);
		})
	);
	return urls;
}

export async function loadAssignmentDetail(ctx: AssignmentContext, assignmentId: string) {
	await refreshOverdue(ctx);
	const { data: assignment, error: err } = await ctx.supabase
		.from('faculty_assignments')
		.select(ASSIGNMENT_SELECT)
		.eq('id', assignmentId)
		.eq('university_id', ctx.university.id)
		.maybeSingle();
	if (err) throw new Error(`Unable to load assignment: ${err.message}. ${ASSIGNMENT_MIGRATION_HINT}`);
	if (!assignment) error(404, 'Assignment not found in your scope.');

	const isFacultyView = ctx.role === 'faculty';
	let recipientQuery = ctx.supabase
		.from('assignment_recipients')
		.select('*')
		.eq('assignment_id', assignmentId)
		.order('assigned_at');
	if (isFacultyView) recipientQuery = recipientQuery.eq('recipient_user_id', ctx.user.id);
	const { data: recipients, error: rErr } = await recipientQuery;
	if (rErr) throw new Error(`Unable to load recipients: ${rErr.message}. ${ASSIGNMENT_MIGRATION_HINT}`);
	const recipientIds = (recipients ?? []).map((r: any) => r.id);
	const recipientProfileNames = new Map<string, string>();
	if (recipientIds.length) {
		const { data: profs } = await ctx.supabase
			.from('profiles')
			.select('id, full_name')
			.in('id', (recipients ?? []).map((r: any) => r.recipient_user_id));
		for (const p of profs ?? []) recipientProfileNames.set(p.id, p.full_name);
	}
	const now = new Date();
	const enrichedRecipients = (recipients ?? []).map((r: any) => ({
		...r,
		faculty_name: recipientProfileNames.get(r.recipient_user_id) ?? 'Faculty',
		effective_status: computeEffectiveStatus(r as RecipientLike, assignment, now)
	}));

	let submissions: any[] = [];
	let documents: any[] = [];
	let reviews: any[] = [];
	let comments: any[] = [];
	let reminders: any[] = [];
	let escalations: any[] = [];
	let extensions: any[] = [];
	if (recipientIds.length) {
		const [subs, docs, revs, comms, rems, escs, exts] = await Promise.all([
			ctx.supabase.from('assignment_submissions').select('*').in('assignment_recipient_id', recipientIds).order('submission_version', { ascending: false }).limit(500),
			ctx.supabase.from('assignment_submission_documents').select('*').in('assignment_recipient_id', recipientIds).order('created_at').limit(1000),
			ctx.supabase.from('assignment_reviews').select('*').in('assignment_recipient_id', recipientIds).order('reviewed_at', { ascending: false }).limit(500),
			ctx.supabase.from('assignment_comments').select('*').in('assignment_recipient_id', recipientIds).order('created_at').limit(500),
			ctx.supabase.from('assignment_reminders').select('*').in('assignment_recipient_id', recipientIds).order('created_at', { ascending: false }).limit(500),
			ctx.supabase.from('assignment_escalations').select('*').in('assignment_recipient_id', recipientIds).order('created_at', { ascending: false }).limit(200),
			ctx.supabase.from('assignment_due_extensions').select('*').eq('assignment_id', assignmentId).order('created_at', { ascending: false }).limit(200)
		]);
		submissions = subs.data ?? [];
		documents = docs.data ?? [];
		reviews = revs.data ?? [];
		comments = comms.data ?? [];
		reminders = rems.data ?? [];
		escalations = escs.data ?? [];
		extensions = exts.data ?? [];
	} else {
		const { data: exts } = await ctx.supabase
			.from('assignment_due_extensions')
			.select('*')
			.eq('assignment_id', assignmentId)
			.order('created_at', { ascending: false });
		extensions = exts ?? [];
	}

	// Faculty must never see reviewer-only comments (RLS also enforces this).
	if (!ctx.isManager) {
		comments = comments.filter((c: any) => c.visibility === 'shared' || c.author_user_id === ctx.user.id);
	}

	const { data: events } = await ctx.supabase
		.from('assignment_events')
		.select('*')
		.eq('assignment_id', assignmentId)
		.order('created_at', { ascending: false })
		.limit(recipientIds.length ? 500 : 100);
	const visibleEvents = isFacultyView
		? (events ?? []).filter(
				(e: any) => e.assignment_recipient_id === null || recipientIds.includes(e.assignment_recipient_id)
			)
		: (events ?? []);

	const signed = await attachSignedUrls(ctx, documents);
	return {
		assignment,
		recipients: enrichedRecipients,
		submissions,
		documents: documents.map((d: any) => ({ ...d, signed_url: signed.get(d.storage_path) ?? null })),
		reviews,
		comments,
		reminders,
		escalations,
		extensions,
		events: visibleEvents
	};
}

export async function loadHistory(ctx: AssignmentContext, filters: AssignmentListFilters & { eventType?: string }) {
	await refreshOverdue(ctx);
	let query = ctx.supabase
		.from('assignment_events')
		.select('*, assignment:faculty_assignments(title, assignment_number)', { count: 'exact' })
		.eq('university_id', ctx.university.id)
		.order('created_at', { ascending: false })
		.limit(500);
	if (ctx.role === 'hod' || ctx.role === 'principal') {
		const scopeQuery = ctx.supabase
			.from('faculty_assignments')
			.select('id')
			.eq(ctx.role === 'hod' ? 'department_id' : 'college_id', (ctx.role === 'hod' ? ctx.departmentId : ctx.collegeId) ?? '00000000-0000-0000-0000-000000000000');
		const { data: scoped } = await scopeQuery.limit(5000);
		const ids = (scoped ?? []).map((a: any) => a.id);
		query = ids.length ? query.in('assignment_id', ids) : query.eq('assignment_id', '00000000-0000-0000-0000-000000000000');
	}
	if (filters.eventType && filters.eventType !== 'all') query = query.eq('event_type', filters.eventType);
	if (filters.q) query = query.ilike('remarks', `%${sanitizeSearch(filters.q)}%`);
	const { data, error: err, count } = await query;
	if (err) throw new Error(`Unable to load history: ${err.message}. ${ASSIGNMENT_MIGRATION_HINT}`);
	return { rows: data ?? [], total: count ?? (data ?? []).length };
}

// ---------------------------------------------------------------------------
// Reports (shared by export endpoints; always role-scoped by the loaders)
// ---------------------------------------------------------------------------

export const REPORT_KEYS = [
	'register',
	'faculty',
	'department',
	'college',
	'pending',
	'overdue',
	'late',
	'not-submitted',
	'approved',
	'returned',
	'hod',
	'completion',
	'review',
	'reminders',
	'escalations'
] as const;
export type ReportKey = (typeof REPORT_KEYS)[number];

export async function loadReportRows(ctx: AssignmentContext, report: ReportKey, filters: AssignmentListFilters = {}) {
	if (report === 'reminders') {
		let query = ctx.supabase
			.from('assignment_reminders')
			.select('*, assignment:faculty_assignments(title, assignment_number)')
			.eq('university_id', ctx.university.id)
			.order('created_at', { ascending: false })
			.limit(5000);
		const { data, error: err } = await query;
		if (err) throw new Error(`Unable to load reminders: ${err.message}. ${ASSIGNMENT_MIGRATION_HINT}`);
		return (data ?? []).map((r: any) => ({
			Assignment: r.assignment?.assignment_number ?? '',
			Title: r.assignment?.title ?? '',
			Type: r.reminder_type,
			Scheduled: r.scheduled_at ?? '',
			Sent: r.sent_at ?? '',
			Status: r.status,
			Message: r.message
		}));
	}
	if (report === 'escalations') {
		const { data, error: err } = await ctx.supabase
			.from('assignment_escalations')
			.select('*, assignment:faculty_assignments(title, assignment_number)')
			.eq('university_id', ctx.university.id)
			.order('created_at', { ascending: false })
			.limit(5000);
		if (err) throw new Error(`Unable to load escalations: ${err.message}. ${ASSIGNMENT_MIGRATION_HINT}`);
		return (data ?? []).map((r: any) => ({
			Assignment: r.assignment?.assignment_number ?? '',
			Title: r.assignment?.title ?? '',
			'To Role': r.escalated_to_role,
			Level: r.escalation_level,
			Status: r.status,
			Reason: r.reason,
			Escalated: r.created_at,
			Resolved: r.resolved_at ?? ''
		}));
	}

	const { rows } = await loadMonitorRows(ctx, filters);
	const byEffective = (statuses: string[]) => rows.filter((r) => statuses.includes(r.effective_status));
	let selected = rows;
	switch (report) {
		case 'pending':
			selected = byEffective(['assigned', 'pending', 'scheduled', 'acknowledged', 'not_submitted']);
			break;
		case 'overdue':
			selected = byEffective(['overdue']);
			break;
		case 'late':
			selected = byEffective(['late_submitted']);
			break;
		case 'not-submitted':
			selected = byEffective(['not_submitted', 'assigned', 'pending', 'scheduled']);
			break;
		case 'approved':
			selected = byEffective(['approved']);
			break;
		case 'returned':
			selected = byEffective(['returned_for_revision', 'more_information_required']);
			break;
		case 'review':
			selected = rows.filter((r) => r.review_status);
			break;
	}
	const base = selected.map((r) => ({
		'Assignment No': r.assignment_number,
		Title: r.title,
		Faculty: r.faculty_name,
		'Employee Code': r.employee_code ?? '',
		Department: r.department_name ?? '',
		Priority: r.priority_name,
		'Assigned Date': r.assigned_at,
		'Due Date': r.due_at,
		Acknowledged: r.acknowledged ? 'Yes' : 'No',
		'Progress %': r.progress_percentage,
		Status: r.effective_status,
		'Submission Date': r.submission_at ?? '',
		'Review Status': r.review_status ?? '',
		'Overdue Days': r.overdue_days
	}));
	if (report === 'department') {
		return rollupBy(rows, (r) => r.department_name ?? '—').map((g) => ({
			Department: g.name,
			Recipients: g.total,
			Approved: g.approved,
			Pending: g.pending,
			Overdue: g.overdue,
			'Completion %': g.completion
		}));
	}
	if (report === 'college') {
		const { data: colleges } = await ctx.supabase
			.from('colleges')
			.select('id, college_name')
			.eq('university_id', ctx.university.id);
		const names = new Map((colleges ?? []).map((c: any) => [c.id, c.college_name]));
		return rollupBy(rows, (r) => names.get(r.college_id ?? '') ?? 'University').map((g) => ({
			College: g.name,
			Recipients: g.total,
			Approved: g.approved,
			Pending: g.pending,
			Overdue: g.overdue,
			'Completion %': g.completion
		}));
	}
	if (report === 'hod') {
		return rollupBy(rows, (r) => r.department_name ?? '—').map((g) => ({
			'HOD Department': g.name,
			Recipients: g.total,
			Approved: g.approved,
			'Completion %': g.completion
		}));
	}
	if (report === 'completion') {
		const eligible = rows.filter((r) => r.effective_status !== 'cancelled').length;
		const approved = rows.filter((r) => r.effective_status === 'approved').length;
		return [
			{
				Scope: ctx.role === 'university_admin' ? 'University' : ctx.role === 'principal' ? 'College' : 'Department',
				'Eligible Recipients': eligible,
				Approved: approved,
				'Completion %': eligible ? Math.round((approved / eligible) * 1000) / 10 : 0,
				Method: 'Approved recipients / eligible recipients (excluding cancelled). Overdue/late derived from due timestamps.'
			}
		];
	}
	return base;
}

// ---------------------------------------------------------------------------
// Form parsing + actions
// ---------------------------------------------------------------------------

const uuidField = z.string().trim().optional().transform((v) => (v ? v : null));

export function parseAssignmentPayload(ctx: AssignmentContext, formData: FormData) {
	const on = (name: string) => formData.get(name) === 'on' || formData.get(name) === 'true';
	const recipientMode = String(formData.get('recipient_mode') ?? 'selected');
	const userIds = formData.getAll('recipient_ids').map(String).filter(Boolean);
	const reminderText = String(formData.get('reminder_days') ?? '');
	const allowedText = String(formData.get('allowed_file_types') ?? '');
	const payload: Record<string, unknown> = {
		title: String(formData.get('title') ?? '').trim(),
		description: String(formData.get('description') ?? ''),
		instructions: String(formData.get('instructions') ?? ''),
		category_id: String(formData.get('category_id') ?? ''),
		priority_id: String(formData.get('priority_id') ?? ''),
		assignment_type: String(formData.get('assignment_type') ?? 'individual'),
		college_id: String(formData.get('college_id') ?? ''),
		department_id: String(formData.get('department_id') ?? ''),
		academic_year_id: String(formData.get('academic_year_id') ?? ''),
		start_at: String(formData.get('start_at') ?? ''),
		due_at: String(formData.get('due_at') ?? ''),
		timezone: String(formData.get('timezone') ?? 'Asia/Kolkata'),
		requires_acknowledgement: on('requires_acknowledgement'),
		requires_document: on('requires_document'),
		document_required: on('document_required'),
		submission_text_required: on('submission_text_required'),
		work_summary_required: on('work_summary_required'),
		progress_updates_required: on('progress_updates_required'),
		allow_multiple_submissions: on('allow_multiple_submissions'),
		allow_late_submission: on('allow_late_submission'),
		late_policy: on('allow_late_submission') ? 'allow' : 'block',
		hod_review_required: on('hod_review_required'),
		principal_review_required: on('principal_review_required'),
		marks_enabled: on('marks_enabled'),
		revision_allowed: on('revision_allowed'),
		approval_remarks_required: on('approval_remarks_required'),
		max_file_size: String(formData.get('maximum_file_size') ?? ''),
		max_revision_count: String(formData.get('max_revision_count') ?? ''),
		max_submission_versions: String(formData.get('max_submission_versions') ?? ''),
		allowed_file_types: normalizeExtensions(allowedText).length
			? normalizeExtensions(allowedText)
			: ['pdf', 'doc', 'docx', 'jpg', 'jpeg', 'png', 'txt'],
		reminder_days_before: parseReminderDays(reminderText),
		recipients: {
			mode: recipientMode,
			user_ids: [...new Set(userIds)]
		}
	};
	const existingId = String(formData.get('id') ?? '');
	if (existingId) payload.id = existingId;
	void ctx;
	return payload;
}

const assignmentFormSchema = z.object({
	title: z.string().trim().min(1, 'Assignment title is required.').max(300),
	category_id: z.string().uuid('Choose an assignment category.'),
	priority_id: z.string().uuid('Choose an assignment priority.'),
	assignment_type: z.enum(['individual', 'group', 'department_wide', 'college_wide', 'university_wide']),
	start_at: z.string().min(1),
	due_at: z.string().min(1)
});

export function validateAssignmentForm(payload: Record<string, unknown>): string | null {
	const parsed = assignmentFormSchema.safeParse(payload);
	if (!parsed.success) return parsed.error.issues[0]?.message ?? 'Check the assignment details.';
	const scheduleError = validateSchedule(String(payload.start_at), String(payload.due_at));
	if (scheduleError) return scheduleError;
	return null;
}

function rpcFail(err: { message: string }) {
	return fail(400, { error: friendlyRpcError(err.message) });
}

export async function saveAssignmentDraft(ctx: AssignmentContext, formData: FormData) {
	const payload = parseAssignmentPayload(ctx, formData);
	const validationError = validateAssignmentForm(payload);
	if (validationError) return fail(400, { error: validationError });
	const assignmentType = String(payload.assignment_type);
	if (!canCreateAssignmentType(ctx.role ?? '', assignmentType)) {
		return fail(403, { error: 'Your role cannot create this assignment type.' });
	}
	const { data, error: err } = await ctx.supabase.rpc('upsert_assignment_draft', { p_payload: payload });
	if (err) return rpcFail(err);
	return { id: data as string };
}

export async function publishAssignmentById(ctx: AssignmentContext, assignmentId: string) {
	const { error: err } = await ctx.supabase.rpc('publish_assignment', { p_assignment_id: assignmentId });
	if (err) return rpcFail(err);
	return { ok: true };
}

export function basePathForRole(role: string | null): string {
	if (role === 'principal') return '/principal/assignments';
	if (role === 'university_admin') return '/admin/assignments';
	if (role === 'hod') return '/hod/assignments';
	return '/faculty/assignments';
}

export async function createAndMaybePublish(ctx: AssignmentContext, formData: FormData, basePath: string) {
	const saved = await saveAssignmentDraft(ctx, formData);
	if (!('id' in saved)) return saved;
	const publish = String(formData.get('intent') ?? '') === 'publish';
	if (publish) {
		const published = await publishAssignmentById(ctx, saved.id);
		if (!('ok' in published)) {
			redirect(
				303,
				`${basePath}/${saved.id}/edit?error=${encodeURIComponent(
					String((published as unknown as { data?: { error?: string } }).data?.error ?? 'Publish failed.')
				)}`
			);
		}
		redirect(303, `${basePath}/${saved.id}?success=published`);
	}
	redirect(303, `${basePath}/${saved.id}/edit?success=draft_saved`);
}

export async function acknowledgeAction(ctx: AssignmentContext, formData: FormData) {
	const recipientId = String(formData.get('recipient_id') ?? '');
	if (!recipientId) return fail(400, { error: 'Assignment recipient is required.' });
	const { error: err } = await ctx.supabase.rpc('acknowledge_assignment', { p_recipient_id: recipientId });
	if (err) return rpcFail(err);
	return { success: 'acknowledged' };
}

export async function startWorkAction(ctx: AssignmentContext, formData: FormData) {
	const recipientId = String(formData.get('recipient_id') ?? '');
	const { error: err } = await ctx.supabase.rpc('start_assignment_work', { p_recipient_id: recipientId });
	if (err) return rpcFail(err);
	return { success: 'started' };
}

export async function progressAction(ctx: AssignmentContext, formData: FormData) {
	const recipientId = String(formData.get('recipient_id') ?? '');
	const percentage = Number(formData.get('progress_percentage') ?? '0');
	const { error: err } = await ctx.supabase.rpc('update_assignment_progress', {
		p_recipient_id: recipientId,
		p_percentage: percentage,
		p_work_summary: String(formData.get('work_summary') ?? '')
	});
	if (err) return rpcFail(err);
	return { success: 'progress_saved' };
}

function safeFileName(name: string): string {
	return name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 120) || 'document';
}

export async function uploadAssignmentDocuments(
	ctx: AssignmentContext,
	assignmentId: string,
	recipientId: string,
	files: File[]
): Promise<{ documents: any[]; uploadedPaths: string[]; error?: string }> {
	const { data: assignment, error: aErr } = await ctx.supabase
		.from('faculty_assignments')
		.select('allowed_file_types, maximum_file_size')
		.eq('id', assignmentId)
		.maybeSingle();
	if (aErr || !assignment) return { documents: [], uploadedPaths: [], error: 'Assignment not found for upload.' };
	const allowed = Array.isArray(assignment.allowed_file_types)
		? assignment.allowed_file_types.map((x: unknown) => String(x).toLowerCase())
		: [];
	const documents: any[] = [];
	const uploadedPaths: string[] = [];
	for (const file of files) {
		if (!file || file.size === 0) continue;
		const validationError = validateUpload(
			{ name: file.name, size: file.size },
			{ allowedExtensions: allowed, maxBytes: Number(assignment.maximum_file_size ?? 10485760) }
		);
		if (validationError) return { documents, uploadedPaths, error: validationError };
		const path = `${assignmentId}/${recipientId}/${ctx.user.id}/${crypto.randomUUID()}-${safeFileName(file.name)}`;
		const { error: upErr } = await ctx.supabase.storage.from(ASSIGNMENT_BUCKET).upload(path, file, {
			contentType: file.type || undefined,
			upsert: false
		});
		if (upErr) return { documents, uploadedPaths, error: `Upload failed for "${file.name}": ${upErr.message}` };
		uploadedPaths.push(path);
		documents.push({
			storage_path: path,
			original_file_name: file.name,
			mime_type: file.type ?? '',
			file_size: file.size,
			file_extension: extensionOf(file.name)
		});
	}
	return { documents, uploadedPaths };
}

export async function submitWorkAction(ctx: AssignmentContext, formData: FormData, submit: boolean) {
	const recipientId = String(formData.get('recipient_id') ?? '');
	const assignmentId = String(formData.get('assignment_id') ?? '');
	if (!recipientId || !assignmentId) return fail(400, { error: 'Assignment is required.' });
	const files = formData.getAll('documents').filter((f): f is File => f instanceof File && f.size > 0);
	const uploaded = await uploadAssignmentDocuments(ctx, assignmentId, recipientId, files);
	if (uploaded.error) {
		if (uploaded.uploadedPaths.length) {
			await ctx.supabase.storage.from(ASSIGNMENT_BUCKET).remove(uploaded.uploadedPaths);
		}
		return fail(400, { error: uploaded.error });
	}
	const exceptionReason = String(formData.get('late_exception_reason') ?? '').trim();
	const exceptionApprover = String(formData.get('late_exception_approved_by') ?? '').trim();
	const { error: err } = await ctx.supabase.rpc('save_assignment_submission', {
		p_recipient_id: recipientId,
		p_submit: submit,
		p_submission_text: String(formData.get('submission_text') ?? ''),
		p_work_summary: String(formData.get('work_summary') ?? ''),
		p_documents: uploaded.documents,
		p_late_exception_reason: exceptionReason || null,
		p_late_exception_approved_by: exceptionApprover || null
	});
	if (err) {
		if (uploaded.uploadedPaths.length) {
			await ctx.supabase.storage.from(ASSIGNMENT_BUCKET).remove(uploaded.uploadedPaths);
		}
		return rpcFail(err);
	}
	return { success: submit ? 'submitted' : 'draft_saved' };
}

export async function reviewAction(ctx: AssignmentContext, formData: FormData) {
	const recipientId = String(formData.get('recipient_id') ?? '');
	const submissionId = String(formData.get('submission_id') ?? '');
	const reviewStatus = String(formData.get('review_status') ?? '');
	const marksRaw = String(formData.get('marks_or_score') ?? '').trim();
	const revisionDue = String(formData.get('revision_due_at') ?? '').trim();
	const { error: err } = await ctx.supabase.rpc('review_assignment_submission', {
		p_recipient_id: recipientId,
		p_submission_id: submissionId,
		p_review_status: reviewStatus,
		p_remarks: String(formData.get('remarks') ?? ''),
		p_marks_or_score: marksRaw ? Number(marksRaw) : null,
		p_revision_due_at: revisionDue ? new Date(revisionDue).toISOString() : null
	});
	if (err) return rpcFail(err);
	return { success: 'reviewed' };
}

export async function extendAssignmentAction(ctx: AssignmentContext, formData: FormData) {
	const assignmentId = String(formData.get('assignment_id') ?? '');
	const recipientRaw = String(formData.get('recipient_id') ?? '');
	const newDue = String(formData.get('new_due_at') ?? '');
	if (!assignmentId || !newDue) return fail(400, { error: 'Assignment and new due date are required.' });
	const { error: err } = await ctx.supabase.rpc('extend_assignment_due_date', {
		p_assignment_id: assignmentId,
		p_recipient_id: recipientRaw || null,
		p_new_due_at: new Date(newDue).toISOString(),
		p_reason: String(formData.get('reason') ?? '')
	});
	if (err) return rpcFail(err);
	return { success: 'extended' };
}

export async function cancelAssignmentAction(ctx: AssignmentContext, formData: FormData) {
	const assignmentId = String(formData.get('assignment_id') ?? '');
	const { error: err } = await ctx.supabase.rpc('cancel_assignment', {
		p_assignment_id: assignmentId,
		p_reason: String(formData.get('reason') ?? '')
	});
	if (err) return rpcFail(err);
	return { success: 'cancelled' };
}

export async function sendReminderAction(ctx: AssignmentContext, formData: FormData) {
	const ids = formData.getAll('recipient_id').map(String).filter(Boolean);
	if (!ids.length) {
		const single = String(formData.get('recipient_ids') ?? '');
		if (single) ids.push(...single.split(',').filter(Boolean));
	}
	if (!ids.length) return fail(400, { error: 'Select at least one recipient.' });
	const message = String(formData.get('message') ?? '');
	let sent = 0;
	let lastError = '';
	for (const id of ids) {
		const { error: err } = await ctx.supabase.rpc('send_assignment_reminder', {
			p_recipient_id: id,
			p_reminder_type: 'manual',
			p_message: message || null
		});
		if (err) lastError = friendlyRpcError(err.message);
		else sent += 1;
	}
	if (!sent && lastError) return fail(400, { error: lastError });
	return { success: `reminders_sent_${sent}` };
}

export async function escalateAction(ctx: AssignmentContext, formData: FormData) {
	const recipientId = String(formData.get('recipient_id') ?? '');
	const { error: err } = await ctx.supabase.rpc('escalate_assignment', {
		p_recipient_id: recipientId,
		p_reason: String(formData.get('reason') ?? '')
	});
	if (err) return rpcFail(err);
	return { success: 'escalated' };
}

export async function resolveEscalationAction(ctx: AssignmentContext, formData: FormData) {
	const { error: err } = await ctx.supabase.rpc('resolve_assignment_escalation', {
		p_escalation_id: String(formData.get('escalation_id') ?? ''),
		p_resolution_note: String(formData.get('resolution_note') ?? '')
	});
	if (err) return rpcFail(err);
	return { success: 'escalation_resolved' };
}

export async function commentAction(ctx: AssignmentContext, formData: FormData) {
	const { error: err } = await ctx.supabase.rpc('add_assignment_comment', {
		p_recipient_id: String(formData.get('recipient_id') ?? ''),
		p_text: String(formData.get('comment_text') ?? ''),
		p_visibility: String(formData.get('visibility') ?? 'shared')
	});
	if (err) return rpcFail(err);
	return { success: 'comment_added' };
}

export async function instructionsAction(ctx: AssignmentContext, formData: FormData) {
	const { error: err } = await ctx.supabase.rpc('update_assignment_instructions', {
		p_assignment_id: String(formData.get('assignment_id') ?? ''),
		p_instructions: String(formData.get('instructions') ?? ''),
		p_reason: String(formData.get('reason') ?? '')
	});
	if (err) return rpcFail(err);
	return { success: 'instructions_updated' };
}

export async function generateWarningSuggestionsAction(ctx: AssignmentContext, formData: FormData) {
	const minCount = Number(formData.get('min_count') ?? '2');
	const { data, error: err } = await ctx.supabase.rpc('generate_assignment_warning_suggestions', {
		p_payload: { min_count: Number.isFinite(minCount) ? minCount : 2 }
	});
	if (err) return rpcFail(err);
	return { success: `suggestions_created_${data ?? 0}` };
}

export async function upsertSettingsAction(ctx: AssignmentContext, formData: FormData) {
	if (!ctx.isAdmin && ctx.role !== 'principal') {
		return fail(403, { error: 'Only University Admin or Principal can change assignment settings.' });
	}
	const collegeId = ctx.isAdmin ? String(formData.get('college_id') ?? '') || null : ctx.collegeId;
	const row: Record<string, unknown> = {
		university_id: ctx.university.id,
		college_id: collegeId,
		numbering_format: String(formData.get('numbering_format') ?? 'ASG-{YYYY}-{SEQ5}'),
		default_priority_code: String(formData.get('default_priority_code') ?? 'normal'),
		reminder_days_before: parseReminderDays(String(formData.get('reminder_days_before') ?? '3,1,0')),
		overdue_repeat_days: Number(formData.get('overdue_repeat_days') ?? '1'),
		allow_late_submission: formData.get('allow_late_submission') === 'on',
		max_file_size_bytes: Number(formData.get('max_file_size_bytes') ?? '10485760'),
		allowed_file_extensions: normalizeExtensions(String(formData.get('allowed_file_extensions') ?? '')),
		max_submission_versions: Number(formData.get('max_submission_versions') ?? '10'),
		revision_allowed: formData.get('revision_allowed') === 'on',
		max_revision_count: Number(formData.get('max_revision_count') ?? '3'),
		hod_review_required: formData.get('hod_review_required') === 'on',
		principal_review_required: formData.get('principal_review_required') === 'on',
		marks_enabled: formData.get('marks_enabled') === 'on',
		completion_rule: String(formData.get('completion_rule') ?? 'approved_over_eligible'),
		retention_days: Number(formData.get('retention_days') ?? '0'),
		updated_by: ctx.user.id
	};
	const parsed = z
		.object({
			max_file_size_bytes: z.number().min(1024).max(52428800),
			max_submission_versions: z.number().int().min(1).max(100),
			max_revision_count: z.number().int().min(0).max(50)
		})
		.safeParse(row);
	if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid settings.' });
	const { error: err } = await ctx.supabase.rpc('upsert_assignment_settings', { p_row: row });
	if (err) return rpcFail(err);
	return { success: 'settings_saved' };
}

const MASTER_TABLES = {
	categories: 'assignment_categories',
	priorities: 'assignment_priorities',
	statuses: 'assignment_statuses',
	types: 'assignment_types'
} as const;
export type MasterKind = keyof typeof MASTER_TABLES;

export async function masterAction(ctx: AssignmentContext, kind: MasterKind, formData: FormData) {
	if (!ctx.isAdmin) return fail(403, { error: 'Only University Admin can manage assignment masters.' });
	const table = MASTER_TABLES[kind];
	const intent = String(formData.get('intent') ?? 'create');
	const id = String(formData.get('id') ?? '');
	const base: Record<string, unknown> = {
		university_id: ctx.university.id,
		college_id: String(formData.get('college_id') ?? '') || null,
		name: String(formData.get('name') ?? '').trim(),
		code: String(formData.get('code') ?? '').trim().toLowerCase().replace(/\s+/g, '_'),
		is_active: formData.get('is_active') !== 'off'
	};
	if (kind === 'categories') {
		base.kind = String(formData.get('kind') ?? 'other');
		base.description = String(formData.get('description') ?? '');
		base.sort_order = Number(formData.get('sort_order') ?? '0');
	}
	if (kind === 'priorities') {
		base.color = String(formData.get('color') ?? '#64748b');
		base.display_order = Number(formData.get('display_order') ?? '0');
	}
	if (kind === 'statuses') {
		base.color = String(formData.get('color') ?? '#64748b');
		base.display_order = Number(formData.get('display_order') ?? '0');
		base.is_terminal = formData.get('is_terminal') === 'on';
		base.allowed_next_codes = String(formData.get('allowed_next_codes') ?? '')
			.split(',').map((x) => x.trim()).filter(Boolean);
	}
	if (kind === 'types') {
		base.description = String(formData.get('description') ?? '');
		base.sort_order = Number(formData.get('sort_order') ?? '0');
		base.allowed_roles = String(formData.get('allowed_roles') ?? '')
			.split(',').map((x) => x.trim()).filter(Boolean);
	}
	if (!base.name || !base.code) return fail(400, { error: 'Name and code are required.' });

	if (intent === 'toggle' && id) {
		const { data: current } = await ctx.supabase.from(table).select('is_active').eq('id', id).maybeSingle();
		const { error: err } = await ctx.supabase.from(table).update({ is_active: !(current as any)?.is_active }).eq('id', id);
		if (err) return rpcFail(err);
		return { success: 'master_updated' };
	}
	if (intent === 'delete' && id) {
		const { error: err } = await ctx.supabase.from(table).delete().eq('id', id);
		if (err) return rpcFail(err);
		return { success: 'master_deleted' };
	}
	if (intent === 'update' && id) {
		const { error: err } = await ctx.supabase.from(table).update(base).eq('id', id).eq('university_id', ctx.university.id);
		if (err) return rpcFail(err);
		return { success: 'master_updated' };
	}
	const { error: err } = await ctx.supabase.from(table).insert({ ...base, created_by: ctx.user.id });
	if (err) return rpcFail(err);
	return { success: 'master_created' };
}

export async function handleAssignmentAction(ctx: AssignmentContext, name: string, formData: FormData) {
	switch (name) {
		case 'review':
			return reviewAction(ctx, formData);
		case 'extendAssignment':
		case 'extendRecipient':
			return extendAssignmentAction(ctx, formData);
		case 'cancel':
			return cancelAssignmentAction(ctx, formData);
		case 'remind':
			return sendReminderAction(ctx, formData);
		case 'escalate':
			return escalateAction(ctx, formData);
		case 'resolveEscalation':
			return resolveEscalationAction(ctx, formData);
		case 'comment':
			return commentAction(ctx, formData);
		case 'instructions':
			return instructionsAction(ctx, formData);
		case 'suggestions':
			return generateWarningSuggestionsAction(ctx, formData);
		default:
			return fail(400, { error: 'Unknown assignment action.' });
	}
}

export function assignmentFiltersFromUrl(url: URL): AssignmentListFilters & { eventType?: string } {
	return {
		q: url.searchParams.get('q') ?? '',
		status: url.searchParams.get('status') ?? 'all',
		recipientStatus: url.searchParams.get('status') ?? 'all',
		categoryId: url.searchParams.get('categoryId') ?? '',
		priorityId: url.searchParams.get('priorityId') ?? '',
		collegeId: url.searchParams.get('collegeId') ?? '',
		departmentId: url.searchParams.get('departmentId') ?? '',
		facultyId: url.searchParams.get('facultyId') ?? '',
		from: url.searchParams.get('from') ?? '',
		to: url.searchParams.get('to') ?? '',
		eventType: url.searchParams.get('eventType') ?? 'all',
		page: Number(url.searchParams.get('page') ?? '1')
	};
}

export function successMessageFrom(result: unknown): string {
	if (result && typeof result === 'object' && 'success' in result) {
		const value = String((result as { success: unknown }).success ?? '');
		return (
			{
				acknowledged: 'Assignment acknowledged.',
				started: 'Work marked as started.',
				progress_saved: 'Progress saved.',
				submitted: 'Work submitted successfully.',
				draft_saved: 'Draft saved.',
				reviewed: 'Review recorded.',
				extended: 'Due date extended and recorded.',
				cancelled: 'Assignment cancelled. History is preserved.',
				escalated: 'Assignment escalated.',
				comment_added: 'Comment added.',
				instructions_updated: 'Instructions updated and recipients notified.',
				settings_saved: 'Settings saved.',
				master_created: 'Master record created.',
				master_updated: 'Master record updated.',
				master_deleted: 'Master record deleted.'
			}[value] ??
			(value.startsWith('reminders_sent_')
				? `Reminder(s) sent: ${value.replace('reminders_sent_', '')}.`
				: value.startsWith('suggestions_created_')
					? `Warning suggestion(s) created for review: ${value.replace('suggestions_created_', '')}. No warning was issued.`
					: 'Done.')
		);
	}
	return '';
}

/**
 * Phase 17 Google Classroom integration seam. Deliberately inert in Phase 11:
 * ERP assignment records stay independent and no sync status is fabricated.
 */
export const GOOGLE_CLASSROOM_ADAPTER = {
	provider: 'google_classroom',
	phase: 17,
	enabled: false,
	status: 'not_connected' as const,
	sync(): never {
		throw new Error('Google Classroom integration is not available until Phase 17.');
	}
};

export function toCsv(rows: Array<Record<string, unknown>>, headers: string[]): string {
	const esc = (v: unknown) => {
		const s = v === null || v === undefined ? '' : String(v);
		return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
	};
	return [headers.join(','), ...rows.map((r) => headers.map((h) => esc(r[h])).join(','))].join('\n');
}

export function toExcelHtml(title: string, rows: Array<Record<string, unknown>>, headers: string[]): string {
	const esc = (v: unknown) =>
		String(v ?? '')
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;');
	const head = headers.map((h) => `<th>${esc(h)}</th>`).join('');
	const body = rows
		.map((r) => `<tr>${headers.map((h) => `<td>${esc(r[h])}</td>`).join('')}</tr>`)
		.join('');
	return `<html><head><meta charset="utf-8"><title>${esc(title)}</title></head><body><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></body></html>`;
}
