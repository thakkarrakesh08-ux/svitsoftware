import { describe, it, expect } from 'vitest';
import {
	warningStatusLabel,
	warningStatusTone,
	recipientStatusTone,
	formatWarningDate,
	formatWarningDateTime,
	isOverdue
} from '../../lib/shared/warnings-utils';

describe('warningStatusLabel', () => {
	it('returns correct label for each status', () => {
		expect(warningStatusLabel('draft')).toBe('Draft');
		expect(warningStatusLabel('issued')).toBe('Issued');
		expect(warningStatusLabel('viewed')).toBe('Viewed');
		expect(warningStatusLabel('acknowledged')).toBe('Acknowledged');
		expect(warningStatusLabel('responded')).toBe('Responded');
		expect(warningStatusLabel('replied')).toBe('Replied');
		expect(warningStatusLabel('escalated')).toBe('Escalated');
		expect(warningStatusLabel('resolved')).toBe('Resolved');
		expect(warningStatusLabel('cancelled')).toBe('Cancelled');
		expect(warningStatusLabel('archived')).toBe('Archived');
		expect(warningStatusLabel('expired')).toBe('Expired');
	});

	it('returns the raw string for unknown statuses', () => {
		expect(warningStatusLabel('unknown_status')).toBe('unknown_status');
	});
});

describe('warningStatusTone', () => {
	it('returns active for resolved', () => {
		expect(warningStatusTone('resolved')).toBe('active');
	});

	it('returns inactive for cancelled, archived, expired', () => {
		expect(warningStatusTone('cancelled')).toBe('inactive');
		expect(warningStatusTone('archived')).toBe('inactive');
		expect(warningStatusTone('expired')).toBe('inactive');
	});

	it('returns danger for escalated', () => {
		expect(warningStatusTone('escalated')).toBe('danger');
	});

	it('returns pending for issued, viewed', () => {
		expect(warningStatusTone('issued')).toBe('pending');
		expect(warningStatusTone('viewed')).toBe('pending');
	});

	it('returns info for acknowledged, replied, responded', () => {
		expect(warningStatusTone('acknowledged')).toBe('info');
		expect(warningStatusTone('replied')).toBe('info');
		expect(warningStatusTone('responded')).toBe('info');
	});

	it('returns empty string for unknown status', () => {
		expect(warningStatusTone('unknown')).toBe('');
	});
});

describe('recipientStatusTone', () => {
	it('returns active for resolved', () => {
		expect(recipientStatusTone('resolved')).toBe('active');
	});

	it('returns inactive for pending', () => {
		expect(recipientStatusTone('pending')).toBe('inactive');
	});

	it('returns info for replied, acknowledged', () => {
		expect(recipientStatusTone('replied')).toBe('info');
		expect(recipientStatusTone('acknowledged')).toBe('info');
	});

	it('returns empty string for unknown status', () => {
		expect(recipientStatusTone('unknown')).toBe('');
	});
});

describe('formatWarningDate', () => {
	it('returns em-dash for null/undefined/empty', () => {
		expect(formatWarningDate(null)).toBe('—');
		expect(formatWarningDate(undefined)).toBe('—');
		expect(formatWarningDate('')).toBe('—');
	});

	it('formats a valid date', () => {
		const result = formatWarningDate('2026-12-10T10:00:00Z');
		expect(result).toContain('2026');
	});

	it('returns the raw value for invalid dates', () => {
		expect(formatWarningDate('not-a-date')).toBe('not-a-date');
	});
});

describe('formatWarningDateTime', () => {
	it('returns em-dash for null/undefined/empty', () => {
		expect(formatWarningDateTime(null)).toBe('—');
		expect(formatWarningDateTime(undefined)).toBe('—');
		expect(formatWarningDateTime('')).toBe('—');
	});

	it('formats a valid date with time', () => {
		const result = formatWarningDateTime('2026-12-10T10:30:00Z');
		expect(result).toContain('2026');
		expect(result).toMatch(/\d/);
	});
});

describe('isOverdue', () => {
	it('returns false when no respond-by date', () => {
		expect(isOverdue(null, 'issued')).toBe(false);
		expect(isOverdue(undefined, 'issued')).toBe(false);
		expect(isOverdue('', 'issued')).toBe(false);
	});

	it('returns false for closed statuses', () => {
		expect(isOverdue('2020-01-01', 'resolved')).toBe(false);
		expect(isOverdue('2020-01-01', 'cancelled')).toBe(false);
		expect(isOverdue('2020-01-01', 'archived')).toBe(false);
		expect(isOverdue('2020-01-01', 'expired')).toBe(false);
	});

	it('returns true for past due date with open status', () => {
		expect(isOverdue('2020-01-01', 'issued')).toBe(true);
		expect(isOverdue('2020-01-01', 'viewed')).toBe(true);
	});

	it('returns false for future due date with open status', () => {
		expect(isOverdue('2099-12-31', 'issued')).toBe(false);
		expect(isOverdue('2099-12-31', 'viewed')).toBe(false);
	});
});
