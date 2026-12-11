import { describe, expect, it } from 'vitest';
import {
	canCreateAssignmentType,
	canReviewSubmission,
	canTransition,
	computeAssignmentStats,
	computeCompletionPercentage,
	computeEffectiveStatus,
	extensionOf,
	isDuplicateReminder,
	isLateSubmission,
	isRecipientOverdue,
	lateSubmissionDecision,
	normalizeExtensions,
	overdueDays,
	parseReminderDays,
	reminderDedupeKey,
	validateSchedule,
	validateUpload
} from '../../lib/shared/assignment-utils';

const NOW = new Date('2026-12-11T12:00:00Z');

describe('role-based assignment type limits', () => {
	it('HOD can create individual/group/department-wide only', () => {
		expect(canCreateAssignmentType('hod', 'individual')).toBe(true);
		expect(canCreateAssignmentType('hod', 'group')).toBe(true);
		expect(canCreateAssignmentType('hod', 'department_wide')).toBe(true);
		expect(canCreateAssignmentType('hod', 'college_wide')).toBe(false);
		expect(canCreateAssignmentType('hod', 'university_wide')).toBe(false);
	});

	it('Principal cannot create university-wide; faculty cannot create any', () => {
		expect(canCreateAssignmentType('principal', 'college_wide')).toBe(true);
		expect(canCreateAssignmentType('principal', 'university_wide')).toBe(false);
		expect(canCreateAssignmentType('faculty', 'individual')).toBe(false);
		expect(canCreateAssignmentType('university_admin', 'university_wide')).toBe(true);
	});
});

describe('schedule validation', () => {
	it('rejects due before start and invalid dates', () => {
		expect(validateSchedule('2026-12-10T10:00:00Z', '2026-12-10T09:00:00Z')).toBeTruthy();
		expect(validateSchedule('', '2026-12-10T09:00:00Z')).toBeTruthy();
		expect(validateSchedule('2026-12-10T09:00:00Z', '2026-12-10T10:00:00Z')).toBeNull();
	});
});

describe('overdue derivation', () => {
	it('open recipient past due is overdue; submitted/approved/cancelled are not', () => {
		const past = { recipient_status: 'in_progress', current_due_at: '2026-12-10T12:00:00Z' };
		expect(isRecipientOverdue(past, NOW)).toBe(true);
		expect(overdueDays(past, NOW)).toBe(1);
		expect(isRecipientOverdue({ ...past, recipient_status: 'submitted' }, NOW)).toBe(false);
		expect(isRecipientOverdue({ ...past, recipient_status: 'approved' }, NOW)).toBe(false);
		expect(isRecipientOverdue({ ...past, recipient_status: 'cancelled' }, NOW)).toBe(false);
		expect(isRecipientOverdue({ ...past, current_due_at: '2026-12-20T12:00:00Z' }, NOW)).toBe(false);
	});

	it('revision deadline drives overdue for returned work', () => {
		const returned = {
			recipient_status: 'returned_for_revision',
			current_due_at: '2026-12-20T12:00:00Z',
			revision_due_at: '2026-12-10T12:00:00Z'
		};
		expect(isRecipientOverdue(returned, NOW)).toBe(true);
		expect(computeEffectiveStatus(returned, { status: 'published' }, NOW)).toBe('overdue');
	});

	it('cancelled assignments are never overdue; scheduled becomes assigned after start', () => {
		expect(
			computeEffectiveStatus(
				{ recipient_status: 'in_progress', current_due_at: '2026-12-10T12:00:00Z' },
				{ status: 'cancelled' },
				NOW
			)
		).toBe('cancelled');
		expect(
			computeEffectiveStatus(
				{ recipient_status: 'scheduled', current_due_at: '2026-12-20T12:00:00Z' },
				{ status: 'published', start_at: '2026-12-11T08:00:00Z' },
				NOW
			)
		).toBe('assigned');
	});
});

describe('completion percentage', () => {
	it('approved_over_eligible excludes cancelled', () => {
		expect(computeCompletionPercentage(['approved', 'approved', 'in_progress', 'cancelled'])).toBe(66.7);
		expect(computeCompletionPercentage(['cancelled', 'cancelled'])).toBe(0);
		expect(computeCompletionPercentage([])).toBe(0);
	});

	it('stats count approved as complete, not pending', () => {
		const stats = computeAssignmentStats([
			{ recipient_status: 'approved', current_due_at: '2026-12-10T12:00:00Z' },
			{ recipient_status: 'in_progress', current_due_at: '2026-12-20T12:00:00Z' },
			{ recipient_status: 'assigned', current_due_at: '2026-12-09T12:00:00Z' },
			{ recipient_status: 'assigned', current_due_at: '2026-12-25T12:00:00Z' }
		], 'approved_over_eligible', NOW);
		expect(stats.approved).toBe(1);
		expect(stats.overdue).toBe(1);
		expect(stats.completionPercentage).toBe(25);
		expect(stats.pending).toBe(1);
	});
});

describe('transitions and review guard', () => {
	it('blocks invalid jumps and terminal edits', () => {
		expect(canTransition('assigned', 'acknowledged')).toBe(true);
		expect(canTransition('approved', 'submitted')).toBe(false);
		expect(canTransition('returned_for_revision', 'resubmitted')).toBe(true);
		expect(canTransition('in_progress', 'approved')).toBe(false);
	});

	it('faculty cannot approve own submission', () => {
		expect(canReviewSubmission({ recipientUserId: 'f1', submittedBy: 'f1', reviewerUserId: 'f1' })).toBe(false);
		expect(canReviewSubmission({ recipientUserId: 'f1', submittedBy: 'f1', reviewerUserId: 'hod1' })).toBe(true);
	});
});

describe('late submission policy', () => {
	it('identifies late by timestamp and applies policy', () => {
		expect(isLateSubmission(new Date('2026-12-11T13:00:00Z'), '2026-12-11T12:00:00Z')).toBe(true);
		expect(isLateSubmission(new Date('2026-12-11T11:00:00Z'), '2026-12-11T12:00:00Z')).toBe(false);
		expect(lateSubmissionDecision({ isLate: true, allowLate: false, hasExceptionReason: false, hasExceptionApprover: false })).toBe('blocked');
		expect(lateSubmissionDecision({ isLate: true, allowLate: false, hasExceptionReason: true, hasExceptionApprover: true })).toBe('late_exception');
		expect(lateSubmissionDecision({ isLate: true, allowLate: true, hasExceptionReason: false, hasExceptionApprover: false })).toBe('late_allowed');
		expect(lateSubmissionDecision({ isLate: false, allowLate: false, hasExceptionReason: false, hasExceptionApprover: false })).toBe('on_time');
	});
});

describe('file validation', () => {
	it('rejects invalid types and oversize files', () => {
		expect(extensionOf('My File.PDF')).toBe('pdf');
		expect(extensionOf('archive.tar.gz')).toBe('gz');
		expect(extensionOf('noext')).toBe('');
		expect(normalizeExtensions('.pdf, DOCX pdf')).toEqual(['pdf', 'docx']);
		expect(validateUpload({ name: 'evil.exe', size: 10 }, { allowedExtensions: ['pdf'], maxBytes: 1000 })).toBeTruthy();
		expect(validateUpload({ name: 'big.pdf', size: 2000 }, { allowedExtensions: ['pdf'], maxBytes: 1000 })).toBeTruthy();
		expect(validateUpload({ name: 'ok.pdf', size: 10 }, { allowedExtensions: ['pdf'], maxBytes: 1000 })).toBeNull();
	});
});

describe('reminder de-duplication', () => {
	it('same scheduled reminder keys collide; different days do not (except overdue daily bucket)', () => {
		expect(reminderDedupeKey('r1', 'before_due', '2026-12-14T09:00:00Z')).toBe(
			reminderDedupeKey('r1', 'before_due', '2026-12-14T09:00:00Z')
		);
		const existing = [{ reminder_type: 'before_due', scheduled_at: '2026-12-14T09:00:00Z' }];
		expect(isDuplicateReminder(existing, 'r1', 'before_due', '2026-12-14T09:00:00Z')).toBe(true);
		expect(isDuplicateReminder(existing, 'r1', 'before_due', '2026-12-15T09:00:00Z')).toBe(false);
		const overdue = [{ reminder_type: 'overdue', scheduled_at: '2026-12-11T08:00:00Z' }];
		expect(isDuplicateReminder(overdue, 'r1', 'overdue', '2026-12-11T20:00:00Z')).toBe(true);
	});

	it('parses reminder schedules', () => {
		expect(parseReminderDays('3, 1, 0, 1')).toEqual([3, 1, 0]);
		expect(parseReminderDays('')).toEqual([]);
	});
});
