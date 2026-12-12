/**
 * Phase 16 shared notification utilities (pure, unit-tested).
 * Mirrors the SQL helpers in migration 027 (notif_render_template,
 * notif_in_quiet_hours, retry backoff in complete_notification_delivery_job,
 * notif_can_communicate) so server and database agree.
 */

export const NOTIFICATION_CHANNELS = ['in_app', 'email', 'sms', 'push'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_PRIORITIES = ['low', 'normal', 'high', 'critical'] as const;
export type NotificationPriority = (typeof NOTIFICATION_PRIORITIES)[number];

export const NOTIFICATION_LANGUAGES = ['en', 'gu'] as const;

export const ANNOUNCEMENT_STATUSES = [
	'draft',
	'pending_approval',
	'approved',
	'scheduled',
	'published',
	'cancelled'
] as const;
export type AnnouncementStatus = (typeof ANNOUNCEMENT_STATUSES)[number];

export const DELIVERY_STATUSES = [
	'pending',
	'processing',
	'sent',
	'delivered',
	'failed',
	'cancelled',
	'retry_scheduled'
] as const;

const VAR_RE = /\{\{([a-zA-Z_][a-zA-Z0-9_]*)\}\}/g;

export function escapeHtml(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&#39;');
}

/**
 * Safe {{variable}} substitution. Values are data only: they are never
 * evaluated, and unknown variables render as empty strings (matching the
 * SQL notif_render_template). With html=true values are HTML-escaped.
 */
export function renderTemplate(
	template: string,
	variables: Record<string, unknown>,
	opts: { html?: boolean } = {}
): string {
	return template.replace(VAR_RE, (_m, key: string) => {
		const raw = variables[key];
		if (raw === null || raw === undefined) return '';
		const text = String(raw);
		return opts.html ? escapeHtml(text) : text;
	});
}

export function templateVariables(template: string): string[] {
	const names = new Set<string>();
	for (const m of template.matchAll(VAR_RE)) names.add(m[1]);
	return [...names].sort();
}

export function parseTimeToMinutes(value: string | null | undefined): number | null {
	if (!value) return null;
	const m = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(value.trim());
	if (!m) return null;
	const h = Number(m[1]);
	const min = Number(m[2]);
	if (h > 23 || min > 59) return null;
	return h * 60 + min;
}

function localMinutesInZone(date: Date, timeZone: string): number {
	const parts = new Intl.DateTimeFormat('en-GB', {
		timeZone,
		hour: '2-digit',
		minute: '2-digit',
		hour12: false
	}).formatToParts(date);
	const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24;
	const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
	return hour * 60 + minute;
}

/** Quiet-hours check honouring midnight wrap and the user's timezone. */
export function isInQuietHours(
	now: Date,
	timeZone: string,
	start: string | null | undefined,
	end: string | null | undefined
): boolean {
	const s = parseTimeToMinutes(start);
	const e = parseTimeToMinutes(end);
	if (s === null || e === null || s === e) return false;
	let t: number;
	try {
		t = localMinutesInZone(now, timeZone || 'Asia/Kolkata');
	} catch {
		t = localMinutesInZone(now, 'Asia/Kolkata');
	}
	if (s < e) return t >= s && t < e;
	return t >= s || t < e;
}

/** Next instant the quiet window ends (used to defer delivery jobs). */
export function quietHoursEnd(
	from: Date,
	timeZone: string,
	end: string | null | undefined
): Date {
	const e = parseTimeToMinutes(end);
	const tz = timeZone || 'Asia/Kolkata';
	if (e === null) {
		const d = new Date(from.getTime());
		d.setHours(d.getHours() + 1);
		return d;
	}
	// Step minute-by-minute in the target zone (bounded to 48h) until local
	// time is at/past the end and we are no longer inside the window.
	const cursor = new Date(from.getTime());
	for (let i = 0; i < 48 * 60; i++) {
		const local = localMinutesInZone(cursor, tz);
		if (local === e) return cursor;
		cursor.setTime(cursor.getTime() + 60000);
	}
	return new Date(from.getTime() + 60 * 60000);
}

/** Exponential-ish retry backoff in minutes, capped at 60 (mirrors the RPC). */
export function retryBackoffMinutes(attemptCount: number): number {
	const a = Math.max(1, Math.floor(attemptCount) || 1);
	return Math.min(60, 2 ** (a - 1));
}

export function shouldRetry(
	attemptCount: number,
	maxAttempts: number,
	retryable: boolean
): boolean {
	return retryable && attemptCount < Math.max(1, maxAttempts);
}

/** Stable idempotency/dedupe key for a source event + recipient (+channel). */
export function buildDedupeKey(parts: Array<string | number | null | undefined>): string {
	return parts.map((p) => encodeURIComponent(String(p ?? ''))).join(':');
}

export function isValidEmail(value: string | null | undefined): boolean {
	if (!value) return false;
	return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());
}

/** Normalizes Indian/international mobiles to E.164-ish digits; null if invalid. */
export function normalizeMobile(value: string | null | undefined): string | null {
	if (!value) return null;
	const digits = value.replace(/[^\d+]/g, '');
	if (/^\+91\d{10}$/.test(digits)) return digits;
	if (/^91\d{10}$/.test(digits)) return `+${digits}`;
	if (/^\d{10}$/.test(digits)) return `+91${digits}`;
	if (/^\+\d{8,15}$/.test(digits)) return digits;
	return null;
}

export function isGsm7Safe(message: string): boolean {
	return /^[\x20-\x7E\n\r]*$/.test(message);
}

export function smsSegments(message: string): number {
	if (!message) return 0;
	if (isGsm7Safe(message)) {
		return message.length <= 160 ? 1 : Math.ceil(message.length / 153);
	}
	return message.length <= 70 ? 1 : Math.ceil(message.length / 67);
}

export function validateSmsMessage(message: string, maxSegments = 6): string | null {
	if (!message.trim()) return 'SMS message is empty';
	if (smsSegments(message) > maxSegments) return `SMS exceeds ${maxSegments} segments`;
	return null;
}

export type RoleName = 'university_admin' | 'principal' | 'hod' | 'faculty' | 'student';

export interface CommunicateContext {
	sameCollege: boolean;
	sameDepartment: boolean;
	studentsCanMessageStaff: boolean;
}

/**
 * Pure mirror of SQL notif_can_communicate (role matrix only; scope/database
 * checks still happen server-side). Unknown roles cannot communicate.
 */
export function canCommunicateRoles(
	actor: string,
	other: string,
	ctx: CommunicateContext
): boolean {
	if (actor === other || !actor || !other) return false;
	if (actor === 'university_admin' || other === 'university_admin') return true;
	if (!ctx.sameCollege) return false;
	if (actor === 'principal') {
		return (
			other === 'hod' ||
			other === 'faculty' ||
			(other === 'student' && ctx.studentsCanMessageStaff)
		);
	}
	if (other === 'principal') {
		return (
			actor === 'hod' ||
			actor === 'faculty' ||
			(actor === 'student' && ctx.studentsCanMessageStaff)
		);
	}
	if (actor === 'hod') {
		return (
			(other === 'faculty' && ctx.sameDepartment) ||
			(other === 'student' && ctx.studentsCanMessageStaff && ctx.sameDepartment)
		);
	}
	if (other === 'hod') {
		return (
			(actor === 'faculty' && ctx.sameDepartment) ||
			(actor === 'student' && ctx.studentsCanMessageStaff && ctx.sameDepartment)
		);
	}
	if (
		(actor === 'faculty' && other === 'student') ||
		(actor === 'student' && other === 'faculty')
	) {
		return ctx.studentsCanMessageStaff && ctx.sameDepartment;
	}
	return false;
}

export type AnnouncementAction = 'submit' | 'approve' | 'reject' | 'publish' | 'schedule' | 'cancel';

/** Announcement workflow transitions (mirrors notif_announcement_transition). */
export function canTransitionAnnouncement(
	status: AnnouncementStatus,
	action: AnnouncementAction,
	requiresApproval: boolean
): boolean {
	switch (action) {
		case 'submit':
			return status === 'draft';
		case 'approve':
			return status === 'pending_approval' && requiresApproval;
		case 'reject':
			return status === 'pending_approval';
		case 'publish':
			return (
				(status === 'approved' || status === 'scheduled') ||
				(status === 'draft' && !requiresApproval)
			);
		case 'schedule':
			return status === 'draft' || status === 'approved';
		case 'cancel':
			return status !== 'published' && status !== 'cancelled';
		default:
			return false;
	}
}

export function parsePageParams(url: URL, defaultLimit = 25, maxLimit = 100): {
	page: number;
	limit: number;
	offset: number;
} {
	const rawPage = Number(url.searchParams.get('page') ?? '1');
	const rawLimit = Number(url.searchParams.get('limit') ?? String(defaultLimit));
	const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
	const limit =
		Number.isFinite(rawLimit) && rawLimit >= 1
			? Math.min(Math.floor(rawLimit), maxLimit)
			: defaultLimit;
	return { page, limit, offset: (page - 1) * limit };
}

export function isValidPushSubscription(value: unknown): value is {
	endpoint: string;
	keys: { p256dh: string; auth: string };
} {
	if (!value || typeof value !== 'object') return false;
	const v = value as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
	if (typeof v.endpoint !== 'string') return false;
	try {
		if (new URL(v.endpoint).protocol !== 'https:') return false;
	} catch {
		return false;
	}
	return (
		typeof v.keys?.p256dh === 'string' &&
		v.keys.p256dh.length >= 20 &&
		typeof v.keys.auth === 'string' &&
		v.keys.auth.length >= 8
	);
}

/** Mandatory institutional notifications ignore user opt-outs and quiet hours. */
export function isMandatoryNotification(input: {
	priority?: string | null;
	eventCode?: string | null;
	categoryCode?: string | null;
	mandatoryEventCodes?: string[];
	mandatoryCategoryCodes?: string[];
	registryMandatory?: boolean;
}): boolean {
	if (input.priority === 'critical') return true;
	if (input.registryMandatory) return true;
	if (input.eventCode && (input.mandatoryEventCodes ?? []).includes(input.eventCode)) return true;
	if (
		input.categoryCode &&
		(input.mandatoryCategoryCodes ?? []).includes(input.categoryCode.toUpperCase())
	)
		return true;
	return false;
}
