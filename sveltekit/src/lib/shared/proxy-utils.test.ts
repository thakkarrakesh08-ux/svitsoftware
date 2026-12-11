import { describe, expect, it } from 'vitest';
import {
	formatTimeRange,
	gapMinutes,
	isOpenRequirement,
	isProxyBlocking,
	isProxyTerminal,
	processingStatusLabel,
	proxyStatusTone,
	summarizeProxyStats,
	timeRangesOverlap,
	timeToMinutes,
	validateAllocationForm,
	validateDeclineReason
} from './proxy-utils';

describe('time helpers', () => {
	it('parses HH:MM and HH:MM:SS', () => {
		expect(timeToMinutes('10:30')).toBe(630);
		expect(timeToMinutes('09:05:45')).toBe(545);
		expect(timeToMinutes('')).toBeNull();
		expect(timeToMinutes(null)).toBeNull();
		expect(timeToMinutes('soon')).toBeNull();
	});

	it('strict overlap: back-to-back is allowed', () => {
		const req = { start: '10:00', end: '11:00' };
		expect(timeRangesOverlap(req, { start: '11:00', end: '12:00' })).toBe(false);
		expect(timeRangesOverlap(req, { start: '09:00', end: '10:00' })).toBe(false);
		expect(timeRangesOverlap(req, { start: '10:30', end: '11:30' })).toBe(true);
		expect(timeRangesOverlap(req, { start: '09:30', end: '10:30' })).toBe(true);
		expect(timeRangesOverlap(req, { start: '10:00', end: '11:00' })).toBe(true);
		expect(timeRangesOverlap(req, { start: '10:15', end: '10:45' })).toBe(true);
	});

	it('gap minutes: adjacent=0, separated=distance, overlapping=0', () => {
		expect(gapMinutes({ start: '10:00', end: '11:00' }, { start: '11:00', end: '12:00' })).toBe(0);
		expect(gapMinutes({ start: '10:00', end: '11:00' }, { start: '11:30', end: '12:00' })).toBe(30);
		expect(gapMinutes({ start: '11:30', end: '12:00' }, { start: '10:00', end: '11:00' })).toBe(30);
		expect(gapMinutes({ start: '10:00', end: '11:00' }, { start: '10:30', end: '11:30' })).toBe(0);
	});

	it('formats ranges', () => {
		expect(formatTimeRange('10:00:00', '11:00:00')).toBe('10:00 - 11:00');
		expect(formatTimeRange(null, null)).toBe('Time not set');
	});
});

describe('status classification', () => {
	it('blocking statuses occupy the faculty slot', () => {
		for (const s of ['Pending Approval', 'Assigned', 'Awaiting Acceptance', 'Accepted'])
			expect(isProxyBlocking(s)).toBe(true);
		for (const s of ['Required', 'Suggested', 'Rejected', 'Completed', 'Cancelled', 'Reassigned'])
			expect(isProxyBlocking(s)).toBe(false);
	});

	it('terminal statuses close the lifecycle', () => {
		expect(isProxyTerminal('Completed')).toBe(true);
		expect(isProxyTerminal('Cancelled')).toBe(true);
		expect(isProxyTerminal('Accepted')).toBe(false);
	});

	it('open requirement statuses can still be allocated', () => {
		expect(isOpenRequirement('Suggested')).toBe(true);
		expect(isOpenRequirement('Unresolved')).toBe(true);
		expect(isOpenRequirement('Completed')).toBe(false);
	});

	it('tones and labels', () => {
		expect(proxyStatusTone('Accepted')).toBe('active');
		expect(proxyStatusTone('Rejected')).toBe('danger');
		expect(proxyStatusTone('Awaiting Acceptance')).toBe('pending');
		expect(processingStatusLabel('Awaiting Acceptance')).toBe('Awaiting acceptance');
		expect(processingStatusLabel('Required')).toBe('Proxy required');
	});
});

describe('summarizeProxyStats', () => {
	it('counts queue buckets and today/upcoming blocking allocations', () => {
		const rows = [
			{ allocation_status: 'Pending Approval', proxy_date: '2026-12-21' },
			{ allocation_status: 'Awaiting Acceptance', proxy_date: '2026-12-21' },
			{ allocation_status: 'Accepted', allocation_date: '2026-12-22' },
			{ allocation_status: 'Completed', proxy_date: '2026-12-20' },
			{ allocation_status: 'Cancelled', proxy_date: '2026-12-21' }
		];
		const stats = summarizeProxyStats(rows, '2026-12-21', 3);
		expect(stats.total).toBe(5);
		expect(stats.pendingApproval).toBe(1);
		expect(stats.awaitingAcceptance).toBe(1);
		expect(stats.accepted).toBe(1);
		expect(stats.completed).toBe(1);
		expect(stats.cancelled).toBe(1);
		expect(stats.today).toBe(2);
		expect(stats.upcoming).toBe(1);
		expect(stats.requirements).toBe(3);
	});
});

describe('form validation mirrors SQL rules', () => {
	const base = {
		proxyFacultyId: '61000000-0000-0000-0000-000000000002',
		allocationReason: 'Covers the lecture',
		remarks: '',
		overrideType: '',
		overrideReason: '',
		isEmergency: false
	};

	it('accepts a complete payload', () => {
		expect(validateAllocationForm(base)).toBeNull();
	});

	it('requires a faculty and a >=5 char reason', () => {
		expect(validateAllocationForm({ ...base, proxyFacultyId: '' })).toMatch(/proxy faculty/);
		expect(validateAllocationForm({ ...base, allocationReason: 'cover' })).toMatch(/Allocation reason/);
	});

	it('override requires its own reason', () => {
		expect(
			validateAllocationForm({ ...base, overrideType: 'Cross Department', overrideReason: 'short' })
		).toMatch(/override reason/);
		expect(
			validateAllocationForm({ ...base, overrideType: 'Cross Department', overrideReason: 'No one else is free' })
		).toBeNull();
	});

	it('decline requires a reason', () => {
		expect(validateDeclineReason('')).toMatch(/declining/);
		expect(validateDeclineReason('Clash with my lab session')).toBeNull();
	});
});
