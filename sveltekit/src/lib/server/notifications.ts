import { error, fail, redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { loadPortalContext, type PortalContext } from './admin';
import { toCsv, toExcelHtml } from './assignments';
import { parsePageParams, validateSmsMessage, normalizeMobile, isValidEmail, escapeHtml, isInQuietHours, quietHoursEnd } from '../shared/notification-utils';
import {
	announcementSchema,
	conversationCreateSchema,
	messageSendSchema,
	notificationCategorySchema,
	notificationPreferenceSchema,
	notificationTemplateSchema,
	targetSpecSchema,
	type TargetSpec
} from '../shared/notification-schemas';

export { toCsv, toExcelHtml };

export const NOTIF_MIGRATION_HINT =
	'This module needs migration 202612120027_phase16_notifications_communications.sql. Apply it in the Supabase SQL Editor, then reload.';
export const NOTIF_BUCKET = 'notification-attachments';
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const ATTACHMENT_EXTENSIONS = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'jpg', 'jpeg', 'png', 'txt', 'csv', 'zip'];
export const NOTIF_CHANNELS = ['in_app', 'email', 'sms', 'push'] as const;

export type NotifContext = PortalContext & {
	collegeId: string | null;
	departmentId: string | null;
	roleBase: string;
	isAdmin: boolean;
	isManager: boolean;
	canAnnounce: boolean;
	student: { collegeId: string | null; departmentId: string | null } | null;
};

export function roleBase(role: string | null): string {
	if (role === 'university_admin') return '/admin';
	if (role === 'principal') return '/principal';
	if (role === 'hod') return '/hod';
	if (role === 'faculty') return '/faculty';
	return '/student';
}

export function announcementBasePath(role: string | null): string {
	return roleBase(role) + '/announcements';
}

function friendlyRpcError(message: string): string {
	if (/does not exist|schema cache|could not find the function|42P01|42703/i.test(message)) return NOTIF_MIGRATION_HINT;
	return message;
}

function rpcFail(err: { message: string }) {
	return fail(400, { error: friendlyRpcError(err.message) });
}

export async function notifContext(
	event: RequestEvent,
	allowedRoles?: string[]
): Promise<NotifContext> {
	const base = await loadPortalContext(event);
	if (allowedRoles && (!base.role || !allowedRoles.includes(base.role))) redirect(303, '/unauthorized');
	const selected = base.roleAssignments.find((a) => a.id === base.selectedRoleId);
	const ctx: NotifContext = {
		...base,
		collegeId: selected?.college_id ?? null,
		departmentId: selected?.department_id ?? null,
		roleBase: roleBase(base.role),
		isAdmin: base.role === 'university_admin',
		isManager: ['university_admin', 'principal', 'hod'].includes(base.role ?? ''),
		canAnnounce: ['university_admin', 'principal', 'hod'].includes(base.role ?? ''),
		student: null
	};
	if (base.role === 'student') {
		const { data } = await ctx.supabase
			.from('students')
			.select('college_id, department_id')
			.eq('profile_id', ctx.user.id)
			.eq('university_id', ctx.university.id)
			.eq('is_active', true)
			.maybeSingle();
		ctx.student = data ? { collegeId: data.college_id, departmentId: data.department_id } : null;
	}
	return ctx;
}

export function scopeFilters(ctx: NotifContext): { collegeId: string | null; departmentId: string | null } {
	return {
		collegeId: ctx.isAdmin ? null : (ctx.collegeId ?? ctx.student?.collegeId ?? null),
		departmentId:
			ctx.role === 'hod' || ctx.role === 'faculty' || ctx.role === 'student'
				? (ctx.departmentId ?? ctx.student?.departmentId ?? null)
				: null
	};
}

async function loadCategories(ctx: NotifContext) {
	const { data, error: err } = await ctx.supabase
		.from('notification_categories')
		.select('id, category_name, category_code, color_code, icon, is_active, is_system_default')
		.eq('university_id', ctx.university.id)
		.order('category_name');
	if (err) error(503, friendlyRpcError(err.message));
	return data ?? [];
}

// ---------------------------------------------------------------------------
// Notification center + bell
// ---------------------------------------------------------------------------

export async function loadBellData(ctx: NotifContext) {
	const [unreadRes, latestRes] = await Promise.all([
		ctx.supabase
			.from('notifications')
			.select('id', { count: 'exact', head: true })
			.eq('user_id', ctx.user.id)
			.eq('is_read', false)
			.is('archived_at', null),
		ctx.supabase
			.from('notification_conversation_members')
			.select('id', { count: 'exact', head: true })
			.eq('user_id', ctx.user.id)
			.eq('is_active', true)
	]);
	const latest = await ctx.supabase
		.from('notifications')
		.select(
			'id, title, message, priority, is_read, requires_acknowledgement, acknowledged_at, action_url, created_at, event_code, category:notification_categories(category_name, category_code, color_code, icon)'
		)
		.eq('user_id', ctx.user.id)
		.is('archived_at', null)
		.order('created_at', { ascending: false })
		.limit(8);
	if (latest.error) error(503, friendlyRpcError(latest.error.message));
	const convCount = await unreadMessageCount(ctx);
	return {
		unreadCount: unreadRes.count ?? 0,
		messageUnreadCount: convCount,
		latest: latest.data ?? []
	};
}

export async function unreadMessageCount(ctx: NotifContext): Promise<number> {
	const { data: members } = await ctx.supabase
		.from('notification_conversation_members')
		.select('conversation_id, last_read_at')
		.eq('user_id', ctx.user.id)
		.eq('is_active', true);
	if (!members?.length) return 0;
	const ids = members.map((m) => m.conversation_id);
	const { data: msgs } = await ctx.supabase
		.from('notification_messages')
		.select('conversation_id, sender_id, sent_at')
		.in('conversation_id', ids)
		.neq('sender_id', ctx.user.id)
		.is('deleted_at', null)
		.order('sent_at', { ascending: false })
		.limit(500);
	if (!msgs) return 0;
	const lastRead = new Map(members.map((m) => [m.conversation_id, m.last_read_at as string | null]));
	return msgs.filter((m) => {
		const lr = lastRead.get(m.conversation_id);
		return !lr || new Date(m.sent_at).getTime() > new Date(lr).getTime();
	}).length;
}

export async function loadNotificationCenter(
	ctx: NotifContext,
	url: URL,
	view: 'all' | 'unread' | 'archived'
) {
	const { page, limit, offset } = parsePageParams(url);
	const q = url.searchParams.get('q')?.trim() ?? '';
	const categoryId = url.searchParams.get('category_id') ?? '';
	const priority = url.searchParams.get('priority') ?? '';
	const from = url.searchParams.get('from') ?? '';
	const to = url.searchParams.get('to') ?? '';

	let query = ctx.supabase
		.from('notifications')
		.select(
			'id, title, message, priority, is_read, read_at, requires_acknowledgement, acknowledged_at, action_url, source_module, event_code, expires_at, announcement_id, created_at, category:notification_categories(category_name, category_code, color_code, icon)',
			{ count: 'exact' }
		)
		.eq('user_id', ctx.user.id);
	if (view === 'unread') query = query.eq('is_read', false).is('archived_at', null);
	else if (view === 'archived') query = query.not('archived_at', 'is', null);
	else query = query.is('archived_at', null);
	if (categoryId) query = query.eq('category_id', categoryId);
	if (priority) query = query.eq('priority', priority);
	if (from) query = query.gte('created_at', `${from}T00:00:00Z`);
	if (to) query = query.lte('created_at', `${to}T23:59:59Z`);
	if (q) query = query.or(`title.ilike.%${q.replaceAll(/[%,()]/g, ' ')}%,message.ilike.%${q.replaceAll(/[%,()]/g, ' ')}%`);
	const { data, count, error: err } = await query
		.order('created_at', { ascending: false })
		.range(offset, offset + limit - 1);
	if (err) error(503, friendlyRpcError(err.message));

	const categories = await loadCategories(ctx);
	return {
		view,
		rows: data ?? [],
		total: count ?? 0,
		page,
		limit,
		filters: { q, category_id: categoryId, priority, from, to },
		categories,
		role: ctx.role,
		roleBase: ctx.roleBase
	};
}

export async function handleNotificationCenterAction(
	ctx: NotifContext,
	name: string,
	form: FormData
) {
	const id = String(form.get('id') ?? '');
	switch (name) {
		case 'markRead': {
			const { error: err } = await ctx.supabase.rpc('notif_mark_read', { p_notification_id: id });
			if (err) return rpcFail(err);
			return { success: 'Notification marked as read' };
		}
		case 'markAllRead': {
			const { data, error: err } = await ctx.supabase.rpc('notif_mark_all_read');
			if (err) return rpcFail(err);
			return { success: `${data ?? 0} notifications marked as read` };
		}
		case 'acknowledge': {
			const { data, error: err } = await ctx.supabase.rpc('notif_acknowledge', { p_notification_id: id });
			if (err) return rpcFail(err);
			if (!data) return fail(400, { error: 'This notification does not require acknowledgement (or was already acknowledged).' });
			return { success: 'Acknowledgement recorded' };
		}
		case 'archive': {
			const { error: err } = await ctx.supabase.rpc('notif_archive_notification', { p_notification_id: id });
			if (err) return rpcFail(err);
			return { success: 'Notification archived' };
		}
		case 'clearExpired': {
			const { data, error: err } = await ctx.supabase.rpc('notif_clear_expired');
			if (err) return rpcFail(err);
			return { success: `${data ?? 0} expired notifications archived` };
		}
		default:
			return fail(400, { error: 'Unknown action' });
	}
}

// ---------------------------------------------------------------------------
// Preferences
// ---------------------------------------------------------------------------

export async function loadPreferences(ctx: NotifContext) {
	const { data: rows, error: err } = await ctx.supabase
		.from('notification_preferences')
		.select('*')
		.eq('user_id', ctx.user.id);
	if (err) error(503, friendlyRpcError(err.message));
	const categories = await loadCategories(ctx);
	const { data: pushSubs } = await ctx.supabase
		.from('notification_push_subscriptions')
		.select('id, endpoint, is_active, expires_at, created_at')
		.eq('user_id', ctx.user.id)
		.order('created_at', { ascending: false });
	const { data: settings } = await ctx.supabase
		.from('notification_settings')
		.select('setting_key, setting_value')
		.eq('university_id', ctx.university.id)
		.is('college_id', null);
	const defaults = (settings ?? []).find((s) => s.setting_key === 'default_preferences')?.setting_value ?? {
		in_app: true,
		email: true,
		sms: false,
		push: true
	};
	return { rows: rows ?? [], categories, pushSubs: pushSubs ?? [], defaults };
}

export async function handlePreferenceAction(ctx: NotifContext, form: FormData) {
	const parsed = notificationPreferenceSchema.safeParse({
		category_id: form.get('category_id') ? String(form.get('category_id')) : null,
		in_app_enabled: form.get('in_app') === 'on',
		email_enabled: form.get('email') === 'on',
		sms_enabled: form.get('sms') === 'on',
		push_enabled: form.get('push') === 'on',
		quiet_hours_enabled: form.get('quiet_enabled') === 'on',
		quiet_hours_start: (form.get('quiet_start') as string) || null,
		quiet_hours_end: (form.get('quiet_end') as string) || null,
		timezone: String(form.get('timezone') ?? 'Asia/Kolkata'),
		language: String(form.get('language') ?? 'en')
	});
	if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid preferences' });
	const v = parsed.data;
	const { error: err } = await ctx.supabase.rpc('notif_upsert_preference', {
		p_category_id: v.category_id ?? null,
		p_in_app: v.in_app_enabled,
		p_email: v.email_enabled,
		p_sms: v.sms_enabled,
		p_push: v.push_enabled,
		p_quiet: v.quiet_hours_enabled,
		p_quiet_start: v.quiet_hours_start ?? null,
		p_quiet_end: v.quiet_hours_end ?? null,
		p_timezone: v.timezone,
		p_language: v.language
	});
	if (err) return rpcFail(err);
	return { success: 'Notification preferences saved. Mandatory institutional notifications still follow university policy.' };
}

// ---------------------------------------------------------------------------
// Announcements
// ---------------------------------------------------------------------------

async function loadAnnouncementOptions(ctx: NotifContext) {
	const scope = scopeFilters(ctx);
	let collegesQ = ctx.supabase
		.from('colleges')
		.select('id, college_name, college_code, is_active')
		.eq('university_id', ctx.university.id)
		.order('college_name');
	if (scope.collegeId) collegesQ = collegesQ.eq('id', scope.collegeId);
	let departmentsQ = ctx.supabase
		.from('departments')
		.select('id, college_id, department_name, is_active')
		.eq('university_id', ctx.university.id)
		.order('department_name');
	if (scope.collegeId) departmentsQ = departmentsQ.eq('college_id', scope.collegeId);
	if (ctx.role === 'hod' || ctx.role === 'faculty') departmentsQ = departmentsQ.eq('id', ctx.departmentId ?? '');
	const [collegesRes, departmentsRes, branchesRes, semestersRes, divisionsRes] = await Promise.all([
		collegesQ,
		departmentsQ,
		ctx.supabase
			.from('branches')
			.select('id, college_id, department_id, branch_name, is_active')
			.eq('university_id', ctx.university.id)
			.order('branch_name'),
		ctx.supabase
			.from('semesters')
			.select('id, college_id, branch_id, semester_name, is_active')
			.eq('university_id', ctx.university.id)
			.order('semester_name'),
		ctx.supabase
			.from('divisions')
			.select('id, college_id, semester_id, division_name, is_active')
			.eq('university_id', ctx.university.id)
			.order('division_name')
	]);
	let branches = branchesRes.data ?? [];
	let semesters = semestersRes.data ?? [];
	let divisions = divisionsRes.data ?? [];
	if (scope.collegeId) {
		branches = branches.filter((b) => b.college_id === scope.collegeId);
		semesters = semesters.filter((s) => s.college_id === scope.collegeId);
		divisions = divisions.filter((d) => d.college_id === scope.collegeId);
	}
	if (ctx.role === 'hod' || ctx.role === 'faculty') {
		branches = branches.filter((b) => b.department_id === ctx.departmentId);
		const branchIds = new Set(branches.map((b) => b.id));
		semesters = semesters.filter((s) => branchIds.has(s.branch_id));
		const semIds = new Set(semesters.map((s) => s.id));
		divisions = divisions.filter((d) => semIds.has(d.semester_id));
	}
	return {
		colleges: collegesRes.data ?? [],
		departments: departmentsRes.data ?? [],
		branches,
		semesters,
		divisions,
		categories: await loadCategories(ctx)
	};
}

export async function searchPeople(ctx: NotifContext, q: string, limit = 50) {
	const scope = scopeFilters(ctx);
	const { data: roles } = await ctx.supabase
		.from('user_roles')
		.select('user_id, role, college_id, department_id')
		.eq('university_id', ctx.university.id)
		.eq('is_active', true)
		.limit(1000);
	const ids = [...new Set((roles ?? []).map((r) => r.user_id))];
	if (!ids.length) return [];
	let profilesQ = ctx.supabase.from('profiles').select('id, full_name, email').in('id', ids);
	if (q.trim()) profilesQ = profilesQ.ilike('full_name', `%${q.trim().replaceAll('%', ' ')}%`);
	const { data: profiles } = await profilesQ.limit(limit);
	const byId = new Map((profiles ?? []).map((p) => [p.id, p]));
	const out: Array<Record<string, unknown>> = [];
	for (const r of roles ?? []) {
		const profile = byId.get(r.user_id);
		if (!profile) continue;
		if (scope.collegeId && r.college_id && r.college_id !== scope.collegeId) continue;
		if (ctx.role === 'hod' || ctx.role === 'faculty') {
			if (r.department_id && r.department_id !== ctx.departmentId) continue;
		}
		out.push({
			user_id: r.user_id,
			full_name: profile.full_name,
			email: profile.email,
			role: r.role,
			college_id: r.college_id,
			department_id: r.department_id
		});
	}
	return out.slice(0, limit);
}

export async function loadAnnouncements(ctx: NotifContext, url: URL) {
	const { page, limit, offset } = parsePageParams(url);
	const status = url.searchParams.get('status') ?? '';
	const q = url.searchParams.get('q')?.trim() ?? '';
	const scope = scopeFilters(ctx);
	let query = ctx.supabase
		.from('notification_announcements')
		.select(
			'id, announcement_title, priority, visibility, status, publish_at, expires_at, requires_acknowledgement, college_id, department_id, created_by, created_at, published_at, category:notification_categories(category_name, category_code)',
			{ count: 'exact' }
		)
		.eq('university_id', ctx.university.id)
		.order('created_at', { ascending: false });
	if (status) query = query.eq('status', status);
	if (q) query = query.ilike('announcement_title', `%${q.replaceAll('%', ' ')}%`);
	// RLS already restricts rows; narrow managers to their scope explicitly.
	if (ctx.isManager && scope.collegeId) query = query.or(`college_id.eq.${scope.collegeId},college_id.is.null`);
	if ((ctx.role === 'hod') && scope.departmentId)
		query = query.or(`department_id.eq.${scope.departmentId},department_id.is.null`);
	const { data, count, error: err } = await query.range(offset, offset + limit - 1);
	if (err) error(503, friendlyRpcError(err.message));
	return {
		rows: data ?? [],
		total: count ?? 0,
		page,
		limit,
		filters: { status, q },
		canCreate: ctx.canAnnounce,
		basePath: announcementBasePath(ctx.role),
		role: ctx.role
	};
}

export async function loadAnnouncementDetail(ctx: NotifContext, id: string) {
	const { data: ann, error: err } = await ctx.supabase
		.from('notification_announcements')
		.select('*, category:notification_categories(category_name, category_code, color_code)')
		.eq('id', id)
		.maybeSingle();
	if (err) error(503, friendlyRpcError(err.message));
	if (!ann) error(404, 'Announcement not found');
	const { data: attachments } = await ctx.supabase
		.from('notification_attachments')
		.select('id, file_name, storage_path, mime_type, file_size, created_at')
		.eq('announcement_id', id)
		.order('created_at');
	const signed = await Promise.all(
		(attachments ?? []).map(async (a) => ({
			...a,
			signed_url: await signAttachment(ctx, a.storage_path)
		}))
	);
	let recipients: unknown[] = [];
	let recipientSummary: Record<string, number> = {};
	let myRecipient: Record<string, unknown> | null = null;
	if (ctx.isManager || ann.created_by === ctx.user.id) {
		const { data } = await ctx.supabase
			.from('notification_announcement_recipients')
			.select('user_id, delivery_status, viewed_at, acknowledged_at, profile:profiles(full_name)')
			.eq('announcement_id', id)
			.limit(500);
		recipients = data ?? [];
		for (const r of recipients as Array<{ delivery_status: string }>) {
			recipientSummary[r.delivery_status] = (recipientSummary[r.delivery_status] ?? 0) + 1;
		}
	}
	const { data: mine } = await ctx.supabase
		.from('notification_announcement_recipients')
		.select('*')
		.eq('announcement_id', id)
		.eq('user_id', ctx.user.id)
		.maybeSingle();
	myRecipient = mine ?? null;
	return {
		announcement: ann,
		attachments: signed,
		recipients,
		recipientSummary,
		myRecipient,
		canManage:
			ann.created_by === ctx.user.id || ctx.isAdmin,
		basePath: announcementBasePath(ctx.role),
		role: ctx.role
	};
}

function formIds(form: FormData, name: string): string[] {
	return form.getAll(name).map(String).filter(Boolean);
}

function buildTargetSpec(form: FormData): TargetSpec {
	const parsed = targetSpecSchema.safeParse({
		college_ids: formIds(form, 'college_ids'),
		department_ids: formIds(form, 'department_ids'),
		branch_ids: formIds(form, 'branch_ids'),
		semester_ids: formIds(form, 'semester_ids'),
		division_ids: formIds(form, 'division_ids'),
		roles: formIds(form, 'roles'),
		user_ids: formIds(form, 'user_ids')
	});
	if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Invalid targeting');
	return parsed.data;
}

export async function validateAttachmentFile(file: File): Promise<string | null> {
	if (file.size > MAX_ATTACHMENT_BYTES) return 'Attachment exceeds the 10 MB limit';
	const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
	if (!ATTACHMENT_EXTENSIONS.includes(ext)) return `File type .${ext} is not allowed`;
	return null;
}

export async function uploadNotificationAttachment(
	ctx: NotifContext,
	file: File,
	relativeDir: string
): Promise<{ path: string; fileName: string }> {
	const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
	const path = `${ctx.university.id}/${ctx.user.id}/${relativeDir}/${Date.now()}-${safeName}`;
	const buf = Buffer.from(await file.arrayBuffer());
	const { error: err } = await ctx.supabase.storage
		.from(NOTIF_BUCKET)
		.upload(path, buf, { contentType: file.type || undefined, upsert: false });
	if (err) throw new Error(friendlyRpcError(err.message));
	return { path, fileName: file.name };
}

export async function signAttachment(
	ctx: { supabase: PortalContext['supabase'] },
	path: string
): Promise<string | null> {
	const { data, error: err } = await ctx.supabase.storage
		.from(NOTIF_BUCKET)
		.createSignedUrl(path, 3600);
	if (err) return null;
	return data.signedUrl;
}

export async function handleAnnouncementCreate(ctx: NotifContext, form: FormData) {
	if (!ctx.canAnnounce) return fail(403, { error: 'Your role cannot create announcements' });
	let target: TargetSpec;
	try {
		target = buildTargetSpec(form);
	} catch (e) {
		return fail(400, { error: e instanceof Error ? e.message : 'Invalid targeting' });
	}
	const publishAt = String(form.get('publish_at') ?? '');
	const expiresAt = String(form.get('expires_at') ?? '');
	const parsed = announcementSchema.safeParse({
		university_id: ctx.university.id,
		college_id: form.get('college_id') ? String(form.get('college_id')) : null,
		department_id: form.get('department_id') ? String(form.get('department_id')) : null,
		title: String(form.get('title') ?? ''),
		body: String(form.get('body') ?? ''),
		category_id: form.get('category_id') ? String(form.get('category_id')) : null,
		priority: String(form.get('priority') ?? 'normal'),
		visibility: String(form.get('visibility') ?? 'college'),
		target_spec: target,
		publish_at: publishAt ? new Date(publishAt).toISOString() : null,
		expires_at: expiresAt ? new Date(expiresAt).toISOString() : null,
		requires_acknowledgement: form.get('requires_acknowledgement') === 'on',
		action: String(form.get('action') ?? 'draft')
	});
	if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid announcement' });
	const v = parsed.data;
	const { data: annId, error: err } = await ctx.supabase.rpc('notif_create_announcement', {
		p_payload: {
			university_id: v.university_id,
			college_id: v.college_id ?? null,
			department_id: v.department_id ?? null,
			title: v.title,
			body: v.body,
			category_id: v.category_id ?? null,
			priority: v.priority,
			visibility: v.visibility,
			target_spec: v.target_spec,
			publish_at: v.publish_at ?? null,
			expires_at: v.expires_at ?? null,
			requires_acknowledgement: v.requires_acknowledgement,
			action: v.action
		}
	});
	if (err) return rpcFail(err);
	const file = form.get('attachment');
	if (file instanceof File && file.size > 0) {
		const validationError = await validateAttachmentFile(file);
		if (validationError) return fail(400, { error: validationError });
		try {
			const uploaded = await uploadNotificationAttachment(ctx, file, `announcements/${annId}`);
			const { error: regErr } = await ctx.supabase.rpc('notif_add_attachment', {
				p_announcement_id: annId,
				p_notification_id: null,
				p_file_name: uploaded.fileName,
				p_storage_path: uploaded.path,
				p_mime_type: file.type || null,
				p_file_size: file.size
			});
			if (regErr) return rpcFail(regErr);
		} catch (e) {
			return fail(400, { error: e instanceof Error ? e.message : 'Attachment upload failed' });
		}
	}
	return { success: `Announcement saved (${annId})` };
}

export async function handleAnnouncementTransition(ctx: NotifContext, id: string, form: FormData) {
	const action = String(form.get('announcement_action') ?? '');
	const { data, error: err } = await ctx.supabase.rpc('notif_announcement_transition', {
		p_id: id,
		p_action: action
	});
	if (err) return rpcFail(err);
	return { success: `Announcement is now ${String(data).replaceAll('_', ' ')}` };
}

export async function loadAnnouncementFormData(ctx: NotifContext, url: URL) {
	const options = await loadAnnouncementOptions(ctx);
	const q = url.searchParams.get('people_q') ?? '';
	const people = q ? await searchPeople(ctx, q) : [];
	return { options, people, peopleQuery: q, canCreate: ctx.canAnnounce };
}

export async function estimateRecipients(ctx: NotifContext, target: TargetSpec): Promise<number> {
	const { data, error: err } = await ctx.supabase.rpc('estimate_announcement_recipients', {
		p_university_id: ctx.university.id,
		p_target: target
	});
	if (err) throw new Error(friendlyRpcError(err.message));
	return Number(data ?? 0);
}

// ---------------------------------------------------------------------------
// Internal messaging
// ---------------------------------------------------------------------------

export async function loadConversations(ctx: NotifContext) {
	const { data: members, error: err } = await ctx.supabase
		.from('notification_conversation_members')
		.select('conversation_id, last_read_at, joined_at, conversation:notification_conversations(id, conversation_type, conversation_title, created_at, college_id)')
		.eq('user_id', ctx.user.id)
		.eq('is_active', true)
		.order('joined_at', { ascending: false });
	if (err) error(503, friendlyRpcError(err.message));
	const convIds = (members ?? []).map((m) => m.conversation_id);
	let lastMessages: Array<Record<string, unknown>> = [];
	if (convIds.length) {
		const { data } = await ctx.supabase
			.from('notification_messages')
			.select('id, conversation_id, sender_id, message_body, sent_at')
			.in('conversation_id', convIds)
			.is('deleted_at', null)
			.order('sent_at', { ascending: false })
			.limit(500);
		lastMessages = data ?? [];
	}
	const memberRes = convIds.length
		? await ctx.supabase
				.from('notification_conversation_members')
				.select('conversation_id, user_id')
				.in('conversation_id', convIds)
				.eq('is_active', true)
		: { data: [] as Array<{ conversation_id: string; user_id: string }> };
	const memberCounts = new Map<string, number>();
	for (const m of (memberRes.data ?? []) as Array<{ conversation_id: string }>) {
		memberCounts.set(m.conversation_id, (memberCounts.get(m.conversation_id) ?? 0) + 1);
	}
	const lastByConv = new Map<string, Record<string, unknown>>();
	for (const m of lastMessages) {
		const cid = String(m.conversation_id);
		if (!lastByConv.has(cid)) lastByConv.set(cid, m);
	}
	const unreadByConv = new Map<string, number>();
	for (const m of lastMessages) {
		if (m.sender_id === ctx.user.id) continue;
		const member = (members ?? []).find((x) => x.conversation_id === m.conversation_id);
		const lr = member?.last_read_at as string | null;
		if (!lr || new Date(String(m.sent_at)).getTime() > new Date(lr).getTime()) {
			const cid = String(m.conversation_id);
			unreadByConv.set(cid, (unreadByConv.get(cid) ?? 0) + 1);
		}
	}
	return {
		rows: (members ?? []).map((m) => ({
			...m,
			member_count: memberCounts.get(m.conversation_id) ?? 0,
			last_message: lastByConv.get(m.conversation_id) ?? null,
			unread_count: unreadByConv.get(m.conversation_id) ?? 0
		})),
		totalUnread: [...unreadByConv.values()].reduce((a, b) => a + b, 0)
	};
}

export async function loadConversation(ctx: NotifContext, conversationId: string, url: URL) {
	const { data: membership, error: memErr } = await ctx.supabase
		.from('notification_conversation_members')
		.select('id, member_role, last_read_at, is_active')
		.eq('conversation_id', conversationId)
		.eq('user_id', ctx.user.id)
		.maybeSingle();
	if (memErr) error(503, friendlyRpcError(memErr.message));
	if (!membership?.is_active) error(404, 'Conversation not found');
	const { page, limit, offset } = parsePageParams(url, 50, 100);
	const { data: conv } = await ctx.supabase
		.from('notification_conversations')
		.select('*')
		.eq('id', conversationId)
		.maybeSingle();
	const { data: messages, count } = await ctx.supabase
		.from('notification_messages')
		.select('id, sender_id, message_body, message_type, parent_message_id, sent_at, edited_at, deleted_at', { count: 'exact' })
		.eq('conversation_id', conversationId)
		.is('deleted_at', null)
		.order('sent_at', { ascending: true })
		.range(offset, offset + limit - 1);
	const msgIds = (messages ?? []).map((m) => m.id);
	const { data: attachments } = msgIds.length
		? await ctx.supabase
				.from('notification_message_attachments')
				.select('id, message_id, file_name, storage_path, mime_type, file_size')
				.in('message_id', msgIds)
		: { data: [] as Array<Record<string, unknown>> };
	const signedAttachments = await Promise.all(
		(attachments ?? []).map(async (a) => ({
			...a,
			signed_url: await signAttachment(ctx, a.storage_path as string)
		}))
	);
	const { data: members } = await ctx.supabase
		.from('notification_conversation_members')
		.select('user_id, member_role, last_read_at, profile:profiles(full_name)')
		.eq('conversation_id', conversationId)
		.eq('is_active', true);
	// Marking read happens server-side on open.
	await ctx.supabase.rpc('notif_mark_conversation_read', { p_conversation_id: conversationId });
	return {
		conversation: conv,
		messages: messages ?? [],
		total: count ?? 0,
		page,
		limit,
		attachments: signedAttachments,
		members: members ?? [],
		myUserId: ctx.user.id
	};
}

export async function handleMessageAction(ctx: NotifContext, conversationId: string, form: FormData) {
	const action = String(form.get('message_action') ?? 'send');
	if (action === 'archive') {
		const { error: err } = await ctx.supabase.rpc('notif_archive_conversation', { p_conversation_id: conversationId });
		if (err) return rpcFail(err);
		return { success: 'Conversation archived' };
	}
	const parsed = messageSendSchema.safeParse({
		body: String(form.get('body') ?? ''),
		parent_message_id: form.get('parent_message_id') ? String(form.get('parent_message_id')) : null
	});
	if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid message' });
	const file = form.get('attachment');
	let body = parsed.data.body;
	if (file instanceof File && file.size > 0) {
		const validationError = await validateAttachmentFile(file);
		if (validationError) return fail(400, { error: validationError });
		if (!body) body = 'Attachment';
	}
	const { data: msgId, error: err } = await ctx.supabase.rpc('notif_send_message', {
		p_conversation_id: conversationId,
		p_body: body,
		p_parent_message_id: parsed.data.parent_message_id ?? null
	});
	if (err) return rpcFail(err);
	if (file instanceof File && file.size > 0) {
		try {
			const uploaded = await uploadNotificationAttachment(ctx, file, `messages/${conversationId}`);
			const { error: regErr } = await ctx.supabase.rpc('notif_add_message_attachment', {
				p_message_id: msgId,
				p_file_name: uploaded.fileName,
				p_storage_path: uploaded.path,
				p_mime_type: file.type || null,
				p_file_size: file.size
			});
			if (regErr) return rpcFail(regErr);
		} catch (e) {
			return fail(400, { error: e instanceof Error ? e.message : 'Attachment upload failed' });
		}
	}
	return { success: 'Message sent' };
}

export async function handleConversationCreate(ctx: NotifContext, form: FormData) {
	const userIds = formIds(form, 'user_ids');
	const parsed = conversationCreateSchema.safeParse({
		university_id: ctx.university.id,
		title: String(form.get('title') ?? ''),
		type: String(form.get('type') ?? 'direct'),
		user_ids: userIds
	});
	if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid conversation' });
	const { data: convId, error: err } = await ctx.supabase.rpc('notif_create_conversation', {
		p_university_id: ctx.university.id,
		p_title: parsed.data.title || null,
		p_type: parsed.data.type,
		p_user_ids: parsed.data.user_ids
	});
	if (err) return rpcFail(err);
	redirect(303, `/messages/${convId}`);
}

// ---------------------------------------------------------------------------
// Admin: categories, templates, settings, delivery monitor, audit
// ---------------------------------------------------------------------------

export async function loadAdminNotifications(
	ctx: NotifContext,
	section: 'categories' | 'templates' | 'settings' | 'delivery' | 'events',
	url: URL
) {
	if (!ctx.isAdmin) redirect(303, '/unauthorized');
	const { page, limit, offset } = parsePageParams(url);
	const base: Record<string, unknown> = { section, page, limit };
	if (section === 'categories') {
		return { ...base, categories: await loadCategories(ctx) };
	}
	if (section === 'templates') {
		const channel = url.searchParams.get('channel') ?? '';
		const language = url.searchParams.get('language') ?? '';
		let q = ctx.supabase
			.from('notification_templates')
			.select('*, category:notification_categories(category_name, category_code)', { count: 'exact' })
			.eq('university_id', ctx.university.id)
			.order('event_code')
			.range(offset, offset + limit - 1);
		if (channel) q = q.eq('channel', channel);
		if (language) q = q.eq('language', language);
		const { data, count, error: err } = await q;
		if (err) error(503, friendlyRpcError(err.message));
		return {
			...base,
			templates: data ?? [],
			total: count ?? 0,
			categories: await loadCategories(ctx),
			filters: { channel, language }
		};
	}
	if (section === 'settings') {
		const { data } = await ctx.supabase
			.from('notification_settings')
			.select('*')
			.eq('university_id', ctx.university.id)
			.order('setting_key');
		const { data: eventTypes } = await ctx.supabase
			.from('notification_event_types')
			.select('*')
			.or(`university_id.is.null,university_id.eq.${ctx.university.id}`)
			.order('event_code');
		return { ...base, settings: data ?? [], eventTypes: eventTypes ?? [] };
	}
	if (section === 'events') {
		const { data, count } = await ctx.supabase
			.from('notification_events')
			.select('*, notification_recipients(count)', { count: 'exact' })
			.eq('university_id', ctx.university.id)
			.order('created_at', { ascending: false })
			.range(offset, offset + limit - 1);
		return { ...base, events: data ?? [], total: count ?? 0 };
	}
	// delivery monitor
	const status = url.searchParams.get('status') ?? '';
	const channel = url.searchParams.get('channel') ?? '';
	let q = ctx.supabase
		.from('notification_delivery_jobs')
		.select(
			'id, channel, provider, status, attempt_count, max_attempts, scheduled_at, next_retry_at, last_error, created_at, notification:notifications!notification_delivery_jobs_notification_id_fkey(title, user_id, university_id, college_id)',
			{ count: 'exact' }
		)
		.order('created_at', { ascending: false })
		.range(offset, offset + limit - 1);
	if (status) q = q.eq('status', status);
	if (channel) q = q.eq('channel', channel);
	const { data, count, error: err } = await q;
	if (err) error(503, friendlyRpcError(err.message));
	const { data: logs } = await ctx.supabase
		.from('notification_delivery_logs')
		.select('id, delivery_job_id, channel, provider, provider_message_id, delivery_status, error_message, attempt_number, attempted_at')
		.order('attempted_at', { ascending: false })
		.limit(50);
	const { data: audit } = await ctx.supabase
		.from('notification_audit_logs')
		.select('*')
		.eq('university_id', ctx.university.id)
		.order('performed_at', { ascending: false })
		.limit(50);
	return { ...base, jobs: data ?? [], total: count ?? 0, logs: logs ?? [], audit: audit ?? [], filters: { status, channel } };
}

export async function handleAdminCategoryAction(ctx: NotifContext, form: FormData) {
	const action = String(form.get('category_action') ?? 'create');
	const id = String(form.get('id') ?? '');
	if (action === 'toggle') {
		const { data: row } = await ctx.supabase
			.from('notification_categories')
			.select('is_active')
			.eq('id', id)
			.maybeSingle();
		const { error: err } = await ctx.supabase
			.from('notification_categories')
			.update({ is_active: !(row?.is_active ?? false) })
			.eq('id', id);
		if (err) return fail(400, { error: friendlyRpcError(err.message) });
		return { success: 'Category updated' };
	}
	const parsed = notificationCategorySchema.safeParse({
		category_name: String(form.get('category_name') ?? ''),
		category_code: String(form.get('category_code') ?? ''),
		description: String(form.get('description') ?? '') || undefined,
		icon: String(form.get('icon') ?? '') || undefined,
		color_code: String(form.get('color_code') ?? '#2563eb'),
		is_active: form.get('is_active') === 'on'
	});
	if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid category' });
	if (action === 'update') {
		const { error: err } = await ctx.supabase
			.from('notification_categories')
			.update(parsed.data)
			.eq('id', id);
		if (err) return fail(400, { error: friendlyRpcError(err.message) });
		return { success: 'Category updated' };
	}
	const { error: err } = await ctx.supabase
		.from('notification_categories')
		.insert({ university_id: ctx.university.id, ...parsed.data });
	if (err) return fail(400, { error: friendlyRpcError(err.message) });
	return { success: 'Category created' };
}

export async function handleAdminTemplateAction(ctx: NotifContext, form: FormData) {
	const action = String(form.get('template_action') ?? 'create');
	const id = String(form.get('id') ?? '');
	if (action === 'toggle') {
		const { data: row } = await ctx.supabase
			.from('notification_templates')
			.select('is_active')
			.eq('id', id)
			.maybeSingle();
		const { error: err } = await ctx.supabase
			.from('notification_templates')
			.update({ is_active: !(row?.is_active ?? false) })
			.eq('id', id);
		if (err) return fail(400, { error: friendlyRpcError(err.message) });
		return { success: 'Template updated' };
	}
	const parsed = notificationTemplateSchema.safeParse({
		template_name: String(form.get('template_name') ?? ''),
		template_code: String(form.get('template_code') ?? ''),
		category_id: form.get('category_id') ? String(form.get('category_id')) : undefined,
		event_code: String(form.get('event_code') ?? ''),
		channel: String(form.get('channel') ?? 'in_app'),
		language: String(form.get('language') ?? 'en'),
		subject_template: String(form.get('subject_template') ?? '') || undefined,
		message_template: String(form.get('message_template') ?? ''),
		is_active: form.get('is_active') === 'on'
	});
	if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid template' });
	const payload = {
		template_name: parsed.data.template_name,
		template_code: parsed.data.template_code,
		category_id: parsed.data.category_id ?? null,
		event_code: parsed.data.event_code,
		channel: parsed.data.channel,
		language: parsed.data.language,
		subject_template: parsed.data.subject_template ?? null,
		message_template: parsed.data.message_template,
		is_active: parsed.data.is_active
	};
	if (action === 'update') {
		const { error: err } = await ctx.supabase.from('notification_templates').update(payload).eq('id', id);
		if (err) return fail(400, { error: friendlyRpcError(err.message) });
		return { success: 'Template updated' };
	}
	const { error: err } = await ctx.supabase
		.from('notification_templates')
		.insert({ university_id: ctx.university.id, college_id: null, created_by: ctx.user.id, ...payload });
	if (err) return fail(400, { error: friendlyRpcError(err.message) });
	return { success: 'Template created' };
}

export async function handleAdminSettingAction(ctx: NotifContext, form: FormData) {
	const key = String(form.get('setting_key') ?? '').trim();
	const rawValue = String(form.get('setting_value_json') ?? '');
	let value: unknown;
	try {
		value = JSON.parse(rawValue);
	} catch {
		return fail(400, { error: 'Setting value must be valid JSON' });
	}
	const { data: existing } = await ctx.supabase
		.from('notification_settings')
		.select('id')
		.eq('university_id', ctx.university.id)
		.is('college_id', null)
		.eq('setting_key', key)
		.maybeSingle();
	if (existing) {
		const { error: err } = await ctx.supabase
			.from('notification_settings')
			.update({ setting_value: value as never, is_active: true })
			.eq('id', existing.id);
		if (err) return fail(400, { error: friendlyRpcError(err.message) });
	} else {
		const { error: err } = await ctx.supabase
			.from('notification_settings')
			.insert({ university_id: ctx.university.id, college_id: null, setting_key: key, setting_value: value as never });
		if (err) return fail(400, { error: friendlyRpcError(err.message) });
	}
	return { success: 'Setting saved' };
}

export async function handleDeliveryCancelAction(ctx: NotifContext, form: FormData) {
	const jobId = String(form.get('job_id') ?? '');
	const { data, error: err } = await ctx.supabase.rpc('cancel_notification_delivery_job', { p_job_id: jobId });
	if (err) return rpcFail(err);
	return { success: data ? 'Delivery job cancelled' : 'Job could not be cancelled (already processing or finished)' };
}

// ---------------------------------------------------------------------------
// Communication dashboard + reports
// ---------------------------------------------------------------------------

export async function loadCommsDashboard(ctx: NotifContext) {
	const scope = scopeFilters(ctx);
	const { data: summary, error: err } = await ctx.supabase.rpc('notif_dashboard_summary', {
		p_university_id: ctx.university.id,
		p_college_id: scope.collegeId,
		p_department_id: scope.departmentId
	});
	if (err) error(503, friendlyRpcError(err.message));
	const { data: myAck } = await ctx.supabase
		.from('notifications')
		.select('id, title, priority, created_at, expires_at, action_url')
		.eq('user_id', ctx.user.id)
		.eq('requires_acknowledgement', true)
		.is('acknowledged_at', null)
		.is('archived_at', null)
		.order('created_at', { ascending: true })
		.limit(10);
	const { data: recentAnnouncements } = await ctx.supabase
		.from('notification_announcements')
		.select('id, announcement_title, status, priority, published_at, created_at')
		.eq('university_id', ctx.university.id)
		.eq('status', 'published')
		.order('published_at', { ascending: false })
		.limit(10);
	return {
		summary: (summary ?? {}) as Record<string, unknown>,
		myPendingAck: myAck ?? [],
		recentAnnouncements: recentAnnouncements ?? [],
		role: ctx.role,
		scope
	};
}

export type ReportType =
	| 'summary'
	| 'announcements'
	| 'acknowledgement'
	| 'delivery'
	| 'failed'
	| 'messages';

export const REPORT_TYPES: ReportType[] = [
	'summary',
	'announcements',
	'acknowledgement',
	'delivery',
	'failed',
	'messages'
];

export async function buildNotificationReport(
	ctx: NotifContext,
	type: ReportType
): Promise<{ title: string; headers: string[]; rows: Array<Record<string, unknown>> }> {
	const scope = scopeFilters(ctx);
	if (type === 'summary') {
		let q = ctx.supabase
			.from('notifications')
			.select('id, college_id, department_id, priority, is_read, requires_acknowledgement, acknowledged_at, created_at')
			.eq('university_id', ctx.university.id)
			.limit(5000);
		if (scope.collegeId) q = q.eq('college_id', scope.collegeId);
		if (scope.departmentId) q = q.eq('department_id', scope.departmentId);
		const { data } = await q;
		const byCollege = new Map<string, Record<string, unknown>>();
		for (const r of data ?? []) {
			const key = String(r.college_id ?? 'University-wide');
			const row = (byCollege.get(key) ?? {
				College: key,
				Notifications: 0,
				Unread: 0,
				'Ack pending': 0,
				'Ack completed': 0,
				Critical: 0
			}) as Record<string, unknown>;
			row.Notifications = Number(row.Notifications) + 1;
			if (!r.is_read) row.Unread = Number(row.Unread) + 1;
			if (r.requires_acknowledgement && !r.acknowledged_at) row['Ack pending'] = Number(row['Ack pending']) + 1;
			if (r.requires_acknowledgement && r.acknowledged_at) row['Ack completed'] = Number(row['Ack completed']) + 1;
			if (r.priority === 'critical') row.Critical = Number(row.Critical) + 1;
			byCollege.set(key, row);
		}
		return {
			title: 'Notification Summary Report',
			headers: ['College', 'Notifications', 'Unread', 'Ack pending', 'Ack completed', 'Critical'],
			rows: [...byCollege.values()]
		};
	}
	if (type === 'announcements') {
		let q = ctx.supabase
			.from('notification_announcements')
			.select('id, announcement_title, status, priority, requires_acknowledgement, published_at, created_at')
			.eq('university_id', ctx.university.id)
			.order('created_at', { ascending: false })
			.limit(1000);
		if (scope.collegeId) q = q.or(`college_id.eq.${scope.collegeId},college_id.is.null`);
		const { data: anns } = await q;
		let recipientCounts = new Map<string, number>();
		if ((anns ?? []).length) {
			const { data: recs } = await ctx.supabase
				.from('notification_announcement_recipients')
				.select('announcement_id')
				.in('announcement_id', (anns ?? []).map((a) => a.id));
			for (const r of recs ?? []) {
				recipientCounts.set(r.announcement_id, (recipientCounts.get(r.announcement_id) ?? 0) + 1);
			}
		}
		return {
			title: 'Announcement Report',
			headers: ['Title', 'Status', 'Priority', 'Recipients', 'Requires acknowledgement', 'Published'],
			rows: (anns ?? []).map((a) => ({
				Title: a.announcement_title,
				Status: a.status,
				Priority: a.priority,
				Recipients: recipientCounts.get(a.id) ?? 0,
				'Requires acknowledgement': a.requires_acknowledgement ? 'Yes' : 'No',
				Published: a.published_at ?? ''
			}))
		};
	}
	if (type === 'acknowledgement') {
		let q = ctx.supabase
			.from('notifications')
			.select('id, title, user_id, requires_acknowledgement, acknowledged_at, is_read, created_at')
			.eq('university_id', ctx.university.id)
			.eq('requires_acknowledgement', true)
			.order('created_at', { ascending: false })
			.limit(2000);
		if (scope.collegeId) q = q.eq('college_id', scope.collegeId);
		if (scope.departmentId) q = q.eq('department_id', scope.departmentId);
		const { data } = await q;
		return {
			title: 'Acknowledgement Report',
			headers: ['Notification', 'Recipient user', 'Status', 'Read', 'Acknowledged at', 'Created'],
			rows: (data ?? []).map((n) => ({
				Notification: n.title,
				'Recipient user': n.user_id,
				Status: n.acknowledged_at ? 'Acknowledged' : 'Pending',
				Read: n.is_read ? 'Yes' : 'No',
				'Acknowledged at': n.acknowledged_at ?? '',
				Created: n.created_at
			}))
		};
	}
	if (type === 'delivery' || type === 'failed') {
		let q = ctx.supabase
			.from('notification_delivery_jobs')
			.select('id, channel, provider, status, attempt_count, max_attempts, last_error, scheduled_at, notification:notifications!notification_delivery_jobs_notification_id_fkey(title, college_id, department_id)')
			.order('scheduled_at', { ascending: false })
			.limit(2000);
		if (type === 'failed') q = q.eq('status', 'failed');
		const { data, error: err } = await q;
		if (err) error(503, friendlyRpcError(err.message));
		const filtered = (data ?? []).filter((j) => {
			const n = j.notification as unknown as { college_id?: string | null; department_id?: string | null } | null;
			if (scope.collegeId && n?.college_id !== scope.collegeId) return false;
			if (scope.departmentId && n?.department_id !== scope.departmentId) return false;
			return true;
		});
		return {
			title: type === 'failed' ? 'Failed Notification Report' : 'Delivery Report (provider usage)',
			headers: ['Notification', 'Channel', 'Provider', 'Status', 'Attempts', 'Last error', 'Scheduled'],
			rows: filtered.map((j) => ({
				Notification: (j.notification as unknown as { title?: string } | null)?.title ?? '',
				Channel: j.channel,
				Provider: j.provider ?? '',
				Status: j.status,
				Attempts: `${j.attempt_count}/${j.max_attempts}`,
				'Last error': j.last_error ?? '',
				Scheduled: j.scheduled_at
			}))
		};
	}
	// messages activity
	let q = ctx.supabase
		.from('notification_messages')
		.select('id, conversation_id, sender_id, sent_at, notification_conversations!notification_messages_conversation_id_fkey(conversation_type, conversation_title, college_id)')
		.eq('university_id', ctx.university.id)
		.order('sent_at', { ascending: false })
		.limit(2000);
	const { data, error: err } = await q;
	if (err) error(503, friendlyRpcError(err.message));
	const byConv = new Map<string, Record<string, unknown>>();
	for (const m of data ?? []) {
		const conv = m.notification_conversations as unknown as {
			conversation_type?: string;
			conversation_title?: string | null;
			college_id?: string | null;
		} | null;
		if (scope.collegeId && conv?.college_id !== scope.collegeId) continue;
		const key = String(m.conversation_id);
		const row = (byConv.get(key) ?? {
			Conversation: conv?.conversation_title || conv?.conversation_type || key,
			Messages: 0,
			'Last activity': m.sent_at
		}) as Record<string, unknown>;
		row.Messages = Number(row.Messages) + 1;
		byConv.set(key, row);
	}
	return {
		title: 'Internal Message Activity Report',
		headers: ['Conversation', 'Messages', 'Last activity'],
		rows: [...byConv.values()]
	};
}

export async function buildNotificationReportPdf(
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
			headers.forEach((h, i) =>
				doc.text(cells[i] ?? '', 36 + i * colW, y, { width: colW - 4, ellipsis: true })
			);
			const maxLines = Math.max(
				1,
				...headers.map((_, i) => doc.heightOfString(cells[i] ?? '', { width: colW - 4 }))
			);
			doc.y = y + maxLines + 2;
		};
		drawRow(headers, true);
		doc.moveTo(36, doc.y).lineTo(doc.page.width - 36, doc.y).stroke();
		doc.moveDown(0.3);
		for (const row of rows) drawRow(headers.map((h) => String(row[h] ?? '')));
		doc.end();
	});
}

export async function loadReportsPage(ctx: NotifContext, url: URL) {
	const raw = url.searchParams.get('type') ?? 'summary';
	const type = (REPORT_TYPES.includes(raw as ReportType) ? raw : 'summary') as ReportType;
	const report = await buildNotificationReport(ctx, type);
	return { report, type, types: REPORT_TYPES, role: ctx.role };
}

// ---------------------------------------------------------------------------
// Central emit helper for TypeScript callers (routes/services). Goes through
// the same emit_notification_event RPC as every other module.
// ---------------------------------------------------------------------------

export async function emitNotificationEvent(
	ctx: NotifContext,
	input: {
		collegeId?: string | null;
		sourceModule: string;
		eventCode: string;
		sourceRecordId?: string | null;
		recipientUserIds: string[];
		title?: string;
		message?: string;
		categoryCode?: string;
		priority?: string;
		actionUrl?: string;
		requiresAcknowledgement?: boolean;
		language?: string;
		variables?: Record<string, unknown>;
		idempotencyBase?: string;
	}
): Promise<string> {
	const { data, error: err } = await ctx.supabase.rpc('emit_notification_event', {
		p_payload: {
			university_id: ctx.university.id,
			college_id: input.collegeId ?? ctx.collegeId,
			source_module: input.sourceModule,
			event_code: input.eventCode,
			source_record_id: input.sourceRecordId ?? null,
			recipient_user_ids: input.recipientUserIds,
			title: input.title ?? null,
			message: input.message ?? null,
			category_code: input.categoryCode ?? null,
			priority: input.priority ?? null,
			action_url: input.actionUrl ?? null,
			requires_acknowledgement: input.requiresAcknowledgement ?? false,
			language: input.language ?? null,
			idempotency_base: input.idempotencyBase ?? null,
			payload: { variables: input.variables ?? {} }
		}
	});
	if (err) throw new Error(friendlyRpcError(err.message));
	return String(data);
}

// ---------------------------------------------------------------------------
// Delivery worker: providers (email / sms / web-push) + job processing.
// Secrets come from server-only environment variables (process.env); nothing
// here is exposed to the browser. Unconfigured providers fail honestly.
// ---------------------------------------------------------------------------

type ServiceClient = PortalContext['supabase'];

interface ProviderResult {
	ok: boolean;
	provider: string;
	providerMessageId?: string | null;
	error?: string;
	retryable: boolean;
	response?: unknown;
}

export interface EmailPayload {
	to: string[];
	subject: string;
	text: string;
	html: string;
}

export function buildEmailHtml(body: string): string {
	return `<div>${escapeHtml(body).replaceAll('\n', '<br/>')}</div>`;
}

async function sendViaResend(payload: EmailPayload): Promise<ProviderResult> {
	const apiKey = process.env.RESEND_API_KEY;
	const from = process.env.EMAIL_FROM || 'ERP Notifications <notifications@localhost>';
	const res = await fetch('https://api.resend.com/emails', {
		method: 'POST',
		headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
		body: JSON.stringify({ from, to: payload.to, subject: payload.subject, text: payload.text, html: payload.html })
	});
	const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
	if (!res.ok) {
		return {
			ok: false,
			provider: 'resend',
			error: body.message || `Resend HTTP ${res.status}`,
			retryable: res.status === 429 || res.status >= 500,
			response: body
		};
	}
	return { ok: true, provider: 'resend', providerMessageId: body.id ?? null, retryable: false, response: body };
}

async function sendViaSendGrid(payload: EmailPayload): Promise<ProviderResult> {
	const apiKey = process.env.SENDGRID_API_KEY;
	const fromRaw = process.env.SENDGRID_FROM || process.env.EMAIL_FROM || 'notifications@localhost';
	const fromEmail = fromRaw.includes('<') ? (fromRaw.match(/<([^>]+)>/)?.[1] ?? fromRaw) : fromRaw;
	const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
		method: 'POST',
		headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
		body: JSON.stringify({
			personalizations: [{ to: payload.to.map((email) => ({ email })) }],
			from: { email: fromEmail },
			subject: payload.subject,
			content: [
				{ type: 'text/plain', value: payload.text },
				{ type: 'text/html', value: payload.html }
			]
		})
	});
	const messageId = res.headers.get('x-message-id');
	if (!res.ok) {
		const text = await res.text().catch(() => '');
		return {
			ok: false,
			provider: 'sendgrid',
			error: text.slice(0, 300) || `SendGrid HTTP ${res.status}`,
			retryable: res.status === 429 || res.status >= 500
		};
	}
	return { ok: true, provider: 'sendgrid', providerMessageId: messageId, retryable: false };
}

async function sendViaSmtp(payload: EmailPayload): Promise<ProviderResult | null> {
	if (!process.env.SMTP_HOST) return null;
	try {
		const spec = 'nodemailer';
		const nodemailer = (await import(/* @vite-ignore */ spec)) as {
			default?: {
				createTransport: (opts: never) => {
					sendMail: (opts: never) => Promise<{ messageId?: string }>;
				};
			};
		};
		const createTransport = nodemailer.default?.createTransport;
		if (!createTransport) return null;
		const transport = createTransport({
			host: process.env.SMTP_HOST,
			port: Number(process.env.SMTP_PORT || 587),
			secure: process.env.SMTP_SECURE === 'true',
			auth:
				process.env.SMTP_USER || process.env.SMTP_PASS
					? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
					: undefined
		} as never);
		const info = await transport.sendMail({
			from: process.env.EMAIL_FROM || 'notifications@localhost',
			to: payload.to.join(', '),
			subject: payload.subject,
			text: payload.text,
			html: payload.html
		} as never);
		return { ok: true, provider: 'smtp', providerMessageId: info.messageId ?? null, retryable: false };
	} catch (e) {
		return {
			ok: false,
			provider: 'smtp',
			error: e instanceof Error ? e.message : 'SMTP send failed',
			retryable: true
		};
	}
}

export async function sendEmail(payload: EmailPayload): Promise<ProviderResult> {
	if (process.env.RESEND_API_KEY) return sendViaResend(payload);
	if (process.env.SENDGRID_API_KEY) return sendViaSendGrid(payload);
	const smtp = await sendViaSmtp(payload);
	if (smtp) return smtp;
	return { ok: false, provider: 'email', error: 'provider not configured', retryable: true };
}

export async function sendSms(toE164: string, message: string): Promise<ProviderResult> {
	const lengthError = validateSmsMessage(message);
	if (lengthError) return { ok: false, provider: 'sms', error: lengthError, retryable: false };
	const url = process.env.SMS_PROVIDER_URL;
	if (!url) return { ok: false, provider: 'sms', error: 'provider not configured', retryable: true };
	const headers: Record<string, string> = { 'Content-Type': 'application/json' };
	if (process.env.SMS_PROVIDER_API_KEY) headers['x-api-key'] = process.env.SMS_PROVIDER_API_KEY;
	try {
		const res = await fetch(url, {
			method: 'POST',
			headers,
			body: JSON.stringify({
				to: toE164,
				message,
				from: process.env.SMS_SENDER_ID || undefined
			})
		});
		const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
		if (!res.ok) {
			return {
				ok: false,
				provider: 'sms',
				error: String(body.message || body.error || `SMS HTTP ${res.status}`).slice(0, 300),
				retryable: res.status === 429 || res.status >= 500,
				response: body
			};
		}
		const id = body.id ?? body.message_id ?? body.sid ?? body.messageId;
		return { ok: true, provider: 'sms', providerMessageId: id ? String(id) : null, retryable: false, response: body };
	} catch (e) {
		return {
			ok: false,
			provider: 'sms',
			error: e instanceof Error ? e.message : 'SMS send failed',
			retryable: true
		};
	}
}

interface PushSubscriptionRow {
	id: string;
	endpoint: string;
	p256dh: string;
	auth_secret: string;
}

export async function sendPush(
	supabase: ServiceClient,
	userId: string,
	payload: { title: string; body: string; url?: string | null }
): Promise<ProviderResult> {
	const publicKey = process.env.VAPID_PUBLIC_KEY;
	const privateKey = process.env.VAPID_PRIVATE_KEY;
	if (!publicKey || !privateKey) {
		return { ok: false, provider: 'web-push', error: 'provider not configured', retryable: true };
	}
	interface WebPushLib {
		setVapidDetails: (subject: string, pub: string, priv: string) => void;
		sendNotification: (sub: unknown, payload?: string) => Promise<unknown>;
	}
	let webPush: WebPushLib | null = null;
	try {
		const spec = 'web-push';
		const mod = (await import(/* @vite-ignore */ spec)) as { default?: WebPushLib };
		webPush = (mod.default ?? (mod as unknown as WebPushLib)) ?? null;
	} catch {
		webPush = null;
	}
	if (!webPush) {
		return { ok: false, provider: 'web-push', error: 'provider not configured (web-push package not installed)', retryable: true };
	}
	const { data: subs } = await supabase
		.from('notification_push_subscriptions')
		.select('id, endpoint, p256dh, auth_secret')
		.eq('user_id', userId)
		.eq('is_active', true);
	const rows = (subs ?? []) as PushSubscriptionRow[];
	if (!rows.length) {
		return { ok: false, provider: 'web-push', error: 'no active push subscription', retryable: false };
	}
	webPush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@university.local', publicKey, privateKey);
	let sent = 0;
	let lastError = '';
	for (const sub of rows) {
		try {
			await webPush.sendNotification(
				{
					endpoint: sub.endpoint,
					keys: { p256dh: sub.p256dh, auth: sub.auth_secret }
				} as never,
				JSON.stringify({ title: payload.title, body: payload.body, url: payload.url || '/notifications' })
			);
			sent += 1;
		} catch (e) {
			const status = (e as { statusCode?: number })?.statusCode;
			lastError = e instanceof Error ? e.message : 'push send failed';
			if (status === 410 || status === 404) {
				await supabase
					.from('notification_push_subscriptions')
					.update({ is_active: false })
					.eq('id', sub.id);
			}
		}
	}
	if (sent > 0) return { ok: true, provider: 'web-push', providerMessageId: `sent:${sent}`, retryable: false };
	return { ok: false, provider: 'web-push', error: lastError || 'push delivery failed', retryable: false };
}

async function completeJob(
	supabase: ServiceClient,
	jobId: string,
	result: ProviderResult
): Promise<string> {
	const { data, error: err } = await supabase.rpc('complete_notification_delivery_job', {
		p_job_id: jobId,
		p_success: result.ok,
		p_provider: result.provider,
		p_provider_message_id: result.providerMessageId ?? null,
		p_error: result.error ?? null,
		p_retryable: result.retryable,
		p_provider_response: (result.response ?? null) as never
	});
	if (err) throw new Error(err.message);
	return String(data ?? '');
}

export async function processNotificationJobs(
	supabase: ServiceClient,
	limit = 50
): Promise<{ claimed: number; sent: number; failed: number; deferred: number; announcementsPublished: number }> {
	const { data: publishedCount } = await supabase.rpc('notif_publish_due_announcements', { p_limit: 50 });
	const { data: jobs, error: claimErr } = await supabase.rpc('claim_notification_delivery_jobs', {
		p_limit: limit,
		p_worker: 'sveltekit-worker'
	});
	if (claimErr) throw new Error(claimErr.message);
	const rows = (jobs ?? []) as Array<Record<string, unknown>>;
	let sent = 0;
	let failed = 0;
	let deferred = 0;
	for (const job of rows) {
		const jobId = String(job.id);
		const channel = String(job.channel);
		const notificationId = String(job.notification_id);
		const { data: notif } = await supabase
			.from('notifications')
			.select('id, title, message, action_url, user_id, university_id, college_id, category_id, event_code, priority, language, notification_event_id')
			.eq('id', notificationId)
			.maybeSingle();
		if (!notif) {
			await completeJob(supabase, jobId, {
				ok: false,
				provider: channel,
				error: 'notification not found',
				retryable: false
			});
			failed += 1;
			continue;
		}
		if (channel === 'in_app') {
			await completeJob(supabase, jobId, { ok: true, provider: 'in_app', retryable: false });
			sent += 1;
			continue;
		}
		const { data: profile } = await supabase
			.from('profiles')
			.select('email, mobile')
			.eq('id', notif.user_id)
			.maybeSingle();
		const { data: prefsRows } = await supabase.rpc('notif_effective_prefs', {
			p_user_id: notif.user_id,
			p_university_id: notif.university_id,
			p_college_id: notif.college_id ?? null,
			p_category_id: notif.category_id ?? null
		});
		const prefs = ((prefsRows as unknown[])?.[0] ?? {}) as {
			quiet_hours_enabled?: boolean;
			quiet_hours_start?: string | null;
			quiet_hours_end?: string | null;
			timezone?: string;
			language?: string;
		};
		const { data: mandatoryRows } = await supabase.rpc('notif_mandatory', {
			p_university_id: notif.university_id,
			p_college_id: notif.college_id ?? null,
			p_event_code: notif.event_code ?? '',
			p_category_code: null,
			p_priority: notif.priority ?? 'normal'
		});
		const mandatory = mandatoryRows === true;
		if (
			prefs.quiet_hours_enabled &&
			!mandatory &&
			isInQuietHours(new Date(), prefs.timezone || 'Asia/Kolkata', prefs.quiet_hours_start, prefs.quiet_hours_end)
		) {
			await supabase.rpc('defer_notification_delivery_job', {
				p_job_id: jobId,
				p_until: quietHoursEnd(new Date(), prefs.timezone || 'Asia/Kolkata', prefs.quiet_hours_end).toISOString(),
				p_reason: 'quiet hours'
			});
			deferred += 1;
			continue;
		}
		let result: ProviderResult;
		if (channel === 'email') {
			const email = profile?.email ?? null;
			if (!email || !isValidEmail(email)) {
				result = { ok: false, provider: 'email', error: 'no valid email address on file', retryable: false };
			} else {
				const subject = await resolveEmailSubject(supabase, notif, prefs.language);
				result = await sendEmail({
					to: [email],
					subject,
					text: notif.message,
					html: buildEmailHtml(notif.message)
				});
			}
		} else if (channel === 'sms') {
			const mobile = normalizeMobile(profile?.mobile ?? null);
			if (!mobile) {
				result = { ok: false, provider: 'sms', error: 'no valid mobile number on file', retryable: false };
			} else {
				result = await sendSms(mobile, notif.message);
			}
		} else if (channel === 'push') {
			result = await sendPush(supabase, String(notif.user_id), {
				title: notif.title,
				body: notif.message,
				url: notif.action_url
			});
		} else {
			result = { ok: false, provider: channel, error: `unknown channel ${channel}`, retryable: false };
		}
		const status = await completeJob(supabase, jobId, result);
		if (status === 'sent') sent += 1;
		else failed += 1;
	}
	return {
		claimed: rows.length,
		sent,
		failed,
		deferred,
		announcementsPublished: Number(publishedCount ?? 0)
	};
}

async function resolveEmailSubject(
	supabase: ServiceClient,
	notif: { title: string; event_code: string | null; language?: string | null; university_id: string; college_id: string | null },
	language?: string
): Promise<string> {
	if (!notif.event_code) return notif.title;
	const lang = language || notif.language || 'en';
	const { data } = await supabase
		.from('notification_templates')
		.select('subject_template')
		.eq('university_id', notif.university_id)
		.eq('event_code', notif.event_code)
		.eq('channel', 'email')
		.eq('language', lang)
		.eq('is_active', true)
		.order('college_id', { ascending: false, nullsFirst: false })
		.limit(1)
		.maybeSingle();
	const subject = (data as { subject_template?: string | null } | null)?.subject_template;
	return subject && subject.trim() ? subject : notif.title;
}
