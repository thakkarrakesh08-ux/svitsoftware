// Phase 13 shared proxy logic. Pure helpers mirroring the server-side SQL
// engine in migration 202612110024 (evaluate_proxy_candidate / allocation
// lifecycle). The database remains authoritative; these helpers power
// dashboard stats, status presentation and unit tests.

export const PROXY_STATUSES = [
	'Required',
	'Suggested',
	'Pending Approval',
	'Assigned',
	'Awaiting Acceptance',
	'Accepted',
	'Rejected',
	'Completed',
	'Cancelled',
	'Reassigned',
	'Unresolved'
] as const;
export type ProxyStatus = (typeof PROXY_STATUSES)[number];

export const PROXY_BLOCKING_STATUSES: readonly string[] = [
	'Pending Approval',
	'Assigned',
	'Awaiting Acceptance',
	'Accepted'
];

export const PROXY_TERMINAL_STATUSES: readonly string[] = [
	'Rejected',
	'Completed',
	'Cancelled',
	'Reassigned'
];

export const PROXY_OPEN_REQUIREMENT_STATUSES: readonly string[] = [
	'Required',
	'Suggested',
	'Pending Approval',
	'Assigned',
	'Awaiting Acceptance',
	'Accepted',
	'Unresolved'
];

export const SUBJECT_ELIGIBILITY_POLICIES = [
	'allocation_only',
	'allocation_or_same_subject',
	'any_faculty'
] as const;
export type SubjectEligibilityPolicy = (typeof SUBJECT_ELIGIBILITY_POLICIES)[number];

export const WORKLOAD_CALCULATION_METHODS = ['count_lectures', 'teaching_minutes'] as const;

export function proxyStatusTone(status: string): string {
	if (status === 'Accepted' || status === 'Completed') return 'active';
	if (status === 'Rejected' || status === 'Cancelled') return 'danger';
	if (status === 'Reassigned') return 'inactive';
	if (
		status === 'Pending Approval' ||
		status === 'Awaiting Acceptance' ||
		status === 'Required' ||
		status === 'Unresolved'
	)
		return 'pending';
	return 'info';
}

export function isProxyBlocking(status: string): boolean {
	return PROXY_BLOCKING_STATUSES.includes(status);
}

export function isProxyTerminal(status: string): boolean {
	return PROXY_TERMINAL_STATUSES.includes(status);
}

export function isOpenRequirement(status: string): boolean {
	return PROXY_OPEN_REQUIREMENT_STATUSES.includes(status);
}

export function processingStatusLabel(status: string): string {
	switch (status) {
		case 'Required':
			return 'Proxy required';
		case 'Suggested':
			return 'Suggestions ready';
		case 'Pending Approval':
			return 'Pending approval';
		case 'Assigned':
			return 'Assigned';
		case 'Awaiting Acceptance':
			return 'Awaiting acceptance';
		case 'Accepted':
			return 'Accepted';
		case 'Rejected':
			return 'Rejected';
		case 'Completed':
			return 'Completed';
		case 'Cancelled':
			return 'Cancelled';
		case 'Reassigned':
			return 'Reassigned';
		case 'Unresolved':
			return 'Unresolved';
		default:
			return status;
	}
}

export interface TimeRange {
	start: string; // HH:MM(:SS)
	end: string;
}

/** Minutes since midnight for an HH:MM(:SS) time string, or null. */
export function timeToMinutes(value: string | null | undefined): number | null {
	if (!value) return null;
	const m = /^(\d{1,2}):(\d{2})/.exec(value.trim());
	if (!m) return null;
	return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * Strict overlap used by the SQL engine: existing_start < requested_end
 * AND existing_end > requested_start. Back-to-back lectures (one ends
 * exactly when the other starts) do not overlap; any minimum-break rule
 * is a separate soft check in settings.
 */
export function timeRangesOverlap(a: TimeRange, b: TimeRange): boolean {
	const aStart = timeToMinutes(a.start);
	const aEnd = timeToMinutes(a.end);
	const bStart = timeToMinutes(b.start);
	const bEnd = timeToMinutes(b.end);
	if (aStart === null || aEnd === null || bStart === null || bEnd === null) return false;
	return aStart < bEnd && aEnd > bStart;
}

/** Gap in minutes between two non-overlapping ranges (0 when adjacent). */
export function gapMinutes(a: TimeRange, b: TimeRange): number | null {
	const aStart = timeToMinutes(a.start);
	const aEnd = timeToMinutes(a.end);
	const bStart = timeToMinutes(b.start);
	const bEnd = timeToMinutes(b.end);
	if (aStart === null || aEnd === null || bStart === null || bEnd === null) return null;
	if (aEnd <= bStart) return bStart - aEnd;
	if (bEnd <= aStart) return aStart - bEnd;
	return 0;
}

export function formatTimeRange(start: string | null | undefined, end: string | null | undefined): string {
	const s = (start ?? '').slice(0, 5);
	const e = (end ?? '').slice(0, 5);
	if (!s && !e) return 'Time not set';
	return `${s || '?'} - ${e || '?'}`;
}

export type ProxyAllocationLike = {
	allocation_status: string;
	proxy_date?: string | null;
	allocation_date?: string | null;
};

export interface ProxyStats {
	total: number;
	requirements: number;
	pendingApproval: number;
	awaitingAcceptance: number;
	accepted: number;
	completed: number;
	unresolved: number;
	cancelled: number;
	today: number;
	upcoming: number;
}

export function summarizeProxyStats(
	rows: ProxyAllocationLike[],
	todayIso: string,
	upcomingRequirements = 0
): ProxyStats {
	const stats: ProxyStats = {
		total: rows.length,
		requirements: upcomingRequirements,
		pendingApproval: 0,
		awaitingAcceptance: 0,
		accepted: 0,
		completed: 0,
		unresolved: 0,
		cancelled: 0,
		today: 0,
		upcoming: 0
	};
	for (const r of rows) {
		const date = (r.proxy_date ?? r.allocation_date ?? '').slice(0, 10);
		switch (r.allocation_status) {
			case 'Pending Approval':
				stats.pendingApproval += 1;
				break;
			case 'Awaiting Acceptance':
			case 'Assigned':
				stats.awaitingAcceptance += 1;
				break;
			case 'Accepted':
				stats.accepted += 1;
				break;
			case 'Completed':
				stats.completed += 1;
				break;
			case 'Cancelled':
				stats.cancelled += 1;
				break;
			case 'Unresolved':
				stats.unresolved += 1;
				break;
			default:
				break;
		}
		if (date === todayIso && isProxyBlocking(r.allocation_status)) stats.today += 1;
		if (date > todayIso && isProxyBlocking(r.allocation_status)) stats.upcoming += 1;
	}
	return stats;
}

export interface AllocationFormInput {
	proxyFacultyId: string;
	allocationReason: string;
	remarks: string;
	overrideType: string;
	overrideReason: string;
	isEmergency: boolean;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Client-side mirror of the allocation payload validation in SQL. */
export function validateAllocationForm(input: AllocationFormInput): string | null {
	if (!UUID_RE.test(input.proxyFacultyId)) return 'Select the proxy faculty member.';
	if (input.allocationReason.trim().length < 5)
		return 'Allocation reason is required (at least 5 characters).';
	if (input.overrideType.trim() && input.overrideReason.trim().length < 5)
		return 'An override reason (at least 5 characters) is required when using an override.';
	if (input.remarks.trim().length > 2000) return 'Remarks are too long.';
	return null;
}

export function validateDeclineReason(reason: string): string | null {
	if (reason.trim().length < 5) return 'A reason is required when declining a proxy (at least 5 characters).';
	return null;
}

export function canSubstitute(role: string | null): boolean {
	return role === 'hod' || role === 'principal' || role === 'university_admin';
}

export function canRespondToProxy(role: string | null): boolean {
	return role === 'faculty';
}
