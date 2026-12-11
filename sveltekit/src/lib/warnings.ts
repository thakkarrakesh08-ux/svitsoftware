export const PORTAL_ROLES = ['university_admin', 'principal', 'hod', 'faculty', 'student'] as const;
export type PortalRole = (typeof PORTAL_ROLES)[number];

export const MANAGER_ROLES: PortalRole[] = ['university_admin', 'principal', 'hod'];
export const RECIPIENT_ROLES: PortalRole[] = ['faculty', 'student'];

export const WARNING_STATUSES = [
	'draft',
	'issued',
	'viewed',
	'acknowledged',
	'responded',
	'replied',
	'escalated',
	'resolved',
	'cancelled',
	'archived',
	'expired'
] as const;

export const RECIPIENT_STATUSES = ['pending', 'viewed', 'acknowledged', 'replied', 'resolved'] as const;

export const WARNING_LANGUAGES = [
	{ value: 'en', label: 'English' },
	{ value: 'gu', label: 'ગુજરાતી (Gujarati)' }
] as const;

export const TEMPLATE_VARIABLES = [
	'recipient_name',
	'recipient_code',
	'warning_number',
	'warning_title',
	'warning_reason',
	'category',
	'severity',
	'issued_date',
	'due_date',
	'college_name',
	'college_address',
	'department_name',
	'university_name',
	'issuer_name',
	'issuer_designation'
] as const;

export const WARNING_REPORTS = [
	{ key: 'student_register', label: 'Student register' },
	{ key: 'faculty_register', label: 'Faculty register' },
	{ key: 'department', label: 'Department report' },
	{ key: 'college', label: 'College report' },
	{ key: 'hod', label: 'HOD report' },
	{ key: 'category', label: 'Category report' },
	{ key: 'severity', label: 'Severity report' },
	{ key: 'pending', label: 'Pending warnings' },
	{ key: 'overdue', label: 'Overdue warnings' },
	{ key: 'escalation', label: 'Escalation report' },
	{ key: 'reply', label: 'Reply report' },
	{ key: 'resolution', label: 'Resolution report' },
	{ key: 'repeated', label: 'Repeated warnings' }
] as const;

export type WarningReportKey = (typeof WARNING_REPORTS)[number]['key'];

export function isWarningReportKey(value: string): value is WarningReportKey {
	return WARNING_REPORTS.some((report) => report.key === value);
}

export function isPortalRole(value: string | undefined | null): value is PortalRole {
	return !!value && (PORTAL_ROLES as readonly string[]).includes(value);
}

export function isManagerRole(role: PortalRole | string | null | undefined) {
	return !!role && (MANAGER_ROLES as readonly string[]).includes(role);
}

export function isRecipientRole(role: PortalRole | string | null | undefined) {
	return !!role && (RECIPIENT_ROLES as readonly string[]).includes(role);
}

export function portalBase(role: PortalRole) {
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
}

export function warningLanding(role: PortalRole) {
	return `${portalBase(role)}/warnings`;
}

export function roleLabel(role: PortalRole | string | null | undefined) {
	switch (role) {
		case 'university_admin':
			return 'University Admin';
		case 'principal':
			return 'Principal';
		case 'hod':
			return 'Head of Department';
		case 'faculty':
			return 'Faculty';
		case 'student':
			return 'Student';
		default:
			return 'User';
	}
}

export function warningStatusLabel(status: string) {
	switch (status) {
		case 'draft':
			return 'Draft';
		case 'issued':
			return 'Issued';
		case 'viewed':
			return 'Viewed';
		case 'acknowledged':
			return 'Acknowledged';
		case 'responded':
			return 'Responded';
		case 'replied':
			return 'Replied';
		case 'escalated':
			return 'Escalated';
		case 'resolved':
			return 'Resolved';
		case 'cancelled':
			return 'Cancelled';
		case 'archived':
			return 'Archived';
		case 'expired':
			return 'Expired';
		default:
			return status;
	}
}

export function warningStatusTone(status: string) {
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
	return new Intl.DateTimeFormat('en', {
		dateStyle: 'medium',
		timeStyle: 'short',
		timeZone: 'UTC'
	}).format(date);
}

export function isOverdue(respondBy: string | null | undefined, status: string | null | undefined) {
	if (!respondBy) return false;
	if (status && ['resolved', 'cancelled', 'archived', 'expired'].includes(status)) return false;
	const due = new Date(`${respondBy}T23:59:59Z`);
	return due.getTime() < Date.now();
}

export function renderTemplateClient(template: string, variables: Record<string, string | null | undefined>) {
	return template.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (match, key: string) => {
		if (!(key in variables)) return match;
		return String(variables[key] ?? '');
	});
}

export function templateVariablesForPreview(variables: Record<string, string | null | undefined>) {
	return TEMPLATE_VARIABLES.map((key) => ({ key, value: String(variables[key] ?? '') }));
}
