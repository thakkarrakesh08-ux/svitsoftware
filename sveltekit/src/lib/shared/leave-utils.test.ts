import { describe, expect, it } from 'vitest';
import {
	buildLeaveDays,
	buildMonthGrid,
	canActOnLeaveStep,
	computeProjectedBalance,
	isAbsentOn,
	isOfficialAbsence,
	leaveRangesOverlap,
	sessionsConflict,
	summarizeLeaveStats,
	validateLeaveRequest,
	type LeaveRange,
	type LeaveTypeRules
} from './leave-utils';

const RULES: LeaveTypeRules = {
	allowHalfDay: true,
	allowPastDateApplication: false,
	minimumNoticeDays: 1,
	maximumConsecutiveDays: 0,
	maximumDaysPerApplication: 0
};
const TODAY = '2026-12-11';

function validate(overrides: Partial<Parameters<typeof validateLeaveRequest>[0]> = {}, rules: LeaveTypeRules = RULES) {
	return validateLeaveRequest(
		{
			fromDate: '2026-12-21',
			toDate: '2026-12-21',
			startSession: 'full_day',
			endSession: 'full_day',
			isEmergency: false,
			totalUnits: 1,
			totalCalendarDays: 1,
			settingsAllowHalfDay: true,
			...overrides
		},
		rules,
		TODAY
	);
}

describe('leave day calculation', () => {
	it('single full day = 1.0, single half day = 0.5', () => {
		const full = buildLeaveDays({
			fromDate: '2026-12-21',
			toDate: '2026-12-21',
			startSession: 'full_day',
			endSession: 'full_day',
			holidays: new Set(),
			weeklyOffWeekdays: new Set([0]),
			countHolidaysAsLeave: false,
			countWeeklyOffAsLeave: false
		});
		expect(full.totalUnits).toBe(1);
		const half = buildLeaveDays({
			fromDate: '2026-12-21',
			toDate: '2026-12-21',
			startSession: 'second_half',
			endSession: 'second_half',
			holidays: new Set(),
			weeklyOffWeekdays: new Set([0]),
			countHolidaysAsLeave: false,
			countWeeklyOffAsLeave: false
		});
		expect(half.totalUnits).toBe(0.5);
		expect(half.days[0].session).toBe('second_half');
	});

	it('multiple days with first/last halves = 0.5 + 1 + 0.5', () => {
		const r = buildLeaveDays({
			fromDate: '2026-12-21',
			toDate: '2026-12-23',
			startSession: 'first_half',
			endSession: 'second_half',
			holidays: new Set(),
			weeklyOffWeekdays: new Set(),
			countHolidaysAsLeave: false,
			countWeeklyOffAsLeave: false
		});
		expect(r.totalUnits).toBe(2);
		expect(r.days.map((d) => d.units)).toEqual([0.5, 1, 0.5]);
	});

	it('holiday and weekly off are not counted unless settings say so', () => {
		// 2026-12-25 Fri (holiday), 2026-12-26 Sat, 2026-12-27 Sun (weekly off=0)
		const base = {
			fromDate: '2026-12-25',
			toDate: '2026-12-27',
			startSession: 'full_day' as const,
			endSession: 'full_day' as const,
			holidays: new Set(['2026-12-25']),
			weeklyOffWeekdays: new Set([0])
		};
		const notCounted = buildLeaveDays({ ...base, countHolidaysAsLeave: false, countWeeklyOffAsLeave: false });
		expect(notCounted.totalUnits).toBe(1);
		expect(notCounted.holidayDays).toBe(1);
		expect(notCounted.weeklyOffDays).toBe(1);
		expect(notCounted.countedDays).toBe(1);
		const counted = buildLeaveDays({ ...base, countHolidaysAsLeave: true, countWeeklyOffAsLeave: true });
		expect(counted.totalUnits).toBe(3);
	});
});

describe('leave validation', () => {
	it('single-day mismatched sessions rejected', () => {
		expect(validate({ startSession: 'first_half', endSession: 'second_half' })).toBeTruthy();
	});
	it('half day rejected when type/settings disable it', () => {
		expect(
			validate(
				{ startSession: 'first_half', endSession: 'first_half' },
				{ ...RULES, allowHalfDay: false }
			)
		).toBeTruthy();
		expect(validate({ startSession: 'first_half', endSession: 'first_half', settingsAllowHalfDay: false })).toBeTruthy();
	});
	it('past date rejected unless allowed or emergency', () => {
		expect(validate({ fromDate: '2026-12-10', toDate: '2026-12-10' })).toBeTruthy();
		expect(validate({ fromDate: '2026-12-10', toDate: '2026-12-10', isEmergency: true })).toBeNull();
		expect(
			validate({ fromDate: '2026-12-10', toDate: '2026-12-10' }, { ...RULES, allowPastDateApplication: true, minimumNoticeDays: 0 })
		).toBeNull();
	});
	it('minimum notice enforced, emergency bypasses', () => {
		const rules = { ...RULES, minimumNoticeDays: 5 };
		expect(validate({ fromDate: '2026-12-14', toDate: '2026-12-14' }, rules)).toBeTruthy();
		expect(validate({ fromDate: '2026-12-14', toDate: '2026-12-14', isEmergency: true }, rules)).toBeNull();
		expect(validate({ fromDate: '2026-12-16', toDate: '2026-12-16' }, rules)).toBeNull();
	});
	it('maximum consecutive and per-application limits enforced', () => {
		expect(
			validate(
				{ fromDate: '2026-12-21', toDate: '2026-12-25', totalCalendarDays: 5, totalUnits: 5 },
				{ ...RULES, maximumConsecutiveDays: 3 }
			)
		).toBeTruthy();
		expect(
			validate({ totalUnits: 4 }, { ...RULES, maximumDaysPerApplication: 3 })
		).toBeTruthy();
	});
	it('zero counted units rejected', () => {
		expect(validate({ totalUnits: 0 })).toBeTruthy();
	});
});

describe('overlap and session conflicts', () => {
	it('full day conflicts with any session; opposite halves do not conflict', () => {
		expect(sessionsConflict('full_day', 'first_half')).toBe(true);
		expect(sessionsConflict('full_day', 'second_half')).toBe(true);
		expect(sessionsConflict('first_half', 'first_half')).toBe(true);
		expect(sessionsConflict('second_half', 'second_half')).toBe(true);
		expect(sessionsConflict('first_half', 'second_half')).toBe(false);
	});
	it('range overlap is date based', () => {
		const a: LeaveRange = { fromDate: '2026-12-21', toDate: '2026-12-23', startSession: 'full_day', endSession: 'full_day' };
		const b: LeaveRange = { fromDate: '2026-12-23', toDate: '2026-12-24', startSession: 'full_day', endSession: 'full_day' };
		const c: LeaveRange = { fromDate: '2026-12-24', toDate: '2026-12-24', startSession: 'full_day', endSession: 'full_day' };
		expect(leaveRangesOverlap(a, b)).toBe(true);
		expect(leaveRangesOverlap(a, c)).toBe(false);
	});
});

describe('balance projection', () => {
	it('available = closing - pending; insufficient blocked', () => {
		const p = computeProjectedBalance({
			closingBalance: 12,
			pendingReserved: 2,
			requestedUnits: 11,
			negativeAllowed: false,
			maximumNegativeBalance: 0
		});
		expect(p.available).toBe(10);
		expect(p.projected).toBe(-1);
		expect(p.allowed).toBe(false);
	});
	it('negative allowed within limit, blocked beyond limit', () => {
		const within = computeProjectedBalance({
			closingBalance: 1,
			pendingReserved: 0,
			requestedUnits: 4,
			negativeAllowed: true,
			maximumNegativeBalance: 5
		});
		expect(within.projected).toBe(-3);
		expect(within.allowed).toBe(true);
		const beyond = computeProjectedBalance({
			closingBalance: 1,
			pendingReserved: 0,
			requestedUnits: 9,
			negativeAllowed: true,
			maximumNegativeBalance: 5
		});
		expect(beyond.allowed).toBe(false);
	});
});

describe('official absence + stats', () => {
	it('pending/rejected/cancelled are not official absences', () => {
		expect(isOfficialAbsence('approved')).toBe(true);
		expect(isOfficialAbsence('cancellation_requested')).toBe(true);
		expect(isOfficialAbsence('pending')).toBe(false);
		expect(isOfficialAbsence('clarification_requested')).toBe(false);
		expect(isOfficialAbsence('rejected')).toBe(false);
		expect(isOfficialAbsence('cancelled')).toBe(false);
	});
	it('stats: on-leave-today counts approved only; upcoming from tomorrow', () => {
		const rows = [
			{ status: 'approved', from_date: '2026-12-10', to_date: '2026-12-12', total_leave_days: 3 },
			{ status: 'pending', from_date: '2026-12-10', to_date: '2026-12-12', total_leave_days: 3 },
			{ status: 'cancelled', from_date: '2026-12-11', to_date: '2026-12-11', total_leave_days: 1 },
			{ status: 'approved', from_date: '2026-12-20', to_date: '2026-12-21', is_emergency: true, total_leave_days: 2 },
			{ status: 'clarification_requested', from_date: '2026-12-21', to_date: '2026-12-21', total_leave_days: 1 }
		];
		const s = summarizeLeaveStats(rows, TODAY);
		expect(s.onLeaveToday).toBe(1);
		expect(s.upcoming).toBe(1);
		expect(s.pending).toBe(1);
		expect(s.clarification).toBe(1);
		expect(s.emergency).toBe(1);
		expect(s.totalUnits).toBe(10);
		expect(isAbsentOn(rows[0], TODAY)).toBe(true);
		expect(isAbsentOn(rows[1], TODAY)).toBe(false);
	});
});

describe('approval hint + calendar grid', () => {
	it('applicant can never act; role must match step and scope', () => {
		expect(canActOnLeaveStep({ role: 'hod', stepRole: 'hod', isApplicant: true, inScope: true })).toBe(false);
		expect(canActOnLeaveStep({ role: 'hod', stepRole: 'hod', isApplicant: false, inScope: true })).toBe(true);
		expect(canActOnLeaveStep({ role: 'hod', stepRole: 'hod', isApplicant: false, inScope: false })).toBe(false);
		expect(canActOnLeaveStep({ role: 'principal', stepRole: 'hod', isApplicant: false, inScope: true })).toBe(false);
	});
	it('month grid is Monday-first and covers the month', () => {
		const grid = buildMonthGrid(2026, 12);
		const flat = grid.flat();
		expect(flat.some((c) => c.date === '2026-12-01' && c.inMonth)).toBe(true);
		expect(flat.some((c) => c.date === '2026-12-31' && c.inMonth)).toBe(true);
		expect(flat[0].weekday).toBe(1); // Monday
		for (const week of grid) expect(week).toHaveLength(7);
	});
});
