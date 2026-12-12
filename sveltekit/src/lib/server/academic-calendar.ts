import { error, fail, redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { loadPortalContext, type PortalContext } from './admin';
import { toCsv, toExcelHtml } from './assignments';
import {
	expandEvents,
	isWorkingDayPure,
	parseDateOnly,
	toDateOnly,
	type ExpandedOccurrence,
	type CalendarEventLike
} from '../shared/calendar-utils';
import {
	calendarCategorySchema,
	calendarEventSchema,
	calendarHolidaySchema,
	calendarReminderRuleSchema,
	calendarWorkingDaySchema
} from '../shared/calendar-schemas';

export { toCsv, toExcelHtml };

export const CALENDAR_MIGRATION_HINT =
	'This module needs migration 202612120026_phase15_academic_calendar_reminders.sql. Apply it in the Supabase SQL Editor, then reload.';
export const CALENDAR_BUCKET = 'academic-calendar-attachments';
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const ATTACHMENT_EXTENSIONS = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'jpg', 'jpeg', 'png', 'txt', 'csv', 'zip'];

export type CalendarContext = PortalContext & {
	collegeId: string | null;
	departmentId: string | null;
	isAdmin: boolean;
	canManage: boolean;
	student: { branchId: string | null; semesterId: string | null; divisionId: string | null } | null;
	basePath: string;
};

export type CalendarSettings = Record<string, unknown>;

export function calendarBasePath(role: string | null): string {
	if (role === 'university_admin') return '/admin/academic-calendar';
	if (role === 'principal') return '/principal/academic-calendar';
	if (role === 'hod') return '/hod/academic-calendar';
	if (role === 'faculty') return '/faculty/academic-calendar';
	return '/student/academic-calendar';
}

function friendlyRpcError(message: string): string {
	if (/does not exist|schema cache|could not find the function|42P01|42703/i.test(message)) return CALENDAR_MIGRATION_HINT;
	return message;
}

function rpcFail(err: { message: string }) {
	return fail(400, { error: friendlyRpcError(err.message) });
}

export async function calendarContext(
	event: RequestEvent,
	allowedRoles?: string[]
): Promise<CalendarContext> {
	const base = await loadPortalContext(event);
	if (allowedRoles && (!base.role || !allowedRoles.includes(base.role))) redirect(303, '/unauthorized');
	const selected = base.roleAssignments.find((a) => a.id === base.selectedRoleId);
	const ctx: CalendarContext = {
		...base,
		collegeId: selected?.college_id ?? null,
		departmentId: selected?.department_id ?? null,
		isAdmin: base.role === 'university_admin',
		canManage: ['university_admin', 'principal', 'hod'].includes(base.role ?? ''),
		student: null,
		basePath: calendarBasePath(base.role)
	};
	if (base.role === 'student') {
		const { data } = await ctx.supabase
			.from('students')
			.select('branch_id, current_semester_id, current_division_id')
			.eq('profile_id', ctx.user.id)
			.eq('university_id', ctx.university.id)
			.eq('is_active', true)
			.maybeSingle();
		ctx.student = data
			? { branchId: data.branch_id, semesterId: data.current_semester_id, divisionId: data.current_division_id }
			: null;
	}
	return ctx;
}

export async function loadCalendarSettings(ctx: CalendarContext): Promise<CalendarSettings> {
	const defaults: CalendarSettings = {
		timezone: 'Asia/Kolkata',
		week_start_day: 1,
		weekly_off_days: [0],
		default_working_days: [1, 2, 3, 4, 5, 6],
		approval_workflow: { principal: 'university_admin', hod: 'principal', faculty: 'principal' },
		personal_reminders_enabled: true,
		external_providers: { email: false, sms: false, push: false },
		max_reminder_retries: 3,
		recurrence_max_occurrences: 500,
		recurrence_window_days: 366,
		event_priorities: ['low', 'normal', 'high', 'critical'],
		reminder_channels: ['in_app', 'email', 'sms', 'push'],
		calendar_formats: ['month', 'week', 'day', 'agenda', 'list', 'year']
	};
	const { data } = await ctx.supabase
		.from('academic_calendar_settings')
		.select('college_id, setting_key, setting_value')
		.eq('university_id', ctx.university.id)
		.eq('is_active', true)
		.or(ctx.collegeId ? `college_id.is.null,college_id.eq.${ctx.collegeId}` : 'college_id.is.null');
	for (const row of data ?? []) defaults[row.setting_key] = row.setting_value;
	return defaults;
}

export function settingString(settings: CalendarSettings, key: string, fallback: string): string {
	const v = settings[key];
	return typeof v === 'string' && v ? v : fallback;
}
export function settingNumber(settings: CalendarSettings, key: string, fallback: number): number {
	const v = settings[key];
	return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}
export function settingNumberArray(settings: CalendarSettings, key: string, fallback: number[]): number[] {
	const v = settings[key];
	return Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number') : fallback;
}

export type CalendarOptions = {
	colleges: Array<{ id: string; college_name: string; college_code: string }>;
	departments: Array<{ id: string; college_id: string | null; department_name: string }>;
	programmes: Array<{ id: string; college_id: string | null; programme_name: string }>;
	branches: Array<{ id: string; college_id: string | null; department_id: string | null; branch_name: string }>;
	semesters: Array<{ id: string; college_id: string | null; branch_id: string | null; semester_name: string }>;
	divisions: Array<{ id: string; college_id: string | null; branch_id: string | null; semester_id: string | null; division_name: string }>;
	academicYears: Array<{ id: string; college_id: string | null; year_name: string; is_current: boolean }>;
	categories: Array<{
		id: string;
		college_id: string | null;
		category_name: string;
		category_code: string;
		category_type: string;
		color_code: string;
		is_active: boolean;
	}>;
	users: Array<{ id: string; full_name: string; role: string; college_id: string | null; department_id: string | null }>;
};

export async function loadCalendarOptions(ctx: CalendarContext): Promise<CalendarOptions> {
	const uni = ctx.university.id;
	const [colleges, departments, programmes, branches, semesters, divisions, years, categories, roles] =
		await Promise.all([
			ctx.supabase.from('colleges').select('id, college_name, college_code').eq('university_id', uni).order('college_name'),
			ctx.supabase.from('departments').select('id, college_id, department_name').eq('university_id', uni).order('department_name'),
			ctx.supabase.from('programmes').select('id, college_id, programme_name').eq('university_id', uni).order('programme_name'),
			ctx.supabase.from('branches').select('id, college_id, department_id, branch_name').eq('university_id', uni).order('branch_name'),
			ctx.supabase.from('semesters').select('id, college_id, branch_id, semester_name').eq('university_id', uni).order('semester_name'),
			ctx.supabase.from('divisions').select('id, college_id, branch_id, semester_id, division_name').eq('university_id', uni).order('division_name'),
			ctx.supabase.from('academic_years').select('id, college_id, year_name, is_current').eq('university_id', uni).order('year_name', { ascending: false }),
			ctx.supabase
				.from('academic_calendar_categories')
				.select('id, college_id, category_name, category_code, category_type, color_code, is_active')
				.eq('university_id', uni)
				.order('category_name'),
			ctx.supabase.from('user_roles').select('user_id, role, college_id, department_id').eq('university_id', uni).eq('is_active', true)
		]);
	const profileIds = [...new Set((roles.data ?? []).map((r) => r.user_id))];
	let users: CalendarOptions['users'] = [];
	if (profileIds.length) {
		const { data: profiles } = await ctx.supabase.from('profiles').select('id, full_name').in('id', profileIds);
		const nameById = new Map((profiles ?? []).map((p) => [p.id, p.full_name]));
		const seen = new Set<string>();
		for (const r of roles.data ?? []) {
			if (seen.has(r.user_id)) continue;
			seen.add(r.user_id);
			users.push({ id: r.user_id, full_name: nameById.get(r.user_id) ?? r.user_id.slice(0, 8), role: r.role, college_id: r.college_id, department_id: r.department_id });
		}
	}
	// Category inheritance: college rows override university rows with same code.
	const catByCode = new Map<string, NonNullable<CalendarOptions['categories']>[number]>();
	for (const c of categories.data ?? []) {
		if (c.college_id === null) catByCode.set(c.category_code, c);
	}
	for (const c of categories.data ?? []) {
		if (ctx.collegeId && c.college_id === ctx.collegeId) catByCode.set(c.category_code, c);
	}
	return {
		colleges: colleges.data ?? [],
		departments: (departments.data ?? []) as CalendarOptions['departments'],
		programmes: (programmes.data ?? []) as CalendarOptions['programmes'],
		branches: (branches.data ?? []) as CalendarOptions['branches'],
		semesters: (semesters.data ?? []) as CalendarOptions['semesters'],
		divisions: (divisions.data ?? []) as CalendarOptions['divisions'],
		academicYears: (years.data ?? []) as CalendarOptions['academicYears'],
		categories: [...catByCode.values()].sort((a, b) => a.category_name.localeCompare(b.category_name)),
		users: users.sort((a, b) => a.full_name.localeCompare(b.full_name))
	};
}

export type CalendarEventRow = CalendarEventLike & { college_ids: string[] };

export async function loadCalendarEventRows(
	ctx: CalendarContext,
	rangeStart: string,
	rangeEnd: string
): Promise<CalendarEventRow[]> {
	// RLS (cal_event_visible) enforces who can see what; this fetches the window.
	const { data, error: err } = await ctx.supabase
		.from('academic_calendar_events')
		.select('*')
		.eq('university_id', ctx.university.id)
		.lte('start_date', rangeEnd)
		.or(`end_date.gte.${rangeStart},occurrence_date.gte.${rangeStart}`)
		.order('start_date', { ascending: true })
		.limit(1000);
	if (err) throw error(500, friendlyRpcError(err.message));
	const rows = (data ?? []) as CalendarEventRow[];
	const ids = rows.map((r) => r.id);
	const collegeMap = new Map<string, string[]>();
	if (ids.length) {
		const { data: links } = await ctx.supabase
			.from('academic_calendar_event_colleges')
			.select('event_id, college_id')
			.in('event_id', ids);
		for (const l of links ?? []) {
			if (!collegeMap.has(l.event_id)) collegeMap.set(l.event_id, []);
			collegeMap.get(l.event_id)?.push(l.college_id);
		}
	}
	for (const r of rows) r.college_ids = collegeMap.get(r.id) ?? (r.college_id ? [r.college_id] : []);
	return rows;
}

export type CalendarFilters = {
	q?: string;
	category_id?: string;
	college_id?: string;
	department_id?: string;
	branch_id?: string;
	semester_id?: string;
	approval_status?: string;
	event_status?: string;
	visibility?: string;
};

export function applyEventFilters<T extends CalendarEventRow>(rows: T[], filters: CalendarFilters): T[] {
	return rows.filter((r) => {
		if (filters.category_id && r.category_id !== filters.category_id) return false;
		if (filters.college_id && !(r.college_ids ?? []).includes(filters.college_id) && r.college_id !== filters.college_id) return false;
		if (filters.department_id && r.department_id !== filters.department_id) return false;
		if (filters.branch_id && r.branch_id !== filters.branch_id) return false;
		if (filters.semester_id && r.semester_id !== filters.semester_id) return false;
		if (filters.approval_status && filters.approval_status !== 'all' && r.approval_status !== filters.approval_status) return false;
		if (filters.event_status && filters.event_status !== 'all' && r.event_status !== filters.event_status) return false;
		if (filters.visibility && filters.visibility !== 'all' && r.visibility !== filters.visibility) return false;
		if (filters.q) {
			const q = filters.q.toLowerCase();
			if (!`${r.event_title} ${r.event_description ?? ''} ${r.event_location ?? ''}`.toLowerCase().includes(q)) return false;
		}
		return true;
	});
}

export function expandCalendarEvents(
	rows: CalendarEventRow[],
	rangeStart: string,
	rangeEnd: string,
	maxOccurrences = 500
): Array<ExpandedOccurrence<CalendarEventRow> & { categoryColor: string | null }> {
	return expandEvents(rows, rangeStart, rangeEnd, maxOccurrences).map((o) => ({
		...o,
		categoryColor: (o.event as CalendarEventRow).category_color ?? null
	}));
}

export async function loadHolidays(
	ctx: CalendarContext,
	rangeStart?: string,
	rangeEnd?: string
): Promise<any[]> {
	let q = ctx.supabase
		.from('academic_calendar_holidays')
		.select('*')
		.eq('university_id', ctx.university.id)
		.order('start_date', { ascending: true });
	if (rangeStart && rangeEnd) q = q.lte('start_date', rangeEnd).gte('end_date', rangeStart);
	const { data, error: err } = await q.limit(1000);
	if (err) throw error(500, friendlyRpcError(err.message));
	return data ?? [];
}

export async function loadWorkingDayRules(ctx: CalendarContext): Promise<any[]> {
	const { data } = await ctx.supabase
		.from('academic_calendar_working_days')
		.select('*')
		.eq('university_id', ctx.university.id)
		.order('day_of_week');
	return data ?? [];
}

export function workingStatusForMonth(
	ctx: CalendarContext,
	settings: CalendarSettings,
	holidays: any[],
	rules: any[],
	year: number,
	month: number
): Record<string, boolean> {
	const off = settingNumberArray(settings, 'weekly_off_days', [0]);
	const out: Record<string, boolean> = {};
	const first = new Date(Date.UTC(year, month, 1));
	for (let i = 0; i < 31; i++) {
		const d = new Date(first.getTime() + i * 86400000);
		if (d.getUTCMonth() !== month) break;
		const ds = toDateOnly(d);
		out[ds] = isWorkingDayPure({ date: ds, collegeId: ctx.collegeId, holidays, rules, weeklyOffDays: off });
	}
	return out;
}

export function sanitizeSearch(value: string): string {
	return value.replace(/[(),%]/g, ' ').trim();
}

function text(fd: FormData, name: string): string {
	const v = fd.get(name);
	return typeof v === 'string' ? v.trim() : '';
}
function multi(fd: FormData, name: string): string[] {
	return fd.getAll(name).map((v) => (typeof v === 'string' ? v.trim() : '')).filter(Boolean);
}

function parseEventForm(ctx: CalendarContext, fd: FormData) {
	const byday = multi(fd, 'byday').map(Number).filter((n) => Number.isInteger(n));
	const until = text(fd, 'recurrence_until');
	return calendarEventSchema.safeParse({
		university_id: ctx.university.id,
		college_id: text(fd, 'college_id') || undefined,
		college_ids: multi(fd, 'college_ids'),
		department_id: text(fd, 'department_id') || undefined,
		programme_id: text(fd, 'programme_id') || undefined,
		branch_id: text(fd, 'branch_id') || undefined,
		academic_year_id: text(fd, 'academic_year_id'),
		semester_id: text(fd, 'semester_id') || undefined,
		division_id: text(fd, 'division_id') || undefined,
		category_id: text(fd, 'category_id'),
		event_title: text(fd, 'event_title'),
		event_description: text(fd, 'event_description') || undefined,
		event_location: text(fd, 'event_location') || undefined,
		start_date: text(fd, 'start_date'),
		end_date: text(fd, 'end_date'),
		start_time: text(fd, 'start_time') || undefined,
		end_time: text(fd, 'end_time') || undefined,
		is_all_day: fd.get('is_all_day') === 'on',
		timezone: text(fd, 'timezone') || 'Asia/Kolkata',
		is_recurring: fd.get('is_recurring') === 'on',
		recurrence_rule: {
			freq: (text(fd, 'recurrence_freq') || 'weekly') as 'weekly',
			interval: Math.max(1, Number(text(fd, 'recurrence_interval') || 1)),
			until: until || undefined,
			count: text(fd, 'recurrence_count') ? Number(text(fd, 'recurrence_count')) : undefined,
			byday
		},
		recurrence_end_date: until || undefined,
		event_priority: text(fd, 'event_priority') || 'normal',
		visibility: (text(fd, 'visibility') || 'college') as 'college',
		recipient_user_ids: multi(fd, 'recipient_user_ids'),
		recipient_roles: multi(fd, 'recipient_roles')
	});
}

async function uploadEventAttachments(
	ctx: CalendarContext,
	eventId: string,
	files: File[]
): Promise<{ error?: string }> {
	const valid = files.filter((f) => f && f.size > 0);
	for (const file of valid) {
		const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
		if (!ATTACHMENT_EXTENSIONS.includes(ext)) return { error: `File type not allowed: ${file.name}` };
		if (file.size > MAX_ATTACHMENT_BYTES) return { error: `File too large (max 10 MB): ${file.name}` };
	}
	for (const file of valid) {
		const safeName = file.name.replace(/[^A-Za-z0-9._-]/g, '_');
		const path = `${ctx.university.id}/${ctx.user.id}/${eventId}/${crypto.randomUUID()}-${safeName}`;
		const { error: upErr } = await ctx.supabase.storage.from(CALENDAR_BUCKET).upload(path, file, {
			contentType: file.type || undefined,
			upsert: false
		});
		if (upErr) return { error: `Upload failed for "${file.name}": ${upErr.message}` };
		const { error: insErr } = await ctx.supabase.from('academic_calendar_event_attachments').insert({
			event_id: eventId,
			file_name: file.name,
			storage_path: path,
			mime_type: file.type || null,
			file_size: file.size,
			uploaded_by: ctx.user.id
		});
		if (insErr) return { error: `Could not register attachment "${file.name}": ${insErr.message}` };
	}
	return {};
}

export async function loadCalendarEventDetail(ctx: CalendarContext, eventId: string) {
	const { data: ev, error: err } = await ctx.supabase
		.from('academic_calendar_events')
		.select('*')
		.eq('id', eventId)
		.eq('university_id', ctx.university.id)
		.maybeSingle();
	if (err) throw error(500, friendlyRpcError(err.message));
	if (!ev) throw error(404, 'Event not found or not visible to you.');
	const [collegesRes, recipientsRes, attachmentsRes, approvalsRes, revisionsRes, logRes, conflictsRes] =
		await Promise.all([
			ctx.supabase.from('academic_calendar_event_colleges').select('college_id').eq('event_id', eventId),
			ctx.supabase.from('academic_calendar_event_recipients').select('*').eq('event_id', eventId),
			ctx.supabase.from('academic_calendar_event_attachments').select('*').eq('event_id', eventId).order('created_at'),
			ctx.supabase.from('academic_calendar_event_approvals').select('*').eq('event_id', eventId).order('created_at'),
			ctx.supabase.from('academic_calendar_event_revisions').select('*').eq('event_id', eventId).order('version_number'),
			ctx.supabase.from('academic_calendar_events_log').select('*').eq('event_id', eventId).order('performed_at', { ascending: false }).limit(50),
			ctx.supabase.rpc('cal_event_timetable_conflicts', { p_event_id: eventId })
		]);
	const isManager = ctx.isAdmin || ev.created_by === ctx.user.id || conflictsRes.data !== undefined;
	// Recipient privacy: non-managers only see their own recipient row.
	const canSeeAllRecipients =
		ctx.isAdmin || ev.created_by === ctx.user.id || ['principal', 'hod'].includes(ctx.role ?? '');
	const recipients = (recipientsRes.data ?? []).filter(
		(r) => canSeeAllRecipients || r.recipient_id === ctx.user.id
	);
	const signed: Array<Record<string, any>> = [];
	for (const a of attachmentsRes.data ?? []) {
		const { data: s } = await ctx.supabase.storage.from(CALENDAR_BUCKET).createSignedUrl(a.storage_path, 3600);
		signed.push({ ...a, signed_url: s?.signedUrl ?? null });
	}
	return {
		event: ev,
		collegeIds: (collegesRes.data ?? []).map((c) => c.college_id),
		recipients,
		recipientCount: (recipientsRes.data ?? []).length,
		attachments: signed,
		approvals: approvalsRes.data ?? [],
		revisions: ctx.canManage || ev.created_by === ctx.user.id ? (revisionsRes.data ?? []) : [],
		log: ctx.canManage || ev.created_by === ctx.user.id ? (logRes.data ?? []) : [],
		conflicts: conflictsRes.data ?? [],
		isManager: Boolean(isManager && ctx.canManage) || ev.created_by === ctx.user.id
	};
}

async function createEvent(ctx: CalendarContext, fd: FormData) {
	const parsed = parseEventForm(ctx, fd);
	if (!parsed.success) return fail(400, { error: parsed.error.issues.map((i) => i.message).join('; ') });
	const v = parsed.data;
	const recipients = [
		...v.recipient_user_ids.map((id) => ({ recipient_type: 'individual', recipient_id: id })),
		...v.recipient_roles.map((role) => ({ recipient_type: 'role', recipient_role: role }))
	];
	const { data: newId, error: rpcErr } = await ctx.supabase.rpc('create_academic_calendar_event', {
		p_payload: {
			university_id: v.university_id,
			college_id: v.college_id || null,
			college_ids: v.college_ids,
			department_id: v.department_id || null,
			programme_id: v.programme_id || null,
			branch_id: v.branch_id || null,
			academic_year_id: v.academic_year_id,
			semester_id: v.semester_id || null,
			division_id: v.division_id || null,
			category_id: v.category_id,
			event_title: v.event_title,
			event_description: v.event_description || null,
			event_location: v.event_location || null,
			start_date: v.start_date,
			end_date: v.end_date,
			start_time: v.is_all_day ? null : v.start_time || null,
			end_time: v.is_all_day ? null : v.end_time || null,
			is_all_day: v.is_all_day,
			timezone: v.timezone,
			is_recurring: v.is_recurring,
			recurrence_rule: v.recurrence_rule ?? {},
			recurrence_end_date: v.recurrence_end_date || null,
			event_priority: v.event_priority,
			visibility: v.visibility,
			recipients
		}
	});
	if (rpcErr) return rpcFail(rpcErr);
	const files = fd.getAll('attachments').filter((f): f is File => f instanceof File && f.size > 0);
	if (files.length && newId) {
		const up = await uploadEventAttachments(ctx, String(newId), files);
		if (up.error) return fail(400, { error: `Event created but attachments failed: ${up.error}` });
	}
	redirect(303, `${ctx.basePath}/events/${newId}?success=created`);
}

async function updateEvent(ctx: CalendarContext, fd: FormData) {
	const id = text(fd, 'id');
	const parsed = parseEventForm(ctx, fd);
	if (!parsed.success) return fail(400, { error: parsed.error.issues.map((i) => i.message).join('; ') });
	const v = parsed.data;
	const { error: rpcErr } = await ctx.supabase.rpc('update_academic_calendar_event', {
		p_payload: {
			id,
			department_id: v.department_id || null,
			programme_id: v.programme_id || null,
			branch_id: v.branch_id || null,
			academic_year_id: v.academic_year_id,
			semester_id: v.semester_id || null,
			division_id: v.division_id || null,
			category_id: v.category_id,
			event_title: v.event_title,
			event_description: v.event_description || null,
			event_location: v.event_location || null,
			start_date: v.start_date,
			end_date: v.end_date,
			start_time: v.is_all_day ? null : v.start_time || null,
			end_time: v.is_all_day ? null : v.end_time || null,
			is_all_day: v.is_all_day,
			timezone: v.timezone,
			is_recurring: v.is_recurring,
			recurrence_rule: v.recurrence_rule ?? {},
			recurrence_end_date: v.recurrence_end_date || null,
			event_priority: v.event_priority,
			visibility: v.visibility,
			college_ids: v.college_ids,
			revision_reason: text(fd, 'revision_reason') || null
		}
	});
	if (rpcErr) return rpcFail(rpcErr);
	const files = fd.getAll('attachments').filter((f): f is File => f instanceof File && f.size > 0);
	if (files.length) {
		const up = await uploadEventAttachments(ctx, id, files);
		if (up.error) return fail(400, { error: `Event updated but attachments failed: ${up.error}` });
	}
	redirect(303, `${ctx.basePath}/events/${id}?success=updated`);
}

async function recurrenceEdit(ctx: CalendarContext, fd: FormData) {
	const mode = text(fd, 'mode');
	const occurrence = text(fd, 'occurrence_date');
	const { data: newId, error: rpcErr } = await ctx.supabase.rpc('apply_academic_calendar_recurrence_edit', {
		p_payload: {
			event_id: text(fd, 'id'),
			mode,
			occurrence_date: occurrence,
			event_title: text(fd, 'event_title') || null,
			event_description: text(fd, 'event_description') || null,
			event_location: text(fd, 'event_location') || null,
			start_date: text(fd, 'start_date') || null,
			end_date: text(fd, 'end_date') || null,
			start_time: text(fd, 'start_time') || null,
			end_time: text(fd, 'end_time') || null,
			event_priority: text(fd, 'event_priority') || null,
			recurrence_end_date: text(fd, 'recurrence_end_date') || null
		}
	});
	if (rpcErr) return rpcFail(rpcErr);
	redirect(303, `${ctx.basePath}/events/${newId}?success=recurrence`);
}

async function approveEvent(ctx: CalendarContext, fd: FormData) {
	const { error: rpcErr } = await ctx.supabase.rpc('act_academic_calendar_approval', {
		p_payload: { event_id: text(fd, 'id'), decision: text(fd, 'decision'), remarks: text(fd, 'remarks') || null }
	});
	if (rpcErr) return rpcFail(rpcErr);
	redirect(303, `${ctx.basePath}/events?success=approval`);
}

async function cancelEvent(ctx: CalendarContext, fd: FormData) {
	const { error: rpcErr } = await ctx.supabase.rpc('cancel_academic_calendar_event', {
		p_event_id: text(fd, 'id'),
		p_reason: text(fd, 'reason') || null
	});
	if (rpcErr) return rpcFail(rpcErr);
	redirect(303, `${ctx.basePath}/events?success=cancelled`);
}

async function deleteAttachment(ctx: CalendarContext, fd: FormData) {
	const id = text(fd, 'id');
	const { data: att } = await ctx.supabase
		.from('academic_calendar_event_attachments')
		.select('storage_path, event_id')
		.eq('id', id)
		.maybeSingle();
	if (att?.storage_path) await ctx.supabase.storage.from(CALENDAR_BUCKET).remove([att.storage_path]);
	const { error: delErr } = await ctx.supabase.from('academic_calendar_event_attachments').delete().eq('id', id);
	if (delErr) return rpcFail(delErr);
	redirect(303, `${ctx.basePath}/events/${att?.event_id ?? ''}?success=attachment-deleted`);
}

// ---------------------------------------------------------------------------
// Holidays: CRUD, approval, CSV import with duplicate detection
// ---------------------------------------------------------------------------

function parseHolidayForm(ctx: CalendarContext, fd: FormData) {
	return calendarHolidaySchema.safeParse({
		university_id: ctx.university.id,
		college_id: text(fd, 'college_id') || undefined,
		department_id: text(fd, 'department_id') || undefined,
		holiday_name: text(fd, 'holiday_name'),
		holiday_type: text(fd, 'holiday_type') || 'public',
		start_date: text(fd, 'start_date'),
		end_date: text(fd, 'end_date'),
		description: text(fd, 'description') || undefined,
		is_optional: fd.get('is_optional') === 'on',
		is_working_day_override: fd.get('is_working_day_override') === 'on',
		is_published: fd.get('is_published') !== 'off'
	});
}

async function upsertHoliday(ctx: CalendarContext, fd: FormData) {
	const parsed = parseHolidayForm(ctx, fd);
	if (!parsed.success) return fail(400, { error: parsed.error.issues.map((i) => i.message).join('; ') });
	const v = parsed.data;
	const dup = await findHolidayDuplicates(ctx, v);
	if (dup.length && fd.get('confirm_duplicate') !== 'on') {
		return fail(400, {
			error: `Possible duplicate: overlaps "${dup[0].holiday_name}" (${dup[0].start_date} to ${dup[0].end_date}). Tick "Create anyway" to proceed.`
		});
	}
	const { error: rpcErr } = await ctx.supabase.rpc('upsert_academic_calendar_holiday', {
		p_payload: {
			id: text(fd, 'id') || null,
			university_id: v.university_id,
			college_id: v.college_id || null,
			department_id: v.department_id || null,
			holiday_name: v.holiday_name,
			holiday_type: v.holiday_type,
			start_date: v.start_date,
			end_date: v.end_date,
			description: v.description || null,
			is_optional: v.is_optional,
			is_working_day_override: v.is_working_day_override,
			is_published: v.is_published
		}
	});
	if (rpcErr) return rpcFail(rpcErr);
	redirect(303, `${ctx.basePath}/holidays?success=holiday`);
}

export async function findHolidayDuplicates(
	ctx: CalendarContext,
	candidate: { college_id?: string | null; department_id?: string | null; start_date: string; end_date: string; holiday_name?: string; id?: string }
): Promise<any[]> {
	let q = ctx.supabase
		.from('academic_calendar_holidays')
		.select('id, holiday_name, start_date, end_date, college_id, department_id')
		.eq('university_id', ctx.university.id)
		.lte('start_date', candidate.end_date)
		.gte('end_date', candidate.start_date);
	if (candidate.id) q = q.neq('id', candidate.id);
	const { data } = await q.limit(20);
	return (data ?? []).filter(
		(h) =>
			(candidate.college_id == null || h.college_id == null || h.college_id === candidate.college_id) &&
			(candidate.department_id == null || h.department_id == null || h.department_id === candidate.department_id)
	);
}

function splitCsvLine(line: string): string[] {
	const cells: string[] = [];
	let cur = '';
	let quoted = false;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		if (quoted) {
			if (ch === '"') {
				if (line[i + 1] === '"') { cur += '"'; i++; } else quoted = false;
			} else cur += ch;
		} else if (ch === '"') quoted = true;
		else if (ch === ',') { cells.push(cur.trim()); cur = ''; }
		else cur += ch;
	}
	cells.push(cur.trim());
	return cells;
}

export type HolidayImportRow = {
	holiday_name: string;
	holiday_type: string;
	start_date: string;
	end_date: string;
	college_code: string;
	is_optional: boolean;
	duplicateOf: string | null;
	invalid: string | null;
};

export async function previewHolidayImport(
	ctx: CalendarContext,
	csvText: string,
	defaultCollegeId: string | null
): Promise<HolidayImportRow[]> {
	const lines = csvText.split(/\r?\n/).filter((l) => l.trim());
	if (lines.length < 2) return [];
	const header = splitCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
	const idx = (name: string, dflt: number) => {
		const i = header.indexOf(name);
		return i >= 0 ? i : dflt;
	};
	const iName = idx('holiday_name', 0), iType = idx('holiday_type', 1), iStart = idx('start_date', 2), iEnd = idx('end_date', 3), iCollege = idx('college_code', -1), iOpt = idx('is_optional', -1);
	const { data: colleges } = await ctx.supabase
		.from('colleges').select('id, college_code').eq('university_id', ctx.university.id);
	const byCode = new Map((colleges ?? []).map((c) => [c.college_code.toLowerCase(), c.id]));
	const out: HolidayImportRow[] = [];
	for (const line of lines.slice(1)) {
		const cells = splitCsvLine(line);
		const code = iCollege >= 0 ? (cells[iCollege] ?? '') : '';
		const collegeId = code ? byCode.get(code.toLowerCase()) ?? null : defaultCollegeId;
		const row: HolidayImportRow = {
			holiday_name: cells[iName] ?? '',
			holiday_type: (cells[iType] || 'public').trim(),
			start_date: (cells[iStart] ?? '').trim(),
			end_date: (cells[iEnd] ?? cells[iStart] ?? '').trim(),
			college_code: code,
			is_optional: ['true', 'yes', '1'].includes((cells[iOpt] ?? '').toLowerCase()),
			duplicateOf: null,
			invalid: null
		};
		const schema = calendarHolidaySchema.safeParse({
			university_id: ctx.university.id,
			college_id: collegeId ?? undefined,
			holiday_name: row.holiday_name,
			holiday_type: row.holiday_type,
			start_date: row.start_date,
			end_date: row.end_date,
			is_optional: row.is_optional
		});
		if (!schema.success) row.invalid = schema.error.issues[0]?.message ?? 'Invalid row';
		else {
			const dups = await findHolidayDuplicates(ctx, { college_id: collegeId, start_date: row.start_date, end_date: row.end_date });
			if (dups.length) row.duplicateOf = dups[0].holiday_name;
		}
		out.push(row);
	}
	return out;
}

async function importHolidays(ctx: CalendarContext, fd: FormData) {
	const rows = JSON.parse(text(fd, 'rows_json') || '[]') as HolidayImportRow[];
	if (!rows.length) return fail(400, { error: 'Nothing to import.' });
	const { data: colleges } = await ctx.supabase
		.from('colleges').select('id, college_code').eq('university_id', ctx.university.id);
	const byCode = new Map((colleges ?? []).map((c) => [c.college_code.toLowerCase(), c.id]));
	let imported = 0;
	const errors: string[] = [];
	for (const row of rows) {
		if (row.invalid || row.duplicateOf) continue;
		const collegeId = row.college_code ? byCode.get(row.college_code.toLowerCase()) ?? null : null;
		const { error: rpcErr } = await ctx.supabase.rpc('upsert_academic_calendar_holiday', {
			p_payload: {
				university_id: ctx.university.id,
				college_id: collegeId,
				holiday_name: row.holiday_name,
				holiday_type: row.holiday_type,
				start_date: row.start_date,
				end_date: row.end_date,
				is_optional: row.is_optional
			}
		});
		if (rpcErr) errors.push(`${row.holiday_name}: ${friendlyRpcError(rpcErr.message)}`);
		else imported++;
	}
	if (!imported && errors.length) return fail(400, { error: errors.join('; ') });
	redirect(303, `${ctx.basePath}/holidays?success=imported-${imported}`);
}

async function approveHoliday(ctx: CalendarContext, fd: FormData) {
	const { error: rpcErr } = await ctx.supabase.rpc('act_academic_calendar_holiday_approval', {
		p_payload: { holiday_id: text(fd, 'id'), decision: text(fd, 'decision') }
	});
	if (rpcErr) return rpcFail(rpcErr);
	redirect(303, `${ctx.basePath}/holidays?success=holiday-approval`);
}

async function upsertWorkingDay(ctx: CalendarContext, fd: FormData) {
	const parsed = calendarWorkingDaySchema.safeParse({
		university_id: ctx.university.id,
		college_id: text(fd, 'college_id') || ctx.collegeId || undefined,
		academic_year_id: text(fd, 'academic_year_id') || undefined,
		day_of_week: Number(text(fd, 'day_of_week')),
		is_working_day: fd.get('is_working_day') === 'on',
		working_hours_start: text(fd, 'working_hours_start') || undefined,
		working_hours_end: text(fd, 'working_hours_end') || undefined,
		effective_from: text(fd, 'effective_from') || '1970-01-01',
		effective_to: text(fd, 'effective_to') || undefined
	});
	if (!parsed.success) return fail(400, { error: parsed.error.issues.map((i) => i.message).join('; ') });
	const v = parsed.data;
	const { error: rpcErr } = await ctx.supabase.rpc('upsert_academic_calendar_working_day', {
		p_payload: { ...v, effective_from: v.effective_from === '1970-01-01' ? null : v.effective_from }
	});
	if (rpcErr) return rpcFail(rpcErr);
	redirect(303, `${ctx.basePath}/holidays?success=working-day`);
}

// ---------------------------------------------------------------------------
// Categories, settings, reminder rules
// ---------------------------------------------------------------------------

async function upsertCategory(ctx: CalendarContext, fd: FormData) {
	const parsed = calendarCategorySchema.safeParse({
		university_id: ctx.university.id,
		college_id: text(fd, 'college_id') || (!ctx.isAdmin ? ctx.collegeId ?? undefined : undefined),
		category_name: text(fd, 'category_name'),
		category_code: text(fd, 'category_code'),
		description: text(fd, 'description') || undefined,
		category_type: text(fd, 'category_type') || 'academic',
		color_code: text(fd, 'color_code') || '#2563eb',
		icon: text(fd, 'icon') || undefined,
		is_active: fd.get('is_active') !== 'off'
	});
	if (!parsed.success) return fail(400, { error: parsed.error.issues.map((i) => i.message).join('; ') });
	const { error: rpcErr } = await ctx.supabase.rpc('upsert_academic_calendar_category', {
		p_payload: { id: text(fd, 'id') || null, ...parsed.data, category_code: parsed.data.category_code.toUpperCase() }
	});
	if (rpcErr) return rpcFail(rpcErr);
	redirect(303, `${ctx.basePath}/settings?success=category`);
}

async function upsertSetting(ctx: CalendarContext, fd: FormData) {
	const key = text(fd, 'setting_key');
	const raw = text(fd, 'setting_value');
	let value: unknown;
	try {
		value = JSON.parse(raw);
	} catch {
		value = raw;
	}
	const numericKeys = ['week_start_day', 'max_reminder_retries', 'recurrence_max_occurrences', 'recurrence_window_days', 'reminder_scheduling_window_days'];
	if (numericKeys.includes(key) && typeof value === 'string') value = Number(value);
	const { error: rpcErr } = await ctx.supabase.rpc('upsert_academic_calendar_setting', {
		p_payload: {
			university_id: ctx.university.id,
			college_id: text(fd, 'college_id') || null,
			setting_key: key,
			setting_value: value,
			is_active: true
		}
	});
	if (rpcErr) return rpcFail(rpcErr);
	redirect(303, `${ctx.basePath}/settings?success=setting`);
}

async function upsertRule(ctx: CalendarContext, fd: FormData) {
	const parsed = calendarReminderRuleSchema.safeParse({
		university_id: ctx.university.id,
		college_id: text(fd, 'college_id') || undefined,
		category_id: text(fd, 'category_id') || undefined,
		reminder_name: text(fd, 'reminder_name'),
		trigger_type: text(fd, 'trigger_type'),
		days_before: text(fd, 'days_before') ? Number(text(fd, 'days_before')) : undefined,
		hours_before: text(fd, 'hours_before') ? Number(text(fd, 'hours_before')) : undefined,
		reminder_channel: text(fd, 'reminder_channel') || 'in_app',
		target_roles: multi(fd, 'target_roles'),
		is_active: fd.get('is_active') !== 'off'
	});
	if (!parsed.success) return fail(400, { error: parsed.error.issues.map((i) => i.message).join('; ') });
	const config: Record<string, unknown> = {};
	if (text(fd, 'time_of_day')) config.time_of_day = text(fd, 'time_of_day');
	if (text(fd, 'repeat_every_days')) config.repeat_every_days = Number(text(fd, 'repeat_every_days'));
	const { error: rpcErr } = await ctx.supabase.rpc('upsert_academic_calendar_reminder_rule', {
		p_payload: { id: text(fd, 'id') || null, ...parsed.data, trigger_config: config }
	});
	if (rpcErr) return rpcFail(rpcErr);
	redirect(303, `${ctx.basePath}/reminders?success=rule`);
}

export async function loadReminderRules(ctx: CalendarContext): Promise<any[]> {
	const { data } = await ctx.supabase
		.from('academic_calendar_reminder_rules')
		.select('*')
		.eq('university_id', ctx.university.id)
		.order('created_at', { ascending: true });
	return data ?? [];
}

// ---------------------------------------------------------------------------
// Reminders: dashboard data + actions
// ---------------------------------------------------------------------------

export async function loadMyReminders(ctx: CalendarContext, limit = 300): Promise<any[]> {
	let q = ctx.supabase
		.from('academic_calendar_reminders')
		.select('*, event:academic_calendar_events(id, event_title, start_date, end_date, event_status, visibility)')
		.eq('university_id', ctx.university.id)
		.order('scheduled_at', { ascending: true })
		.limit(limit);
	if (!ctx.isAdmin && ctx.role !== 'principal') q = q.eq('recipient_id', ctx.user.id);
	else if (ctx.role === 'principal' && ctx.collegeId) q = q.eq('college_id', ctx.collegeId);
	const { data, error: err } = await q;
	if (err) throw error(500, friendlyRpcError(err.message));
	return data ?? [];
}

export function groupReminders(reminders: any[], now = new Date()) {
	const today = toDateOnly(now);
	const isFuture = (r: any) => ['scheduled', 'pending_retry'].includes(r.reminder_status);
	return {
		today: reminders.filter((r) => isFuture(r) && r.scheduled_at.slice(0, 10) === today),
		upcoming: reminders.filter((r) => isFuture(r) && r.scheduled_at > now.toISOString()),
		dueToday: reminders.filter((r) => isFuture(r) && r.scheduled_at.slice(0, 10) <= today),
		overdue: reminders.filter((r) => isFuture(r) && r.scheduled_at <= now.toISOString()),
		pendingAcknowledgement: reminders.filter((r) => ['sent', 'read'].includes(r.reminder_status)),
		failed: reminders.filter((r) => ['failed', 'pending_retry'].includes(r.reminder_status) && (r.retry_count ?? 0) > 0),
		completed: reminders.filter((r) => ['sent', 'read', 'acknowledged'].includes(r.reminder_status) || r.sent_at)
	};
}

async function actReminder(ctx: CalendarContext, fd: FormData) {
	const { error: rpcErr } = await ctx.supabase.rpc('act_academic_calendar_reminder', {
		p_payload: {
			reminder_id: text(fd, 'reminder_id'),
			action: text(fd, 'action'),
			hours: text(fd, 'hours') ? Number(text(fd, 'hours')) : 24
		}
	});
	if (rpcErr) return rpcFail(rpcErr);
	redirect(303, `${ctx.basePath.replace('/academic-calendar', '')}/reminders?success=reminder`);
}

async function createPersonalReminder(ctx: CalendarContext, fd: FormData) {
	const { error: rpcErr } = await ctx.supabase.rpc('create_personal_calendar_reminder', {
		p_payload: {
			university_id: ctx.university.id,
			college_id: ctx.collegeId,
			reminder_title: text(fd, 'reminder_title'),
			reminder_message: text(fd, 'reminder_message') || null,
			scheduled_at: new Date(text(fd, 'scheduled_at')).toISOString()
		}
	});
	if (rpcErr) return rpcFail(rpcErr);
	redirect(303, `${ctx.basePath.replace('/academic-calendar', '')}/reminders?success=personal`);
}

async function scheduleSource(ctx: CalendarContext, fd: FormData) {
	const { error: rpcErr } = await ctx.supabase.rpc('schedule_calendar_source_reminders', {
		p_payload: { source_type: text(fd, 'source_type'), source_id: text(fd, 'source_id') }
	});
	if (rpcErr) return rpcFail(rpcErr);
	redirect(303, `${ctx.basePath.replace('/academic-calendar', '')}/reminders?success=scheduled`);
}

export async function handleCalendarAction(
	ctx: CalendarContext,
	name: string,
	fd: FormData
) {
	switch (name) {
		case 'createEvent':
			return createEvent(ctx, fd);
		case 'updateEvent':
			return updateEvent(ctx, fd);
		case 'cancelEvent':
			return cancelEvent(ctx, fd);
		case 'approveEvent':
			return approveEvent(ctx, fd);
		case 'recurrenceEdit':
			return recurrenceEdit(ctx, fd);
		case 'deleteAttachment':
			return deleteAttachment(ctx, fd);
		case 'upsertHoliday':
			return upsertHoliday(ctx, fd);
		case 'approveHoliday':
			return approveHoliday(ctx, fd);
		case 'importHolidays':
			return importHolidays(ctx, fd);
		case 'holidayImportPreview': {
			const file = fd.get('file');
			let csvText = '';
			if (file instanceof File && file.size > 0) csvText = await file.text();
			else csvText = text(fd, 'csv_text');
			if (!csvText.trim()) return fail(400, { error: 'Choose a CSV file or paste CSV content.' });
			const rows = await previewHolidayImport(ctx, csvText, ctx.collegeId);
			return { previewRows: rows };
		}
		case 'rescheduleReminders': {
			const { error: rpcErr } = await ctx.supabase.rpc('cal_schedule_event_reminders', {
				p_event_id: text(fd, 'id')
			});
			if (rpcErr) return rpcFail(rpcErr);
			redirect(303, `${ctx.basePath}/events/${text(fd, 'id')}?success=rescheduled`);
		}
		case 'upsertWorkingDay':
			return upsertWorkingDay(ctx, fd);
		case 'upsertCategory':
			return upsertCategory(ctx, fd);
		case 'upsertSetting':
			return upsertSetting(ctx, fd);
		case 'upsertRule':
			return upsertRule(ctx, fd);
		case 'reminderAct':
			return actReminder(ctx, fd);
		case 'personalReminder':
			return createPersonalReminder(ctx, fd);
		case 'scheduleSource':
			return scheduleSource(ctx, fd);
		default:
			return fail(400, { error: `Unknown action ${name}` });
	}
}

// ---------------------------------------------------------------------------
// Integrations (Phases 7, 8, 11, 12, 13, 14) — read-only, references only
// ---------------------------------------------------------------------------

export type IntegrationItem = {
	kind: 'assignment' | 'lesson_plan' | 'attendance' | 'leave' | 'proxy' | 'timetable';
	label: string;
	detail: string;
	date: string;
	endDate?: string;
	sourceType: string;
	sourceId: string | null;
	href: string | null;
};

function inRange(d: string, from: string, to: string): boolean {
	return d >= from && d <= to;
}

export async function loadCalendarIntegrations(
	ctx: CalendarContext,
	from: string,
	to: string
): Promise<IntegrationItem[]> {
	const items: IntegrationItem[] = [];
	const uni = ctx.university.id;

	// Assignment deadlines (Phase 11): my recipient assignments (faculty),
	// scoped pending ones for managers.
	{
		let q = ctx.supabase
			.from('assignment_recipients')
			.select('id, current_due_at, assignment:faculty_assignments(id, title, due_at, status, college_id, department_id)')
			.eq('university_id', uni)
			.gte('current_due_at', `${from}T00:00:00Z`)
			.lte('current_due_at', `${to}T23:59:59Z`)
			.order('current_due_at')
			.limit(100);
		if (ctx.role === 'faculty') q = q.eq('recipient_user_id', ctx.user.id);
		else if (ctx.role === 'hod' && ctx.departmentId) q = q.eq('assignment.department_id', ctx.departmentId);
		else if (ctx.role === 'student') q = q.eq('recipient_user_id', '__none__');
		const { data } = await q;
		for (const r of (data ?? []) as any[]) {
			const a = r.assignment;
			if (!a) continue;
			items.push({
				kind: 'assignment',
				label: a.title,
				detail: `Assignment deadline · ${a.status ?? ''}`,
				date: (r.current_due_at ?? a.due_at ?? '').slice(0, 10),
				sourceType: 'assignment',
				sourceId: a.id,
				href: ctx.role === 'faculty' ? '/faculty/assignments' : null
			});
		}
	}

	// Lesson plan sessions (Phase 14): planned sessions in range.
	{
		let q = ctx.supabase
			.from('lesson_plan_sessions')
			.select('id, planned_date, session_status, lesson_plan_id, lesson:lesson_plans(title)')
			.eq('university_id', uni)
			.gte('planned_date', from)
			.lte('planned_date', to)
			.order('planned_date')
			.limit(100);
		if (ctx.role === 'faculty') {
			const { data: fp } = await ctx.supabase.from('faculty_profiles').select('id').eq('profile_id', ctx.user.id).maybeSingle();
			if (fp) q = q.or(`assigned_faculty_id.eq.${fp.id},original_faculty_id.eq.${fp.id}`);
			else q = q.eq('id', '00000000-0000-0000-0000-000000000000');
		} else if (ctx.role === 'hod' && ctx.departmentId) q = q.eq('lesson.department_id', ctx.departmentId);
		else if (ctx.role === 'principal' && ctx.collegeId) q = q.eq('college_id', ctx.collegeId);
		else if (ctx.role === 'student') q = q.eq('id', '00000000-0000-0000-0000-000000000000');
		const { data } = await q;
		for (const s of (data ?? []) as any[]) {
			items.push({
				kind: 'lesson_plan',
				label: s.lesson?.title ?? 'Lesson plan session',
				detail: `Planned session · ${s.session_status ?? ''}`,
				date: s.planned_date,
				sourceType: 'lesson_plan_session',
				sourceId: s.id,
				href: ctx.role === 'faculty' ? '/faculty/lesson-plans' : null
			});
		}
	}

	// Attendance (Phase 8): my unsubmitted sessions due in range.
	if (ctx.role === 'faculty') {
		const { data } = await ctx.supabase
			.from('attendance_sessions')
			.select('id, attendance_date, session_status, faculty_id')
			.eq('university_id', uni)
			.gte('attendance_date', from)
			.lte('attendance_date', to)
			.order('attendance_date')
			.limit(50);
		for (const s of data ?? []) {
			if (['submitted', 'locked', 'finalized'].includes(s.session_status ?? '')) continue;
			items.push({
				kind: 'attendance',
				label: 'Attendance submission due',
				detail: `Session attendance · ${s.session_status ?? 'pending'}`,
				date: s.attendance_date,
				sourceType: 'attendance',
				sourceId: s.id,
				href: '/faculty/lesson-plans'
			});
		}
	}

	// Leave (Phase 12): approved leave only; privacy-scoped (no reason/documents).
	if (ctx.role !== 'student') {
		let q = ctx.supabase
			.from('leave_applications')
			.select('id, from_date, to_date, department_id, faculty_id')
			.eq('university_id', uni)
			.eq('status', 'approved')
			.lte('from_date', to)
			.gte('to_date', from)
			.order('from_date')
			.limit(100);
		if (ctx.role === 'faculty') q = q.eq('department_id', ctx.departmentId ?? '__none__');
		else if (ctx.role === 'principal' && ctx.collegeId) q = q.eq('college_id', ctx.collegeId);
		else if (ctx.role === 'hod' && ctx.departmentId) q = q.eq('department_id', ctx.departmentId);
		const { data } = await q;
		const lrows = (data ?? []) as any[];
		const facultyNames = new Map<string, string>();
		const fids = [...new Set(lrows.map((r) => r.faculty_id).filter(Boolean))];
		if (fids.length) {
			const { data: fps } = await ctx.supabase.from('faculty_profiles').select('id, full_name').in('id', fids);
			for (const f of fps ?? []) facultyNames.set(f.id, f.full_name ?? 'Faculty');
		}
		for (const l of lrows) {
			items.push({
				kind: 'leave',
				label: `On leave: ${facultyNames.get(l.faculty_id) ?? 'Faculty'}`,
				detail: 'Approved faculty leave (details restricted)',
				date: l.from_date,
				endDate: l.to_date,
				sourceType: 'leave',
				sourceId: l.id,
				href: null
			});
		}
	}

	// Proxy (Phase 13): requirements for managers; my confirmed proxies for faculty.
	if (ctx.role !== 'student') {
		let q = ctx.supabase
			.from('proxy_requirements')
			.select('id, proxy_date, requirement_status, college_id, department_id')
			.eq('university_id', uni)
			.gte('proxy_date', from)
			.lte('proxy_date', to)
			.order('proxy_date')
			.limit(100);
		if (ctx.role === 'principal' && ctx.collegeId) q = q.eq('college_id', ctx.collegeId);
		else if (ctx.role === 'hod' && ctx.departmentId) q = q.eq('department_id', ctx.departmentId);
		else if (ctx.role === 'faculty') {
			// Faculty see only their own allocations below.
			q = q.eq('id', '00000000-0000-0000-0000-000000000000');
		}
		const { data } = await q;
		for (const p of data ?? []) {
			items.push({
				kind: 'proxy',
				label: 'Proxy requirement',
				detail: `Proxy · ${p.requirement_status ?? ''}`,
				date: p.proxy_date,
				sourceType: 'proxy',
				sourceId: p.id,
				href: null
			});
		}
	}
	if (ctx.role === 'faculty') {
		const { data: fp } = await ctx.supabase.from('faculty_profiles').select('id').eq('profile_id', ctx.user.id).maybeSingle();
		if (fp) {
			const { data } = await ctx.supabase
				.from('proxy_allocations')
				.select('id, proxy_requirement_id, status, requirement:proxy_requirements(proxy_date)')
				.eq('university_id', uni)
				.eq('proxy_faculty_id', fp.id)
				.in('status', ['approved', 'confirmed', 'completed'])
				.limit(50);
			for (const a of (data ?? []) as any[]) {
				const d = a.requirement?.proxy_date;
				if (d && inRange(d, from, to)) {
					items.push({
						kind: 'proxy',
						label: 'My proxy lecture',
						detail: `Confirmed proxy · ${a.status}`,
						date: d,
						sourceType: 'proxy',
						sourceId: a.proxy_requirement_id,
						href: null
					});
				}
			}
		}
	}

	// Timetable (Phase 7): my entries expanded over the range (faculty only).
	if (ctx.role === 'faculty') {
		const { data: fp } = await ctx.supabase.from('faculty_profiles').select('id').eq('profile_id', ctx.user.id).maybeSingle();
		if (fp) {
			const { data: entries } = await ctx.supabase
				.from('timetable_entries')
				.select('id, day_id, start_time, end_time, subject_id, working_day:working_days(day_code)')
				.eq('university_id', uni)
				.eq('faculty_id', fp.id)
				.limit(100);
			const dayMap: Record<string, number> = { MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6, SUN: 0, MONDAY: 1, TUESDAY: 2, WEDNESDAY: 3, THURSDAY: 4, FRIDAY: 5, SATURDAY: 6, SUNDAY: 0 };
			let cursor = parseDateOnly(from);
			const end = parseDateOnly(to);
			while (cursor <= end) {
				const ds = toDateOnly(cursor);
				const dow = cursor.getUTCDay();
				for (const e of entries ?? []) {
					const code = ((e as any).working_day?.day_code ?? '').toUpperCase();
					if (dayMap[code] === dow) {
						items.push({
							kind: 'timetable',
							label: 'Scheduled lecture',
							detail: `${e.start_time ?? ''}–${e.end_time ?? ''}`,
							date: ds,
							sourceType: 'timetable',
							sourceId: e.id,
							href: null
						});
					}
				}
				cursor = new Date(cursor.getTime() + 86400000);
			}
		}
	}

	return items
		.filter((i) => i.date && inRange(i.date, from, to))
		.sort((a, b) => a.date.localeCompare(b.date));
}

// ---------------------------------------------------------------------------
// Reports (shared rows for CSV / Excel / PDF / print)
// ---------------------------------------------------------------------------

export const CALENDAR_REPORT_KEYS = [
	'university-calendar',
	'college-calendar',
	'department-calendar',
	'annual-holidays',
	'college-holidays',
	'examination-calendar',
	'upcoming-events',
	'event-approvals',
	'pending-approvals',
	'reminder-delivery',
	'failed-reminders',
	'assignment-deadlines',
	'lesson-plan-deadlines',
	'faculty-meetings',
	'leave-calendar',
	'proxy-calendar',
	'working-days',
	'year-summary'
] as const;
export type CalendarReportKey = (typeof CALENDAR_REPORT_KEYS)[number];

export type CalendarReportFilters = CalendarFilters & { date_from?: string; date_to?: string };

export async function loadCalendarReportRows(
	ctx: CalendarContext,
	report: CalendarReportKey,
	filters: CalendarReportFilters
): Promise<Array<Record<string, unknown>>> {
	const from = filters.date_from || `${new Date().getUTCFullYear()}-01-01`;
	const to = filters.date_to || `${new Date().getUTCFullYear()}-12-31`;

	if (report === 'annual-holidays' || report === 'college-holidays') {
		const holidays = await loadHolidays(ctx, from, to);
		return holidays
			.filter((h) => !filters.college_id || h.college_id === filters.college_id)
			.map((h) => ({
				'Holiday': h.holiday_name,
				'Type': h.holiday_type,
				'College ID': h.college_id ?? 'University-wide',
				'Start': h.start_date,
				'End': h.end_date,
				'Optional': h.is_optional ? 'Yes' : 'No',
				'Working day override': h.is_working_day_override ? 'Yes' : 'No',
				'Published': h.is_published ? 'Yes' : 'No',
				'Approval': h.approval_status
			}));
	}

	if (report === 'working-days') {
		const [holidays, rules] = await Promise.all([loadHolidays(ctx, from, to), loadWorkingDayRules(ctx)]);
		const settings = await loadCalendarSettings(ctx);
		const rows: Array<Record<string, unknown>> = [];
		let cursor = parseDateOnly(from);
		const end = parseDateOnly(to);
		while (cursor <= end) {
			const ds = toDateOnly(cursor);
			const working = isWorkingDayPure({
				date: ds,
				collegeId: filters.college_id ?? ctx.collegeId,
				holidays,
				rules,
				weeklyOffDays: settingNumberArray(settings, 'weekly_off_days', [0])
			});
			rows.push({ Date: ds, Day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][cursor.getUTCDay()], 'Working day': working ? 'Yes' : 'No' });
			cursor = new Date(cursor.getTime() + 86400000);
		}
		return rows;
	}

	if (report === 'reminder-delivery' || report === 'failed-reminders') {
		if (!ctx.isAdmin && ctx.role !== 'principal') throw error(403, 'Reminder delivery reports are for administrators.');
		const reminders = await loadMyReminders(ctx, 1000);
		return reminders
			.filter((r) => report === 'reminder-delivery' || ['failed', 'pending_retry'].includes(r.reminder_status))
			.map((r) => ({
				'Reminder': r.reminder_title,
				'Source': r.source_type,
				'Channel': r.channel,
				'Status': r.reminder_status,
				'Scheduled': r.scheduled_at,
				'Sent at': r.sent_at ?? '',
				'Retries': r.retry_count,
				'Failure': r.failure_reason ?? ''
			}));
	}

	if (['assignment-deadlines', 'lesson-plan-deadlines', 'leave-calendar', 'proxy-calendar'].includes(report)) {
		const items = await loadCalendarIntegrations(ctx, from, to);
		const kindMap: Record<string, string> = {
			'assignment-deadlines': 'assignment',
			'lesson-plan-deadlines': 'lesson_plan',
			'leave-calendar': 'leave',
			'proxy-calendar': 'proxy'
		};
		return items
			.filter((i) => i.kind === kindMap[report])
			.map((i) => ({ Date: i.date, 'End date': i.endDate ?? '', Item: i.label, Detail: i.detail }));
	}

	// Event-based reports.
	const rows = await loadCalendarEventRows(ctx, from, to);
	const options = await loadCalendarOptions(ctx);
	const catById = new Map(options.categories.map((c) => [c.id, c]));
	const filtered = applyEventFilters(rows, filters);
	const examCodes = new Set(['INTERNAL_EXAMINATION', 'EXTERNAL_EXAMINATION', 'PRACTICAL_EXAMINATION', 'VIVA']);
	let selected = filtered;
	if (report === 'examination-calendar') selected = filtered.filter((r) => examCodes.has(catById.get(r.category_id ?? '')?.category_code ?? ''));
	if (report === 'faculty-meetings') selected = filtered.filter((r) => catById.get(r.category_id ?? '')?.category_code === 'FACULTY_MEETING');
	if (report === 'upcoming-events') selected = filtered.filter((r) => r.start_date >= toDateOnly(new Date()) && r.event_status === 'published');
	if (report === 'event-approvals') selected = filtered.filter((r) => r.approval_status !== 'not_required');
	if (report === 'pending-approvals') selected = filtered.filter((r) => r.approval_status === 'pending');

	if (report === 'year-summary') {
		const byCategory = new Map<string, number>();
		for (const r of selected) {
			const name = catById.get(r.category_id ?? '')?.category_name ?? 'Other';
			byCategory.set(name, (byCategory.get(name) ?? 0) + 1);
		}
		const byStatus = new Map<string, number>();
		for (const r of selected) byStatus.set(r.event_status ?? 'unknown', (byStatus.get(r.event_status ?? 'unknown') ?? 0) + 1);
		return [
			...[...byCategory.entries()].map(([k, v]) => ({ Dimension: 'Category', Value: k, Count: v })),
			...[...byStatus.entries()].map(([k, v]) => ({ Dimension: 'Status', Value: k, Count: v }))
		];
	}

	return selected.map((r) => ({
		'Event': r.event_title,
		'Category': catById.get(r.category_id ?? '')?.category_name ?? '',
		'Start': r.start_date,
		'End': r.end_date,
		'Time': r.is_all_day ? 'All day' : `${r.start_time ?? ''}–${r.end_time ?? ''}`,
		'Location': r.event_location ?? '',
		'Priority': r.event_priority,
		'Status': r.event_status,
		'Approval': r.approval_status,
		'Visibility': r.visibility,
		'Colleges': (r.college_ids ?? []).length ? (r.college_ids as string[]).join(', ') : 'University-wide',
		'Recurring': r.is_recurring ? 'Yes' : 'No'
	}));
}

export async function buildCalendarReportPdf(
	title: string,
	rows: Array<Record<string, unknown>>,
	headers: string[]
): Promise<Buffer> {
	const PDFDocument = (await import('pdfkit')).default;
	return new Promise((resolve, reject) => {
		const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36 });
		const chunks: Buffer[] = [];
		doc.on('data', (c: Buffer) => chunks.push(c));
		doc.on('end', () => resolve(Buffer.concat(chunks)));
		doc.on('error', reject);
		doc.fontSize(16).text(title, { align: 'left' });
		doc.fontSize(9).text(`Generated ${new Date().toISOString()}`);
		doc.moveDown();
		if (!rows.length) doc.text('No rows.');
		const colW = Math.min(150, (doc.page.width - 72) / Math.max(headers.length, 1));
		const drawRow = (cells: string[], bold = false) => {
			const y = doc.y;
			if (y > doc.page.height - 60) doc.addPage();
			doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
			headers.forEach((h, i) => doc.text(cells[i] ?? '', 36 + i * colW, y, { width: colW - 4, ellipsis: true }));
			const maxLines = Math.max(1, ...headers.map((_, i) => doc.heightOfString(cells[i] ?? '', { width: colW - 4 })));
			doc.y = y + maxLines + 2;
		};
		drawRow(headers, true);
		doc.moveTo(36, doc.y).lineTo(doc.page.width - 36, doc.y).stroke();
		doc.moveDown(0.3);
		for (const row of rows) drawRow(headers.map((h) => String(row[h] ?? '')));
		doc.end();
	});
}




// ---------------------------------------------------------------------------
// Shared calendar page loader (used by every role's calendar route)
// ---------------------------------------------------------------------------

export type CalendarViewMode = 'month' | 'week' | 'day' | 'agenda' | 'list' | 'year';

export function rangeForView(
	mode: CalendarViewMode,
	anchor: string,
	weekStart = 1
): { start: string; end: string } {
	const d = parseDateOnly(anchor);
	if (mode === 'week') {
		const offset = (d.getUTCDay() - weekStart + 7) % 7;
		const start = new Date(d.getTime() - offset * 86400000);
		const end = new Date(start.getTime() + 6 * 86400000);
		return { start: toDateOnly(start), end: toDateOnly(end) };
	}
	if (mode === 'day') return { start: anchor, end: anchor };
	if (mode === 'agenda') {
		const end = new Date(d.getTime() + 30 * 86400000);
		return { start: anchor, end: toDateOnly(end) };
	}
	if (mode === 'year') return { start: `${anchor.slice(0, 4)}-01-01`, end: `${anchor.slice(0, 4)}-12-31` };
	// month + list: padded month grid range
	const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
	const offset = (first.getUTCDay() - weekStart + 7) % 7;
	const start = new Date(first.getTime() - offset * 86400000);
	const end = new Date(start.getTime() + 41 * 86400000);
	return { start: toDateOnly(start), end: toDateOnly(end) };
}

export async function loadCalendarPage(ctx: CalendarContext, url: URL) {
	const settings = await loadCalendarSettings(ctx);
	const timezone = settingString(settings, 'timezone', 'Asia/Kolkata');
	const weekStart = settingNumber(settings, 'week_start_day', 1);
	const modeParam = url.searchParams.get('view');
	const mode: CalendarViewMode = (['month', 'week', 'day', 'agenda', 'list', 'year'] as string[]).includes(
		modeParam ?? ''
	)
		? (modeParam as CalendarViewMode)
		: 'month';
	const anchor = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('date') ?? '')
		? (url.searchParams.get('date') as string)
		: toDateOnly(new Date());
	const range = rangeForView(mode, anchor, weekStart);
	const filters: CalendarFilters = {
		q: sanitizeSearch(url.searchParams.get('q') ?? '') || undefined,
		category_id: url.searchParams.get('category_id') || undefined,
		college_id: url.searchParams.get('college_id') || ctx.collegeId || undefined,
		department_id: url.searchParams.get('department_id') || undefined,
		branch_id: url.searchParams.get('branch_id') || undefined,
		semester_id: url.searchParams.get('semester_id') || undefined,
		approval_status: url.searchParams.get('approval_status') || undefined,
		event_status: url.searchParams.get('event_status') || undefined,
		visibility: url.searchParams.get('visibility') || undefined
	};
	const maxOcc = settingNumber(settings, 'recurrence_max_occurrences', 500);
	const [rows, holidays, rules, options] = await Promise.all([
		loadCalendarEventRows(ctx, range.start, range.end),
		loadHolidays(ctx, range.start, range.end),
		loadWorkingDayRules(ctx),
		loadCalendarOptions(ctx)
	]);
	const catById = new Map(options.categories.map((c) => [c.id, c]));
	const filtered = applyEventFilters(rows, filters).map((r) => ({
		...r,
		category_color: catById.get(r.category_id ?? '')?.color_code ?? null,
		category_name: catById.get(r.category_id ?? '')?.category_name ?? ''
	}));
	const occurrences = expandCalendarEvents(filtered, range.start, range.end, maxOcc);
	const integrations = await loadCalendarIntegrations(ctx, range.start, range.end);
	const anchorDate = parseDateOnly(anchor);
	const workingByDate = workingStatusForMonth(
		ctx,
		settings,
		holidays,
		rules,
		anchorDate.getUTCFullYear(),
		anchorDate.getUTCMonth()
	);
	let pendingApprovals: any[] = [];
	if (ctx.canManage) {
		const pending = await loadCalendarEventRows(ctx, toDateOnly(new Date()), '2099-12-31');
		pendingApprovals = pending.filter((r) => r.approval_status === 'pending').slice(0, 20);
	}
	return {
		mode,
		anchor,
		range,
		occurrences: occurrences.map((o) => ({
			eventId: o.event.id,
			title: o.event.event_title,
			startDate: o.startDate,
			endDate: o.endDate,
			occurrenceDate: o.occurrenceDate,
			isAllDay: Boolean(o.event.is_all_day),
			startTime: o.event.start_time,
			endTime: o.event.end_time,
			location: o.event.event_location,
			status: o.event.event_status,
			approval: o.event.approval_status,
			visibility: o.event.visibility,
			priority: o.event.event_priority,
			categoryName: (o.event as any).category_name ?? '',
			categoryColor: o.categoryColor ?? '#2563eb',
			isRecurring: Boolean(o.event.is_recurring),
			isException: o.isException
		})),
		holidays: holidays.map((h) => ({
			id: h.id,
			name: h.holiday_name,
			type: h.holiday_type,
			start: h.start_date,
			end: h.end_date,
			isWorkingOverride: h.is_working_day_override,
			isOptional: h.is_optional,
			approval: h.approval_status
		})),
		workingByDate,
		integrations,
		pendingApprovals,
		filters,
		options,
		settings,
		timezone,
		weekStart,
		basePath: ctx.basePath,
		role: ctx.role,
		successMessage: url.searchParams.get('success') ?? ''
	};
}
