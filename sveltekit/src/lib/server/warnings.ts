import { fail, redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import {
	actionFail,
	csvEscape,
	formContext,
	moduleErrorMessage,
	textField,
	toCsv,
	uuidOrNull
} from './module-utils';
import { assertSameOrigin, type PortalContext, type RoleAssignment, requireSuperAdmin } from './admin';

export const WARNING_DOCUMENT_BUCKET = 'warning-documents';
export const MAX_FILE_SIZE_BYTES = 10_485_760;
export const ALLOWED_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] as const;
export type AllowedMimeType = (typeof ALLOWED_MIME_TYPES)[number];

export type PortalRole = RoleAssignment['role'];
export type WarningStatus =
	| 'draft'
	| 'issued'
	| 'viewed'
	| 'acknowledged'
	| 'responded'
	| 'replied'
	| 'escalated'
	| 'resolved'
	| 'cancelled'
	| 'archived'
	| 'expired';
export type RecipientType = 'student' | 'faculty';
export type WarningLanguage = 'en' | 'gu';
export type ReplyType = 'explanation' | 'compliance_confirmation' | 'appeal' | 'additional_information' | 'other';
export type EscalateToRole = 'principal' | 'hod' | 'university_admin';

export const WARNING_STATUSES: WarningStatus[] = [
	'draft', 'issued', 'viewed', 'acknowledged', 'responded', 'replied', 'escalated', 'resolved', 'cancelled', 'archived', 'expired'
];
export const RECIPIENT_STATUSES = ['pending', 'viewed', 'acknowledged', 'replied', 'resolved'] as const;
export const REPLY_TYPES: ReplyType[] = ['explanation', 'compliance_confirmation', 'appeal', 'additional_information', 'other'];
export const WARNING_LANGUAGES = [
	{ value: 'en', label: 'English' },
	{ value: 'gu', label: 'ગુજરાતી (Gujarati)' }
] as const;

export function isWarningStatus(value: unknown): value is WarningStatus {
	return typeof value === 'string' && (WARNING_STATUSES as readonly string[]).includes(value);
}

export function isReplyType(value: unknown): value is ReplyType {
	return typeof value === 'string' && (REPLY_TYPES as readonly string[]).includes(value);
}

export function isPortalRole(value: string | undefined | null): value is PortalRole {
	return !!value && ['university_admin', 'principal', 'hod', 'faculty', 'student'].includes(value);
}

export function isManagerRole(role: PortalRole | string | null | undefined) {
	return !!role && ['university_admin', 'principal', 'hod'].includes(role);
}

export function isRecipientRole(role: PortalRole | string | null | undefined) {
	return !!role && ['faculty', 'student'].includes(role);
}

export function warningBase(role: PortalRole) {
	switch (role) {
		case 'university_admin':
			return '/admin';
		case 'principal':
			return '/principal';
		case 'hod':
			return '/hod';
		case 'faculty':
			return '/faculty';
		case 'student':
			return '/student';
	}
	return '/dashboard';
}

export function warningLanding(role: PortalRole) {
	return `${warningBase(role)}/warnings`;
}

export function portalRoleLabel(role: PortalRole | string | null | undefined) {
	switch (role) {
		case 'university_admin': return 'University Admin';
		case 'principal': return 'Principal';
		case 'hod': return 'Head of Department';
		case 'faculty': return 'Faculty';
		case 'student': return 'Student';
		default: return 'User';
	}
}

export function warningStatusLabel(status: WarningStatus | string) {
	switch (status) {
		case 'draft': return 'Draft';
		case 'issued': return 'Issued';
		case 'viewed': return 'Viewed';
		case 'acknowledged': return 'Acknowledged';
		case 'responded': return 'Responded';
		case 'replied': return 'Replied';
		case 'escalated': return 'Escalated';
		case 'resolved': return 'Resolved';
		case 'cancelled': return 'Cancelled';
		case 'archived': return 'Archived';
		case 'expired': return 'Expired';
		default: return String(status);
	}
}

export function warningStatusTone(status: WarningStatus | string) {
	if (status === 'resolved') return 'active';
	if (status === 'cancelled' || status === 'archived' || status === 'expired') return 'inactive';
	if (status === 'escalated') return 'danger';
	if (status === 'issued' || status === 'viewed') return 'pending';
	if (status === 'acknowledged' || status === 'replied' || status === 'responded') return 'info';
	return '';
}

export function recipientStatusTone(status: string) {
	if (status === 'resolved') return 'active';
	if (status === 'pending') return 'inactive';
	if (status === 'replied' || status === 'acknowledged') return 'info';
	return '';
}

export function formatWarningDate(value: string | null | undefined) {
	if (!value) return '—';
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return value;
	return new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
}

export function formatWarningDateTime(value: string | null | undefined) {
	if (!value) return '—';
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return value;
	return new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(date);
}

export function isOverdue(respondBy: string | null | undefined, status: string | null | undefined) {
	if (!respondBy) return false;
	if (status && ['resolved', 'cancelled', 'archived', 'expired'].includes(status)) return false;
	const due = new Date(`${respondBy}T23:59:59Z`);
	return due.getTime() < Date.now();
}

// ---------------------------------------------------------------------------
// Database row types (mirror public schema; Supabase generated types are not used)
// ---------------------------------------------------------------------------

export interface WarningRow {
	id: string;
	university_id: string;
	college_id: string | null;
	department_id: string | null;
	subject_type: string;
	subject_id: string | null;
	subject_name: string;
	subject_code: string | null;
	category: string;
	severity: string;
	category_id: string | null;
	severity_id: string | null;
	severity_color?: string | null;
	title: string;
	reason: string;
	detailed_description: string | null;
	required_action: string | null;
	warning_date: string | null;
	respond_by: string | null;
	response_deadline: string | null;
	action_deadline: string | null;
	status: WarningStatus;
	template_id: string | null;
	language: WarningLanguage;
	letter_subject: string | null;
	letter_body: string | null;
	is_group: boolean;
	issuer_name: string | null;
	issuer_designation: string | null;
	warning_number: string | null;
	source_module: string | null;
	source_record_id: string | null;
	escalation_level: number;
	last_escalated_at: string | null;
	archived_at: string | null;
	cancelled_at: string | null;
	cancel_reason: string | null;
	issued_by: string | null;
	issued_at: string;
	created_by: string | null;
	updated_by: string | null;
	created_at: string;
	updated_at: string;
	recipient_count?: number;
}

export interface WarningRecipientRow {
	id: string;
	university_id: string;
	college_id: string | null;
	department_id: string | null;
	warning_id: string;
	recipient_type: RecipientType;
	student_id: string | null;
	faculty_id: string | null;
	recipient_profile_id: string | null;
	recipient_name: string;
	recipient_code: string | null;
	recipient_email: string | null;
	delivery_status: string | null;
	delivered_at: string | null;
	viewed_at: string | null;
	acknowledged_at: string | null;
	acknowledged_by: string | null;
	acknowledgement_note: string | null;
	replied_at: string | null;
	status: string;
	resolved_at: string | null;
	resolved_by: string | null;
	resolution_note: string | null;
	is_primary: boolean;
	created_at: string;
	updated_at: string;
}

export interface WarningReplyRow {
	id: string;
	university_id: string;
	warning_id: string;
	recipient_id: string;
	author_user_id: string | null;
	author_role: string | null;
	reply_type: ReplyType | null;
	body: string;
	is_internal: boolean;
	submitted_at: string | null;
	created_at: string;
}

export interface WarningReplyDocumentRow {
	id: string;
	university_id: string;
	warning_id: string;
	recipient_id: string;
	reply_id: string | null;
	storage_path: string;
	file_name: string;
	mime_type: string;
	file_size: number;
	uploaded_by: string | null;
	created_at: string;
	signed_url?: string;
}

export interface WarningEventRow {
	id: string;
	university_id: string;
	warning_id: string;
	warning_recipient_id: string | null;
	event_type: string;
	old_status: string | null;
	new_status: string | null;
	remarks: string | null;
	performed_by: string | null;
	actor_user_id: string | null;
	actor_role: string | null;
	actor_name: string | null;
	note: string | null;
	event_data: Record<string, unknown>;
	metadata: Record<string, unknown>;
	created_at: string;
}

export interface WarningEscalationRow {
	id: string;
	university_id: string;
	warning_id: string;
	rule_id: string | null;
	escalated_by: string | null;
	escalated_to_role: string;
	escalated_to: string | null;
	escalation_level: number;
	previous_status: string | null;
	new_status: string;
	severity_snapshot: string | null;
	reason: string;
	remarks: string | null;
	created_at: string;
	resolved_at: string | null;
}

export interface WarningSuggestionRow {
	id: string;
	university_id: string;
	college_id: string | null;
	department_id: string | null;
	recipient_type: string;
	student_id: string | null;
	faculty_id: string | null;
	recipient_profile_id: string | null;
	recipient_name: string;
	recipient_code: string | null;
	category_id: string | null;
	severity_id: string | null;
	suggestion_type: string;
	title: string;
	details: string;
	source: string;
	source_data: Record<string, unknown>;
	attendance_percentage: number | null;
	absence_count: number;
	session_count: number;
	window_from: string | null;
	window_to: string | null;
	status: string;
	reviewed_by: string | null;
	reviewed_at: string | null;
	review_remarks: string | null;
	created_at: string;
	updated_at: string;
}

export interface WarningCategoryRow {
	id: string;
	university_id: string;
	college_id: string | null;
	name: string;
	code: string;
	description: string;
	recipient_type: string | null;
	default_severity_id: string | null;
	is_active: boolean;
	sort_order: number;
	created_by: string | null;
	created_at: string;
	updated_at: string;
}

export interface WarningSeverityRow {
	id: string;
	university_id: string;
	name: string;
	code: string;
	weight: number;
	color: string;
	description: string;
	is_active: boolean;
	sort_order: number;
	created_by: string | null;
	created_at: string;
	updated_at: string;
}

export interface WarningTemplateRow {
	id: string;
	university_id: string;
	college_id: string | null;
	department_id: string | null;
	category_id: string | null;
	name: string;
	code: string;
	language: WarningLanguage;
	subject_template: string;
	body_template: string;
	is_active: boolean;
	version: number;
	created_by: string | null;
	created_at: string;
	updated_at: string;
}

export interface WarningSettingsRow {
	university_id: string;
	default_due_days: number;
	reminder_days: number[];
	allowed_mime_types: string[];
	max_file_size_bytes: number;
	allow_recipient_documents: boolean;
	notifications_enabled: boolean;
	escalation_enabled: boolean;
	updated_by: string | null;
	updated_at: string;
}

export interface WarningEscalationRuleRow {
	id: string;
	university_id: string;
	college_id: string | null;
	name: string;
	trigger_type: string;
	threshold_days: number;
	threshold_count: number;
	escalate_to_role: EscalateToRole;
	category_id: string | null;
	severity_id: string | null;
	description: string;
	is_active: boolean;
	sort_order: number;
	created_by: string | null;
	created_at: string;
	updated_at: string;
}

export interface StudentOption {
	id: string;
	label: string;
	code: string | null;
	college_id: string | null;
	department_id: string | null;
}

export interface FacultyOption {
	id: string;
	label: string;
	code: string | null;
	college_id: string | null;
	primary_department_id: string | null;
}

export interface WarningStats {
	total: number;
	student: number;
	faculty: number;
	normal: number;
	serious: number;
	final: number;
	pending_acknowledgement: number;
	pending_reply: number;
	overdue_response: number;
	overdue_action: number;
	resolved: number;
	escalated: number;
}

// ---------------------------------------------------------------------------
// Zod schemas
// ---------------------------------------------------------------------------

export const warningIssueSchema = z.object({
	title: z.string().trim().min(1, 'Enter a warning title.').max(200),
	reason: z.string().trim().min(5, 'Reason must be at least 5 characters.'),
	detailed_description: z.string().trim().max(4000).optional().default(''),
	required_action: z.string().trim().max(2000).optional().default(''),
	warning_date: z.union([z.literal(''), z.iso.date()]).optional().default(''),
	category_id: z.string().uuid('Select a valid category.'),
	severity_id: z.string().uuid('Select a valid severity.'),
	template_id: z.union([z.literal(''), z.string().uuid()]).nullable().default(null),
	language: z.enum(['en', 'gu']).default('en'),
	respond_by: z.union([z.literal(''), z.iso.date()]).optional().default(''),
	action_deadline: z.union([z.literal(''), z.iso.date()]).optional().default(''),
	issuer_name: z.string().trim().max(160).optional().default(''),
	issuer_designation: z.string().trim().max(160).optional().default(''),
	letter_subject: z.string().trim().max(300).optional().default(''),
	letter_body: z.string().trim().max(8000).optional().default(''),
	college_id: z.union([z.literal(''), z.string().uuid()]).nullable().default(null),
	department_id: z.union([z.literal(''), z.string().uuid()]).nullable().default(null)
});

export const warningRecipientSchema = z.object({
	recipient_type: z.enum(['student', 'faculty']),
	student_id: z.union([z.literal(''), z.string().uuid()]).nullable().default(null),
	faculty_id: z.union([z.literal(''), z.string().uuid()]).nullable().default(null)
});

export const warningUpdateSchema = z.object({
	title: z.string().trim().min(1).max(200).optional(),
	reason: z.string().trim().min(5).max(4000).optional(),
	category_id: z.string().uuid().optional(),
	severity_id: z.string().uuid().optional(),
	respond_by: z.union([z.literal(''), z.iso.date()]).optional(),
	action_deadline: z.union([z.literal(''), z.iso.date()]).optional()
});

export const acknowledgeSchema = z.object({
	note: z.string().trim().max(1000).optional().default('')
});

export const replySchema = z.object({
	body: z.string().trim().min(1, 'Enter your reply.').max(8000),
	reply_type: z.enum(REPLY_TYPES as [ReplyType, ...ReplyType[]]).default('explanation')
});

export const escalateSchema = z.object({
	rule_id: z.union([z.literal(''), z.string().uuid()]).nullable().default(null),
	remarks: z.string().trim().min(1, 'Enter an escalation reason.').max(2000),
	escalate_to_role: z.union([z.literal(''), z.enum(['principal', 'hod', 'university_admin']) as any]).optional().default('')
});

export const resolveSchema = z.object({
	note: z.string().trim().min(1, 'Enter a resolution note.').max(4000)
});

export const cancelSchema = z.object({
	reason: z.string().trim().min(1, 'Enter a cancellation reason.').max(2000)
});

export const suggestionReviewSchema = z.object({
	status: z.enum(['accepted', 'dismissed', 'expired']),
	remarks: z.string().trim().max(2000).optional().default('')
});

export const settingsSchema = z.object({
	default_due_days: z.coerce.number().int().min(0).max(365),
	reminder_days: z.string().transform((value) => value.split(',').map((v) => Number(v.trim())).filter((v) => Number.isFinite(v) && v > 0 && v <= 365)),
	max_file_size_bytes: z.coerce.number().int().min(1024).max(52_428_800),
	allow_recipient_documents: z.boolean(),
	notifications_enabled: z.boolean(),
	escalation_enabled: z.boolean()
});

export const categorySchema = z.object({
	name: z.string().trim().min(1, 'Enter a category name.').max(120),
	code: z.string().trim().min(1, 'Enter a category code.').max(60).regex(/^[a-z0-9_]+$/, 'Use lowercase letters, numbers and underscores only.'),
	description: z.string().trim().max(1000).optional().default(''),
	default_severity_id: z.union([z.literal(''), z.string().uuid()]).nullable().default(null),
	is_active: z.boolean()
});

export const severitySchema = z.object({
	name: z.string().trim().min(1, 'Enter a severity name.').max(80),
	code: z.string().trim().min(1, 'Enter a severity code.').max(60).regex(/^[a-z0-9_]+$/, 'Use lowercase letters, numbers and underscores only.'),
	weight: z.coerce.number().int().min(0).max(100),
	color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Choose a valid hex color.'),
	description: z.string().trim().max(1000).optional().default(''),
	is_active: z.boolean()
});

export const templateSchema = z.object({
	name: z.string().trim().min(1, 'Enter a template name.').max(160),
	code: z.string().trim().min(1, 'Enter a template code.').max(80).regex(/^[a-z0-9_]+$/, 'Use lowercase letters, numbers and underscores only.'),
	language: z.enum(['en', 'gu']),
	category_id: z.union([z.literal(''), z.string().uuid()]).nullable().default(null),
	severity_id: z.union([z.literal(''), z.string().uuid()]).nullable().default(null),
	subject_template: z.string().trim().min(1, 'Enter a subject.').max(500),
	body_template: z.string().trim().min(1, 'Enter a body.'),
	is_active: z.boolean()
});

export const escalationRuleSchema = z.object({
	name: z.string().trim().min(1, 'Enter a rule name.').max(160),
	trigger_type: z.enum(['overdue', 'no_acknowledgement', 'repeated', 'severity', 'manual']),
	threshold_days: z.coerce.number().int().min(0).max(3650),
	threshold_count: z.coerce.number().int().min(0).max(10000),
	escalate_to_role: z.enum(['principal', 'hod', 'university_admin']),
	category_id: z.union([z.literal(''), z.string().uuid()]).nullable().default(null),
	severity_id: z.union([z.literal(''), z.string().uuid()]).nullable().default(null),
	description: z.string().trim().max(1000).optional().default(''),
	is_active: z.boolean()
});

// ---------------------------------------------------------------------------
// Context helpers
// ---------------------------------------------------------------------------

export async function warnContext(event: RequestEvent): Promise<PortalContext> {
	assertSameOrigin(event);
	return loadPortalContext(event);
}

async function loadPortalContext(event: RequestEvent): Promise<PortalContext> {
	const { loadPortalContext: load } = await import('./admin');
	return load(event);
}

// ---------------------------------------------------------------------------
// Loaders
// ---------------------------------------------------------------------------

export async function loadWarningsList(
	context: PortalContext,
	params: {
		status?: string;
		statuses?: string[];
		q?: string;
		recipientType?: string;
		category?: string;
		severity?: string;
		departmentId?: string;
		collegeId?: string;
		from?: string;
		to?: string;
		page?: number;
		pageSize?: number;
	}
) {
	const { supabase, university } = context;
	let query = supabase
		.from('warnings')
		.select('*, warning_severity_levels(name, code, color)', { count: 'exact' })
		.eq('university_id', university.id);

	const page = Math.max(1, params.page ?? 1);
	const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 25));
	const from = (page - 1) * pageSize;
	const to = from + pageSize - 1;

	if (params.statuses?.length) {
		query = query.in('status', params.statuses);
	} else if (params.status && params.status !== 'all') {
		query = query.eq('status', params.status);
	}
	if (params.recipientType && params.recipientType !== 'all') query = query.eq('recipient_type', params.recipientType);
	if (params.category) query = query.eq('category_id', params.category);
	if (params.severity) query = query.eq('severity_id', params.severity);
	if (params.departmentId) query = query.eq('department_id', params.departmentId);
	if (params.collegeId) query = query.eq('college_id', params.collegeId);
	if (params.from) query = query.gte('warning_date', params.from);
	if (params.to) query = query.lte('warning_date', params.to);

	const search = params.q?.replace(/[(),]/g, ' ').trim();
	if (search) {
		const p = `%${search}%`;
		query = query.or([`title.ilike.${p}`, `subject_name.ilike.${p}`, `reason.ilike.${p}`, `warning_number.ilike.${p}`].join(','));
	}

	const result = await query.order('issued_at', { ascending: false }).range(from, to);
	if (result.error) throw new Error(`Unable to load warnings: ${result.error.message}`);

	const rows = (result.data ?? []) as Array<WarningRow & { warning_severity_levels?: { color: string | null } | null }>;
	return {
		rows: rows.map((row) => ({
			...row,
			severity_color: row.warning_severity_levels?.color ?? null
		})),
		total: result.count ?? 0,
		page,
		pageSize,
		totalPages: Math.max(1, Math.ceil((result.count ?? 0) / pageSize))
	};
}

export async function loadWarningDetail(context: PortalContext, warningId: string) {
	const { supabase } = context;
	const [warning, recipients, replies, events, escalations, documents] = await Promise.all([
		supabase.from('warnings').select('*').eq('id', warningId).maybeSingle(),
		supabase.from('warning_recipients').select('*').eq('warning_id', warningId).order('created_at', { ascending: true }),
		supabase.from('warning_replies').select('*').eq('warning_id', warningId).order('created_at', { ascending: true }),
		supabase.from('warning_events').select('*').eq('warning_id', warningId).order('created_at', { ascending: true }),
		supabase.from('warning_escalations').select('*').eq('warning_id', warningId).order('created_at', { ascending: true }),
		supabase.from('warning_reply_documents').select('*').order('created_at', { ascending: true })
	]);
	if (warning.error) throw new Error(`Unable to load warning: ${warning.error.message}`);
	if (!warning.data) return null;
	const warningData = warning.data as WarningRow;
	const recipientList = (recipients.data ?? []) as WarningRecipientRow[];
	const replyDocuments = (documents.data ?? []) as WarningReplyDocumentRow[];
	return {
		warning: warningData,
		recipients: recipientList,
		replies: (replies.data ?? []) as WarningReplyRow[],
		events: (events.data ?? []) as WarningEventRow[],
		escalations: (escalations.data ?? []) as WarningEscalationRow[],
		documents: replyDocuments
	};
}

export async function loadWarningRecipientsForWarning(context: PortalContext, warningId: string) {
	const { supabase } = context;
	const result = await supabase.from('warning_recipients').select('*').eq('warning_id', warningId).order('recipient_name', { ascending: true });
	if (result.error) throw new Error(`Unable to load recipients: ${result.error.message}`);
	return result.data ?? [];
}

export async function loadMyWarnings(context: PortalContext, params: { status?: string; q?: string; page?: number; pageSize?: number }) {
	return loadWarningsList(context, params);
}

export async function loadCategories(context: PortalContext, { collegeId = null, recipientType = null }: { collegeId: string | null; recipientType: string | null }) {
	const { supabase, university, role } = context;
	let query = supabase.from('warning_categories').select('*').eq('university_id', university.id).eq('is_active', true).order('sort_order', { ascending: true });
	if (collegeId) query = query.or(`college_id.is.null,college_id.eq.${collegeId}`);
	else query = query.is('college_id', null);
	if (recipientType && recipientType !== 'both' && recipientType !== 'all') query = query.or(`recipient_type.is.null,recipient_type.eq.${recipientType}`);
	const result = await query;
	if (result.error) throw new Error(`Unable to load categories: ${result.error.message}`);
	return result.data ?? [];
}

export async function loadAllCategories(context: PortalContext) {
	const { supabase, university } = context;
	const result = await supabase.from('warning_categories').select('*').eq('university_id', university.id).order('college_id', { nullsFirst: true }).order('sort_order', { ascending: true });
	if (result.error) throw new Error(`Unable to load categories: ${result.error.message}`);
	return result.data ?? [];
}

export async function loadSeverities(context: PortalContext) {
	const { supabase, university } = context;
	const result = await supabase.from('warning_severity_levels').select('*').eq('university_id', university.id).eq('is_active', true).order('sort_order', { ascending: true });
	if (result.error) throw new Error(`Unable to load severities: ${result.error.message}`);
	return result.data ?? [];
}

export async function loadTemplates(context: PortalContext, filters: { categoryId?: string; severityId?: string; language?: WarningLanguage; collegeId?: string | null; departmentId?: string | null }) {
	const { supabase, university } = context;
	let query = supabase.from('warning_templates').select('*').eq('university_id', university.id).eq('is_active', true).order('name', { ascending: true });
	if (filters.categoryId) query = query.eq('category_id', filters.categoryId);
	if (filters.severityId) query = query.eq('severity_id', filters.severityId);
	if (filters.language) query = query.eq('language', filters.language);
	const result = await query;
	if (result.error) throw new Error(`Unable to load templates: ${result.error.message}`);
	return result.data ?? [];
}

export async function loadSettings(context: PortalContext) {
	const { supabase, university } = context;
	const result = await supabase.from('warning_settings').select('*').eq('university_id', university.id).maybeSingle();
	if (result.error) throw new Error(`Unable to load settings: ${result.error.message}`);
	return result.data as WarningSettingsRow | null;
}

export async function loadEscalationRules(context: PortalContext) {
	const { supabase, university } = context;
	const result = await supabase.from('warning_escalation_rules').select('*').eq('university_id', university.id).eq('is_active', true).order('sort_order', { ascending: true });
	if (result.error) throw new Error(`Unable to load escalation rules: ${result.error.message}`);
	return result.data ?? [];
}

export async function loadStudentOptions(context: PortalContext, { collegeId, departmentId }: { collegeId?: string | null; departmentId?: string | null }) {
	const { supabase, university } = context;
	let query = supabase.from('students').select('id, full_name, student_code, roll_number, college_id, department_id').eq('university_id', university.id);
	if (collegeId) query = query.eq('college_id', collegeId);
	if (departmentId) query = query.eq('department_id', departmentId);
	const result = await query.order('full_name', { ascending: true }).limit(500);
	if (result.error) throw new Error(`Unable to load students: ${result.error.message}`);
	return (result.data ?? []).map((s) => ({ id: s.id, label: `${s.full_name} (${s.student_code ?? s.roll_number ?? ''})`, code: s.student_code ?? s.roll_number ?? null, college_id: s.college_id, department_id: s.department_id }));
}

export async function loadFacultyOptions(context: PortalContext, { collegeId, departmentId }: { collegeId?: string | null; departmentId?: string | null }) {
	const { supabase, university } = context;
	let query = supabase.from('faculty_profiles').select('id, full_name, first_name, last_name, employee_code, college_id, primary_department_id').eq('university_id', university.id);
	if (collegeId) query = query.eq('college_id', collegeId);
	if (departmentId) query = query.eq('primary_department_id', departmentId);
	const result = await query.order('full_name', { ascending: true }).limit(500);
	if (result.error) throw new Error(`Unable to load faculty: ${result.error.message}`);
	return (result.data ?? []).map((f) => {
		const name = f.full_name ?? `${f.first_name ?? ''} ${f.last_name ?? ''}`.trim();
		return { id: f.id, label: `${name} (${f.employee_code ?? ''})`, code: f.employee_code ?? null, college_id: f.college_id, primary_department_id: f.primary_department_id };
	});
}

export async function loadColleges(context: PortalContext) {
	const { supabase, university } = context;
	const result = await supabase.from('colleges').select('id, college_name').eq('university_id', university.id).order('college_name');
	if (result.error) throw new Error(`Unable to load colleges: ${result.error.message}`);
	return result.data ?? [];
}

export async function loadDepartments(context: PortalContext, { collegeId }: { collegeId?: string | null }) {
	const { supabase, university } = context;
	let query = supabase.from('departments').select('id, department_name, college_id').eq('university_id', university.id).order('department_name');
	if (collegeId) query = query.eq('college_id', collegeId);
	const result = await query;
	if (result.error) throw new Error(`Unable to load departments: ${result.error.message}`);
	return result.data ?? [];
}

export async function loadWarningStats(context: PortalContext) {
	const { supabase, university } = context;
	const result = await supabase.from('warnings').select('status, severity, recipient_type', { count: 'exact' }).eq('university_id', university.id);
	if (result.error) throw new Error(`Unable to load warning stats: ${result.error.message}`);
	const rows = result.data ?? [];
	const stats: WarningStats = {
		total: rows.length,
		student: rows.filter((r) => r.recipient_type === 'student').length,
		faculty: rows.filter((r) => r.recipient_type === 'faculty').length,
		normal: 0, serious: 0, final: 0,
		pending_acknowledgement: 0,
		pending_reply: 0,
		overdue_response: 0,
		overdue_action: 0,
		resolved: rows.filter((r) => r.status === 'resolved').length,
		escalated: rows.filter((r) => r.status === 'escalated').length
	};
	for (const row of rows) {
		switch (row.severity) {
			case 'advisory': case 'low': stats.normal++; break;
			case 'medium': case 'high': stats.serious++; break;
			case 'critical': stats.final++; break;
		}
		if (row.status === 'issued' || row.status === 'viewed') stats.pending_acknowledgement++;
		if (row.status === 'replied' || row.status === 'responded') stats.pending_reply++;
	}
	return stats;
}

// ---------------------------------------------------------------------------
// Actions (mutations through security-definer RPCs)
// ---------------------------------------------------------------------------

export async function issueWarningAction(context: PortalContext, formData: FormData) {
	const universityId = context.university.id;
	const role = context.role;
	const title = textField(formData, 'title');
	const reason = textField(formData, 'reason');
	const categoryId = uuidOrNull(formData.get('category_id'));
	const severityId = uuidOrNull(formData.get('severity_id'));
	const templateId = uuidOrNull(formData.get('template_id'));
	const language = textField(formData, 'language') || 'en';
	const respondBy = textField(formData, 'respond_by') || null;
	const actionDeadline = textField(formData, 'action_deadline') || null;
	const issuerName = textField(formData, 'issuer_name') || null;
	const issuerDesignation = textField(formData, 'issuer_designation') || null;
	const letterSubject = textField(formData, 'letter_subject') || null;
	const letterBody = textField(formData, 'letter_body') || null;
	const collegeId = uuidOrNull(formData.get('college_id'));
	const departmentId = uuidOrNull(formData.get('department_id'));

	const parsed = warningIssueSchema.safeParse({
		title, reason, category_id: categoryId, severity_id: severityId, template_id: templateId,
		language, respond_by: respondBy, action_deadline: actionDeadline,
		issuer_name: issuerName, issuer_designation: issuerDesignation,
		letter_subject: letterSubject, letter_body: letterBody,
		college_id: collegeId, department_id: departmentId
	});
	if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the warning details.' });

	const recipientText = textField(formData, 'recipients_json');
	const recipientRaw = formData.getAll('recipients_json');
	let recipients: Array<{ recipient_type: RecipientType; student_id: string | null; faculty_id: string | null }> = [];
	const recipientStrings = (recipientText ? [recipientText, ...recipientRaw] : recipientRaw).filter((v): v is string => typeof v === 'string');
	for (const raw of recipientStrings) {
		try {
			const parsed = JSON.parse(raw);
			if (Array.isArray(parsed)) recipients.push(...parsed);
			else recipients.push(parsed);
		} catch {
			// ignore unparseable entries
		}
	}
	if (recipients.length === 0) return fail(400, { error: 'Select at least one recipient.' });

	const payload = {
		title: parsed.data.title,
		reason: parsed.data.reason,
		category_id: parsed.data.category_id,
		severity_id: parsed.data.severity_id,
		template_id: parsed.data.template_id ?? null,
		language: parsed.data.language,
		respond_by: parsed.data.respond_by,
		action_deadline: parsed.data.action_deadline,
		issuer_name: parsed.data.issuer_name,
		issuer_designation: parsed.data.issuer_designation,
		letter_subject: parsed.data.letter_subject,
		letter_body: parsed.data.letter_body,
		college_id: parsed.data.college_id,
		department_id: parsed.data.department_id,
		recipients
	};

	const result = await context.supabase.rpc('issue_warning', { p_payload: payload });
	if (result.error) return actionFail(result.error, 'Apply migration 202612100020_phase10_warning_management.sql first.');
	if (!result.data) return fail(500, { error: 'Warning was not issued.' });
	return { success: true, warningId: result.data };
}

export async function markViewedAction(context: PortalContext, recipientId: string) {
	const result = await context.supabase.rpc('mark_warning_viewed', { p_recipient_id: recipientId });
	if (result.error) return actionFail(result.error);
	return { success: true };
}

export async function acknowledgeWarningAction(context: PortalContext, formData: FormData) {
	const recipientId = uuidOrNull(formData.get('recipient_id'));
	const note = textField(formData, 'note') || null;
	if (!recipientId) return fail(400, { error: 'Invalid warning recipient.' });
	const parsed = acknowledgeSchema.safeParse({ note });
	if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the note.' });
	const result = await context.supabase.rpc('acknowledge_warning', { p_recipient_id: recipientId, p_note: parsed.data.note });
	if (result.error) return actionFail(result.error);
	return { success: true };
}

export async function replyToWarningAction(context: PortalContext, formData: FormData) {
	const recipientId = uuidOrNull(formData.get('recipient_id'));
	const body = textField(formData, 'body');
	const replyType = textField(formData, 'reply_type') || 'explanation';
	if (!recipientId) return fail(400, { error: 'Invalid warning recipient.' });
	const parsed = replySchema.safeParse({ body, reply_type: replyType });
	if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the reply.' });

	// Document paths supplied by the client are inserted by the RPC after the
	// client uploads them to the private storage bucket.
	const docsText = textField(formData, 'documents_json');
	let documents: Array<{ storage_path: string; file_name: string; mime_type: string; file_size: number }> = [];
	try {
		documents = JSON.parse(docsText || '[]');
		if (!Array.isArray(documents)) documents = [];
	} catch {
		return fail(400, { error: 'Document list is invalid.' });
	}

	const result = await context.supabase.rpc('reply_to_warning', {
		p_recipient_id: recipientId,
		p_body: parsed.data.body,
		p_documents: documents
	});
	if (result.error) return actionFail(result.error);
	return { success: true, replyId: result.data };
}

export async function escalateWarningAction(context: PortalContext, formData: FormData) {
	const warningId = uuidOrNull(formData.get('warning_id'));
	const ruleId = uuidOrNull(formData.get('rule_id'));
	const remarks = textField(formData, 'remarks');
	const escalateToRole = textField(formData, 'escalate_to_role') || null;
	if (!warningId) return fail(400, { error: 'Invalid warning.' });
	const parsed = escalateSchema.safeParse({ rule_id: ruleId, remarks, escalate_to_role: escalateToRole });
	if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the escalation details.' });
	const result = await context.supabase.rpc('escalate_warning', {
		p_warning_id: warningId,
		p_rule_id: parsed.data.rule_id,
		p_remarks: parsed.data.remarks,
		p_escalate_to_role: parsed.data.escalate_to_role ?? null
	});
	if (result.error) return actionFail(result.error);
	return { success: true };
}

export async function resolveWarningAction(context: PortalContext, formData: FormData) {
	const warningId = uuidOrNull(formData.get('warning_id'));
	const note = textField(formData, 'note');
	if (!warningId) return fail(400, { error: 'Invalid warning.' });
	const parsed = resolveSchema.safeParse({ note });
	if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Enter a resolution note.' });
	const result = await context.supabase.rpc('resolve_warning', { p_warning_id: warningId, p_note: parsed.data.note });
	if (result.error) return actionFail(result.error);
	return { success: true };
}

export async function cancelWarningAction(context: PortalContext, formData: FormData) {
	const warningId = uuidOrNull(formData.get('warning_id'));
	const reason = textField(formData, 'reason');
	if (!warningId) return fail(400, { error: 'Invalid warning.' });
	const parsed = cancelSchema.safeParse({ reason });
	if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Enter a cancellation reason.' });
	const result = await context.supabase.rpc('cancel_warning', { p_warning_id: warningId, p_reason: parsed.data.reason });
	if (result.error) return actionFail(result.error);
	return { success: true };
}

export async function archiveWarningAction(context: PortalContext, formData: FormData) {
	const warningId = uuidOrNull(formData.get('warning_id'));
	const reason = textField(formData, 'reason') || null;
	if (!warningId) return fail(400, { error: 'Invalid warning.' });
	const result = await context.supabase.rpc('archive_warning', { p_warning_id: warningId, p_reason: reason });
	if (result.error) return actionFail(result.error);
	return { success: true };
}

export async function updateWarningDetailsAction(context: PortalContext, formData: FormData) {
	const warningId = uuidOrNull(formData.get('warning_id'));
	const title = textField(formData, 'title');
	const reason = textField(formData, 'reason');
	const categoryId = uuidOrNull(formData.get('category_id'));
	const severityId = uuidOrNull(formData.get('severity_id'));
	const respondBy = textField(formData, 'respond_by') || null;
	const actionDeadline = textField(formData, 'action_deadline') || null;
	if (!warningId) return fail(400, { error: 'Invalid warning.' });
	const parsed = warningUpdateSchema.safeParse({ title, reason, category_id: categoryId, severity_id: severityId, respond_by: respondBy, action_deadline: actionDeadline });
	if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the details.' });
	const payload: Record<string, unknown> = {};
	if (parsed.data.title !== undefined) payload.title = parsed.data.title;
	if (parsed.data.reason !== undefined) payload.reason = parsed.data.reason;
	if (parsed.data.category_id !== undefined) payload.category_id = parsed.data.category_id;
	if (parsed.data.severity_id !== undefined) payload.severity_id = parsed.data.severity_id;
	if (parsed.data.respond_by !== undefined) payload.respond_by = parsed.data.respond_by;
	if (parsed.data.action_deadline !== undefined) payload.action_deadline = parsed.data.action_deadline;
	const result = await context.supabase.rpc('update_warning_details', { p_warning_id: warningId, p_payload: payload });
	if (result.error) return actionFail(result.error);
	return { success: true };
}

export async function addWarningRecipientsAction(context: PortalContext, formData: FormData) {
	const warningId = uuidOrNull(formData.get('warning_id'));
	if (!warningId) return fail(400, { error: 'Invalid warning.' });
	const recipientText = textField(formData, 'recipients_json');
	const recipientRaw = formData.getAll('recipients_json');
	let recipients: Array<{ recipient_type: RecipientType; student_id: string | null; faculty_id: string | null }> = [];
	const recipientStrings = (recipientText ? [recipientText, ...recipientRaw] : recipientRaw).filter((v): v is string => typeof v === 'string');
	for (const raw of recipientStrings) {
		try {
			const parsed = JSON.parse(raw);
			if (Array.isArray(parsed)) recipients.push(...parsed);
			else recipients.push(parsed);
		} catch {
			// ignore unparseable entries
		}
	}
	if (recipients.length === 0) return fail(400, { error: 'Select at least one recipient.' });
	const result = await context.supabase.rpc('add_warning_recipients', { p_warning_id: warningId, p_recipients: recipients });
	if (result.error) return actionFail(result.error);
	return { success: true, added: result.data };
}

export async function reviewSuggestionAction(context: PortalContext, formData: FormData) {
	const suggestionId = uuidOrNull(formData.get('suggestion_id'));
	const status = textField(formData, 'status');
	const remarks = textField(formData, 'remarks') || null;
	if (!suggestionId) return fail(400, { error: 'Invalid suggestion.' });
	const parsed = suggestionReviewSchema.safeParse({ status, remarks });
	if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the review decision.' });
	const result = await context.supabase.rpc('review_warning_suggestion', { p_suggestion_id: suggestionId, p_status: parsed.data.status, p_remarks: parsed.data.remarks });
	if (result.error) return actionFail(result.error);
	return { success: true };
}

export async function generateSuggestionsAction(context: PortalContext, formData: FormData) {
	const collegeId = uuidOrNull(formData.get('college_id'));
	const departmentId = uuidOrNull(formData.get('department_id'));
	const categoryId = uuidOrNull(formData.get('category_id'));
	const severityId = uuidOrNull(formData.get('severity_id'));
	const windowFrom = textField(formData, 'window_from') || null;
	const windowTo = textField(formData, 'window_to') || null;
	const thresholdPercent = textField(formData, 'threshold_percent') || '75';
	const minSessions = textField(formData, 'min_sessions') || '5';
	const payload: Record<string, unknown> = {
		college_id: collegeId, department_id: departmentId, category_id: categoryId,
		severity_id: severityId, window_from: windowFrom, window_to: windowTo,
		threshold_percent: thresholdPercent, min_sessions: minSessions
	};
	const result = await context.supabase.rpc('generate_attendance_warning_suggestions', { p_payload: payload });
	if (result.error) return actionFail(result.error);
	return { success: true, created: result.data };
}

// ---------------------------------------------------------------------------
// Master management actions (University Admin)
// ---------------------------------------------------------------------------

export async function upsertCategory(context: PortalContext, formData: FormData) {
	const id = uuidOrNull(formData.get('id'));
	const parsed = categorySchema.safeParse({
		name: textField(formData, 'name'),
		code: textField(formData, 'code'),
		description: textField(formData, 'description'),
		default_severity_id: uuidOrNull(formData.get('default_severity_id')),
		is_active: formData.get('is_active') === 'on'
	});
	if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the category details.' });
	let result;
	if (id) {
		result = await context.supabase.from('warning_categories').update({ ...parsed.data, updated_at: new Date().toISOString() }).eq('id', id).eq('university_id', context.university.id);
	} else {
		result = await context.supabase.from('warning_categories').insert({ ...parsed.data, university_id: context.university.id, created_by: context.user.id, updated_by: context.user.id });
	}
	if (result.error) return actionFail(result.error);
	return { success: true };
}

export async function deleteCategoryAction(context: PortalContext, formData: FormData) {
	const id = uuidOrNull(formData.get('id'));
	if (!id) return fail(400, { error: 'Invalid category.' });
	const result = await context.supabase.from('warning_categories').update({ is_active: false, updated_at: new Date().toISOString() }).eq('id', id).eq('university_id', context.university.id);
	if (result.error) return actionFail(result.error);
	return { success: true };
}

export async function upsertSeverity(context: PortalContext, formData: FormData) {
	const id = uuidOrNull(formData.get('id'));
	const parsed = severitySchema.safeParse({
		name: textField(formData, 'name'),
		code: textField(formData, 'code'),
		weight: textField(formData, 'weight'),
		color: textField(formData, 'color'),
		description: textField(formData, 'description'),
		is_active: formData.get('is_active') === 'on'
	});
	if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the severity details.' });
	let result;
	if (id) {
		result = await context.supabase.from('warning_severity_levels').update({ ...parsed.data, updated_at: new Date().toISOString() }).eq('id', id).eq('university_id', context.university.id);
	} else {
		result = await context.supabase.from('warning_severity_levels').insert({ ...parsed.data, university_id: context.university.id, created_by: context.user.id, updated_by: context.user.id });
	}
	if (result.error) return actionFail(result.error);
	return { success: true };
}

export async function deleteSeverityAction(context: PortalContext, formData: FormData) {
	const id = uuidOrNull(formData.get('id'));
	if (!id) return fail(400, { error: 'Invalid severity.' });
	const result = await context.supabase.from('warning_severity_levels').update({ is_active: false, updated_at: new Date().toISOString() }).eq('id', id).eq('university_id', context.university.id);
	if (result.error) return actionFail(result.error);
	return { success: true };
}

export async function upsertTemplate(context: PortalContext, formData: FormData) {
	const id = uuidOrNull(formData.get('id'));
	const parsed = templateSchema.safeParse({
		name: textField(formData, 'name'),
		code: textField(formData, 'code'),
		language: textField(formData, 'language'),
		category_id: uuidOrNull(formData.get('category_id')),
		severity_id: uuidOrNull(formData.get('severity_id')),
		subject_template: textField(formData, 'subject_template'),
		body_template: textField(formData, 'body_template'),
		is_active: formData.get('is_active') === 'on'
	});
	if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the template details.' });
	const insert = { ...parsed.data, university_id: context.university.id, created_by: context.user.id, updated_by: context.user.id, version: 1 };
	let result;
	if (id) {
		result = await context.supabase.from('warning_templates').update({ ...parsed.data, updated_at: new Date().toISOString() }).eq('id', id).eq('university_id', context.university.id);
	} else {
		result = await context.supabase.from('warning_templates').insert(insert);
	}
	if (result.error) return actionFail(result.error);
	return { success: true };
}

export async function deleteTemplateAction(context: PortalContext, formData: FormData) {
	const id = uuidOrNull(formData.get('id'));
	if (!id) return fail(400, { error: 'Invalid template.' });
	const result = await context.supabase.from('warning_templates').update({ is_active: false, updated_at: new Date().toISOString() }).eq('id', id).eq('university_id', context.university.id);
	if (result.error) return actionFail(result.error);
	return { success: true };
}

export async function upsertSettings(context: PortalContext, formData: FormData) {
	const parsed = settingsSchema.safeParse({
		default_due_days: textField(formData, 'default_due_days'),
		reminder_days: textField(formData, 'reminder_days'),
		max_file_size_bytes: textField(formData, 'max_file_size_bytes'),
		allow_recipient_documents: formData.get('allow_recipient_documents') === 'on',
		notifications_enabled: formData.get('notifications_enabled') === 'on',
		escalation_enabled: formData.get('escalation_enabled') === 'on'
	});
	if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the settings.' });
	const exists = await context.supabase.from('warning_settings').select('university_id').eq('university_id', context.university.id).maybeSingle();
	if (exists.error) throw exists.error;
	let result;
	if (exists.data) {
		result = await context.supabase.from('warning_settings').update({ ...parsed.data, updated_by: context.user.id, updated_at: new Date().toISOString() }).eq('university_id', context.university.id);
	} else {
		result = await context.supabase.from('warning_settings').insert({ ...parsed.data, university_id: context.university.id });
	}
	if (result.error) return actionFail(result.error);
	return { success: true };
}

export async function upsertEscalationRule(context: PortalContext, formData: FormData) {
	const id = uuidOrNull(formData.get('id'));
	const parsed = escalationRuleSchema.safeParse({
		name: textField(formData, 'name'),
		trigger_type: textField(formData, 'trigger_type'),
		threshold_days: textField(formData, 'threshold_days'),
		threshold_count: textField(formData, 'threshold_count'),
		escalate_to_role: textField(formData, 'escalate_to_role'),
		category_id: uuidOrNull(formData.get('category_id')),
		severity_id: uuidOrNull(formData.get('severity_id')),
		description: textField(formData, 'description'),
		is_active: formData.get('is_active') === 'on'
	});
	if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the rule details.' });
	let result;
	if (id) {
		result = await context.supabase.from('warning_escalation_rules').update({ ...parsed.data, updated_at: new Date().toISOString() }).eq('id', id).eq('university_id', context.university.id);
	} else {
		result = await context.supabase.from('warning_escalation_rules').insert({ ...parsed.data, university_id: context.university.id, created_by: context.user.id, updated_by: context.user.id });
	}
	if (result.error) return actionFail(result.error);
	return { success: true };
}

export async function deleteEscalationRuleAction(context: PortalContext, formData: FormData) {
	const id = uuidOrNull(formData.get('id'));
	if (!id) return fail(400, { error: 'Invalid rule.' });
	const result = await context.supabase.from('warning_escalation_rules').update({ is_active: false, updated_at: new Date().toISOString() }).eq('id', id).eq('university_id', context.university.id);
	if (result.error) return actionFail(result.error);
	return { success: true };
}

// ---------------------------------------------------------------------------
// CSV export helper (role-scoped rows are fetched by the caller)
// ---------------------------------------------------------------------------

export function warningsToCsv(rows: WarningRow[], columns: Array<{ key: keyof WarningRow; label: string }>): string {
	const header = columns.map((c) => c.label).join(',');
	const body = rows.map((row) => columns.map((c) => csvEscape(row[c.key])).join(',')).join('\n');
	return `${header}\n${body}\n`;
}
