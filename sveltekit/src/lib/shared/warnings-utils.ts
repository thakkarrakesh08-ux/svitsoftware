export type WarningStatus = 'draft' | 'issued' | 'viewed' | 'acknowledged' | 'responded' | 'replied' | 'escalated' | 'resolved' | 'cancelled' | 'archived' | 'expired';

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
