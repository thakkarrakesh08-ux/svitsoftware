export type AssignmentRole = 'university_admin' | 'principal' | 'hod' | 'faculty';
export type AssignmentTypeCode = 'individual' | 'group' | 'department_wide' | 'college_wide' | 'university_wide';

export const ASSIGNMENT_TYPES: AssignmentTypeCode[] = [
	'individual',
	'group',
	'department_wide',
	'college_wide',
	'university_wide'
];

export const TERMINAL_RECIPIENT_STATUSES = ['approved', 'rejected', 'cancelled'] as const;

export const OPEN_RECIPIENT_STATUSES = [
	'scheduled',
	'assigned',
	'pending',
	'not_submitted',
	'acknowledged',
	'in_progress',
	'returned_for_revision',
	'more_information_required'
] as const;

export const SUBMITTED_RECIPIENT_STATUSES = [
	'submitted',
	'late_submitted',
	'resubmitted',
	'under_review'
] as const;

/** Permitted recipient status transitions (mirrors assignment_statuses seed). */
export const RECIPIENT_STATUS_TRANSITIONS: Record<string, string[]> = {
	draft: ['assigned'],
	scheduled: ['assigned', 'acknowledged', 'in_progress', 'cancelled', 'overdue'],
	assigned: ['acknowledged', 'in_progress', 'submitted', 'late_submitted', 'pending', 'not_submitted', 'cancelled', 'overdue'],
	acknowledged: ['in_progress', 'submitted', 'late_submitted', 'cancelled', 'overdue'],
	in_progress: ['submitted', 'late_submitted', 'cancelled', 'overdue'],
	pending: ['acknowledged', 'in_progress', 'submitted', 'late_submitted', 'cancelled', 'overdue'],
	not_submitted: ['acknowledged', 'in_progress', 'submitted', 'late_submitted', 'cancelled', 'overdue'],
	submitted: ['under_review', 'approved', 'rejected', 'returned_for_revision', 'more_information_required'],
	late_submitted: ['under_review', 'approved', 'rejected', 'returned_for_revision', 'more_information_required'],
	resubmitted: ['under_review', 'approved', 'rejected', 'returned_for_revision', 'more_information_required'],
	under_review: ['approved', 'rejected', 'returned_for_revision', 'more_information_required'],
	returned_for_revision: ['resubmitted', 'late_submitted', 'overdue', 'cancelled'],
	more_information_required: ['resubmitted', 'submitted', 'late_submitted', 'overdue'],
	overdue: ['late_submitted', 'resubmitted', 'acknowledged', 'in_progress', 'returned_for_revision', 'cancelled'],
	approved: ['assigned'],
	rejected: ['assigned'],
	cancelled: []
};

export type RecipientLike = {
	recipient_status: string;
	current_due_at?: string | null;
	revision_due_at?: string | null;
	is_overdue?: boolean;
	acknowledged_at?: string | null;
	started_at?: string | null;
};

export function isTerminalStatus(status: string | null | undefined): boolean {
	return !!status && (TERMINAL_RECIPIENT_STATUSES as readonly string[]).includes(status);
}

export function isOpenStatus(status: string | null | undefined): boolean {
	return !!status && (OPEN_RECIPIENT_STATUSES as readonly string[]).includes(status);
}

export function canTransition(from: string, to: string): boolean {
	if (from === to) return true;
	return (RECIPIENT_STATUS_TRANSITIONS[from] ?? []).includes(to);
}

export function effectiveDueAt(recipient: RecipientLike): string | null {
	if (
		(recipient.recipient_status === 'returned_for_revision' ||
			recipient.recipient_status === 'more_information_required') &&
		recipient.revision_due_at
	) {
		return recipient.revision_due_at;
	}
	return recipient.current_due_at ?? null;
}

/** Overdue is derived from timestamps, mirroring refresh_assignment_overdue(). */
export function isRecipientOverdue(recipient: RecipientLike, now: Date = new Date()): boolean {
	if (isTerminalStatus(recipient.recipient_status)) return false;
	if ((SUBMITTED_RECIPIENT_STATUSES as readonly string[]).includes(recipient.recipient_status)) return false;
	if (!isOpenStatus(recipient.recipient_status) && recipient.recipient_status !== 'overdue') return false;
	const due = effectiveDueAt(recipient);
	if (!due) return false;
	const dueTime = new Date(due).getTime();
	if (Number.isNaN(dueTime)) return false;
	return dueTime < now.getTime();
}

export function overdueDays(recipient: RecipientLike, now: Date = new Date()): number {
	if (!isRecipientOverdue(recipient, now)) return 0;
	const due = effectiveDueAt(recipient);
	if (!due) return 0;
	return Math.max(0, Math.floor((now.getTime() - new Date(due).getTime()) / 86_400_000));
}

/**
 * Derive the status a recipient should display right now. Stored status is
 * authoritative for submitted/terminal states; time-based states (scheduled,
 * overdue) are derived so dashboards are correct even before refresh runs.
 */
export function computeEffectiveStatus(
	recipient: RecipientLike,
	assignment: { status?: string | null; start_at?: string | null } | null | undefined,
	now: Date = new Date()
): string {
	if (assignment?.status === 'cancelled' || assignment?.status === 'archived') return 'cancelled';
	const status = recipient.recipient_status;
	if (isTerminalStatus(status) || (SUBMITTED_RECIPIENT_STATUSES as readonly string[]).includes(status)) {
		return status;
	}
	if (status === 'scheduled' && assignment?.start_at && new Date(assignment.start_at).getTime() <= now.getTime()) {
		return isRecipientOverdue({ ...recipient, recipient_status: 'assigned' }, now) ? 'overdue' : 'assigned';
	}
	if (isRecipientOverdue(recipient, now)) return 'overdue';
	return status;
}

export type AssignmentStats = {
	total: number;
	eligible: number;
	approved: number;
	submitted: number;
	lateSubmitted: number;
	inProgress: number;
	acknowledged: number;
	pending: number;
	notSubmitted: number;
	overdue: number;
	returned: number;
	rejected: number;
	cancelled: number;
	completionPercentage: number;
};

/**
 * Completion rule (configurable via assignment_settings.completion_rule):
 * `approved_over_eligible` = approved / recipients excluding cancelled.
 * `submitted_or_approved_over_eligible` also counts submitted work awaiting
 * review as complete-for-progress purposes.
 */
export function computeCompletionPercentage(
	statuses: string[],
	rule: string = 'approved_over_eligible'
): number {
	const eligible = statuses.filter((s) => s !== 'cancelled').length;
	if (eligible === 0) return 0;
	const numerator = statuses.filter((s) =>
		rule === 'submitted_or_approved_over_eligible'
			? (SUBMITTED_RECIPIENT_STATUSES as readonly string[]).includes(s) || s === 'approved'
			: s === 'approved'
	).length;
	return Math.round((numerator / eligible) * 1000) / 10;
}

export function computeAssignmentStats(
	recipients: RecipientLike[],
	rule: string = 'approved_over_eligible',
	now: Date = new Date()
): AssignmentStats {
	const effective = recipients.map((r) => computeEffectiveStatus(r, null, now));
	const count = (s: string) => effective.filter((x) => x === s).length;
	const submittedTotal =
		count('submitted') + count('late_submitted') + count('resubmitted') + count('under_review');
	return {
		total: recipients.length,
		eligible: effective.filter((s) => s !== 'cancelled').length,
		approved: count('approved'),
		submitted: submittedTotal,
		lateSubmitted: count('late_submitted'),
		inProgress: count('in_progress'),
		acknowledged: count('acknowledged'),
		pending: count('assigned') + count('pending') + count('scheduled') + count('acknowledged'),
		notSubmitted: count('not_submitted') + count('assigned') + count('pending') + count('scheduled'),
		overdue: count('overdue'),
		returned: count('returned_for_revision') + count('more_information_required'),
		rejected: count('rejected'),
		cancelled: count('cancelled'),
		completionPercentage: computeCompletionPercentage(effective, rule)
	};
}

export function canCreateAssignmentType(role: string, type: string): boolean {
	switch (role) {
		case 'university_admin':
			return (ASSIGNMENT_TYPES as string[]).includes(type);
		case 'principal':
			return type !== 'university_wide' && (ASSIGNMENT_TYPES as string[]).includes(type);
		case 'hod':
			return type === 'individual' || type === 'group' || type === 'department_wide';
		default:
			return false;
	}
}

export function validateSchedule(startAt: string, dueAt: string): string | null {
	const start = new Date(startAt).getTime();
	const due = new Date(dueAt).getTime();
	if (Number.isNaN(start) || Number.isNaN(due)) return 'Start and due date/time are required.';
	if (due <= start) return 'Due date/time must be after start date/time.';
	return null;
}

export function extensionOf(fileName: string): string {
	const clean = fileName.split(/[\\/]/).pop() ?? fileName;
	const dot = clean.lastIndexOf('.');
	if (dot < 0 || dot === clean.length - 1) return '';
	return clean.slice(dot + 1).toLowerCase();
}

export function normalizeExtensions(input: string): string[] {
	return Array.from(
		new Set(
			input
				.split(/[\s,]+/)
				.map((x) => x.trim().toLowerCase().replace(/^\./, ''))
				.filter(Boolean)
		)
	);
}

export function validateUpload(
	file: { name: string; size: number },
	rules: { allowedExtensions: string[]; maxBytes: number }
): string | null {
	if (file.size > rules.maxBytes) {
		return `File "${file.name}" exceeds the maximum allowed size of ${Math.round(rules.maxBytes / 1024)} KB.`;
	}
	if (rules.allowedExtensions.length > 0) {
		const ext = extensionOf(file.name);
		if (!rules.allowedExtensions.map((x) => x.toLowerCase()).includes(ext)) {
			return `File type "${ext ? '.' + ext : '(none)'}" is not allowed. Allowed: ${rules.allowedExtensions.join(', ')}.`;
		}
	}
	return null;
}

export function isLateSubmission(submittedAt: Date, dueAt: string | null | undefined): boolean {
	if (!dueAt) return false;
	const due = new Date(dueAt).getTime();
	return !Number.isNaN(due) && submittedAt.getTime() > due;
}

export function lateSubmissionDecision(args: {
	isLate: boolean;
	allowLate: boolean;
	hasExceptionReason: boolean;
	hasExceptionApprover: boolean;
}): 'on_time' | 'late_allowed' | 'late_exception' | 'blocked' {
	if (!args.isLate) return 'on_time';
	if (args.allowLate) return 'late_allowed';
	if (args.hasExceptionReason && args.hasExceptionApprover) return 'late_exception';
	return 'blocked';
}

/** Prevents a faculty member (or submitter) from reviewing their own work. */
export function canReviewSubmission(args: {
	recipientUserId: string;
	submittedBy: string;
	reviewerUserId: string;
}): boolean {
	return args.reviewerUserId !== args.recipientUserId && args.reviewerUserId !== args.submittedBy;
}

function dayBucket(iso: string): string {
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return iso;
	return d.toISOString().slice(0, 10);
}

/**
 * Stable identity of a scheduled reminder. Overdue reminders repeat per day,
 * so their key is bucketed by calendar day; other scheduled reminders key on
 * their exact scheduled timestamp.
 */
export function reminderDedupeKey(
	recipientId: string,
	reminderType: string,
	scheduledAt: string
): string {
	const bucket = reminderType === 'overdue' ? dayBucket(scheduledAt) : scheduledAt;
	return `${recipientId}|${reminderType}|${bucket}`;
}

export function isDuplicateReminder(
	existing: Array<{ reminder_type: string; scheduled_at: string | null }>,
	recipientId: string,
	reminderType: string,
	scheduledAt: string | null
): boolean {
	if (!scheduledAt) return false;
	const key = reminderDedupeKey(recipientId, reminderType, scheduledAt);
	return existing.some(
		(r) => r.scheduled_at !== null && reminderDedupeKey(recipientId, r.reminder_type, r.scheduled_at) === key
	);
}

export function parseReminderDays(input: string): number[] {
	const values = input
		.split(/[\s,]+/)
		.map((x) => Number.parseInt(x.trim(), 10))
		.filter((n) => Number.isInteger(n) && n >= 0 && n <= 365);
	return Array.from(new Set(values)).sort((a, b) => b - a);
}

export function formatRemainingTime(dueAt: string | null | undefined, now: Date = new Date()): string {
	if (!dueAt) return '—';
	const diff = new Date(dueAt).getTime() - now.getTime();
	if (Number.isNaN(diff)) return '—';
	const abs = Math.abs(diff);
	const days = Math.floor(abs / 86_400_000);
	const hours = Math.floor((abs % 86_400_000) / 3_600_000);
	const body = days > 0 ? `${days}d ${hours}h` : `${hours}h`;
	return diff < 0 ? `${body} overdue` : `${body} left`;
}

export function formatAssignmentDateTime(value: string | null | undefined): string {
	if (!value) return '—';
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return value;
	return new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(date);
}

export function recipientStatusLabel(status: string): string {
	const labels: Record<string, string> = {
		scheduled: 'Scheduled',
		assigned: 'Assigned',
		pending: 'Pending',
		not_submitted: 'Not Submitted',
		acknowledged: 'Acknowledged',
		in_progress: 'In Progress',
		submitted: 'Submitted',
		late_submitted: 'Late Submitted',
		resubmitted: 'Resubmitted',
		under_review: 'Under Review',
		returned_for_revision: 'Returned for Revision',
		more_information_required: 'More Information Required',
		approved: 'Approved',
		rejected: 'Rejected',
		overdue: 'Overdue',
		cancelled: 'Cancelled',
		draft: 'Draft'
	};
	return labels[status] ?? status;
}

export function recipientStatusTone(status: string): string {
	if (status === 'approved') return 'active';
	if (status === 'overdue' || status === 'rejected') return 'danger';
	if (status === 'cancelled' || status === 'draft') return 'inactive';
	if (status === 'late_submitted' || status === 'returned_for_revision') return 'danger';
	if (status === 'submitted' || status === 'resubmitted' || status === 'under_review') return 'info';
	if (status === 'pending' || status === 'assigned' || status === 'not_submitted') return 'pending';
	if (status === 'acknowledged' || status === 'in_progress') return 'info';
	return '';
}

export function eventTypeLabel(eventType: string): string {
	const labels: Record<string, string> = {
		created: 'Assignment Created',
		published: 'Assignment Published',
		assigned: 'Assigned',
		acknowledged: 'Acknowledged',
		work_started: 'Work Started',
		progress_updated: 'Progress Updated',
		document_uploaded: 'Document Uploaded',
		submission_saved: 'Draft Saved',
		submission_submitted: 'Submitted',
		late_submission: 'Late Submission',
		review_completed: 'Review Completed',
		returned_for_revision: 'Returned for Revision',
		resubmitted: 'Resubmitted',
		approved: 'Approved',
		rejected: 'Rejected',
		reminder_sent: 'Reminder Sent',
		escalated: 'Escalated',
		cancelled: 'Cancelled',
		reopened: 'Reopened',
		due_date_extended: 'Due Date Extended',
		instructions_updated: 'Instructions Updated',
		overdue: 'Marked Overdue'
	};
	return labels[eventType] ?? eventType.replace(/_/g, ' ');
}
