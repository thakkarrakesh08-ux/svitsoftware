import { describe, it, expect } from 'vitest';
import {
	addDays,
	buildMonthGrid,
	computeReminderTime,
	dateRangesOverlap,
	expandEvents,
	expandOccurrences,
	isWorkingDayPure,
	nextOccurrence,
	occurrenceAnchorMs,
	reminderDedupeKey,
	timeRangesOverlap
} from './calendar-utils';

const weekly = {
	id: 'e1',
	start_date: '2027-01-04', // Monday
	end_date: '2027-01-04',
	is_recurring: true,
	recurrence_rule: { freq: 'weekly' as const, interval: 1, byday: [1], until: '2027-02-22' },
	recurrence_end_date: '2027-02-22'
};

describe('recurrence expansion', () => {
	it('expands weekly Mondays within range and stops at until', () => {
		const occ = expandOccurrences(weekly, '2027-01-01', '2027-12-31');
		expect(occ).toEqual(['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25', '2027-02-01', '2027-02-08', '2027-02-15', '2027-02-22']);
	});

	it('does not create duplicates and is bounded', () => {
		const occ = expandOccurrences({ ...weekly, recurrence_rule: { freq: 'daily' as const, interval: 1 } }, '2027-01-01', '2027-12-31', 10);
		expect(occ.length).toBe(10);
		expect(new Set(occ).size).toBe(occ.length);
	});

	it('supports count-based series', () => {
		const occ = expandOccurrences(
			{ ...weekly, recurrence_end_date: null, recurrence_rule: { freq: 'weekly' as const, interval: 1, count: 3 } },
			'2027-01-01',
			'2027-12-31'
		);
		expect(occ).toEqual(['2027-01-04', '2027-01-11', '2027-01-18']);
	});

	it('supports monthly with day clamping (Jan 31 -> Feb 28)', () => {
		const ev = { ...weekly, start_date: '2027-01-31', end_date: '2027-01-31', recurrence_rule: { freq: 'monthly' as const, interval: 1 }, recurrence_end_date: '2027-04-30' };
		expect(expandOccurrences(ev, '2027-01-01', '2027-12-31')).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30'].filter(Boolean));
	});

	it('nextOccurrence respects interval for weekly with multiple byday', () => {
		expect(nextOccurrence(weekly, '2027-01-04', 1)).toBe('2027-01-11');
	});

	it('non-recurring multi-day event appears once when range overlaps', () => {
		const ev = { id: 'x', start_date: '2027-03-10', end_date: '2027-03-12', is_recurring: false };
		expect(expandOccurrences(ev, '2027-03-12', '2027-03-20')).toEqual(['2027-03-10']);
		expect(expandOccurrences(ev, '2027-03-13', '2027-03-20')).toEqual([]);
	});
});

describe('exceptions (edit this occurrence only)', () => {
	it('replaces the parent occurrence with the exception row', () => {
		const parent = { ...weekly };
		const exception = {
			id: 'ex1',
			parent_event_id: 'e1',
			occurrence_date: '2027-01-11',
			start_date: '2027-01-11',
			end_date: '2027-01-11',
			is_recurring: false
		};
		const expanded = expandEvents([parent, exception], '2027-01-01', '2027-02-28');
		const on11 = expanded.filter((o) => o.occurrenceDate === '2027-01-11');
		expect(on11).toHaveLength(1);
		expect(on11[0].isException).toBe(true);
		expect(on11[0].event.id).toBe('ex1');
	});
});

describe('reminder time computation', () => {
	it('computes days_before / hours_before / on_day anchors in timezone', () => {
		const occ = '2027-01-20';
		const by3 = computeReminderTime({ trigger_type: 'days_before', days_before: 3 }, occ, '10:00', occ, '13:00', 'UTC');
		expect(new Date(by3).toISOString()).toBe('2027-01-17T10:00:00.000Z');
		const by2h = computeReminderTime({ trigger_type: 'hours_before', hours_before: 2 }, occ, '10:00', occ, '13:00', 'UTC');
		expect(new Date(by2h).toISOString()).toBe('2027-01-20T08:00:00.000Z');
		const onDay = computeReminderTime({ trigger_type: 'on_day' }, occ, '10:00', occ, '13:00', 'UTC');
		expect(new Date(onDay).toISOString()).toBe('2027-01-20T10:00:00.000Z');
	});

	it('after_deadline anchors at end', () => {
		const t = computeReminderTime({ trigger_type: 'after_deadline', days_before: 1 }, '2027-01-20', '10:00', '2027-01-22', '13:00', 'UTC');
		expect(new Date(t).toISOString()).toBe('2027-01-23T13:00:00.000Z');
	});

	it('Asia/Kolkata anchor converts to UTC correctly', () => {
		const ms = occurrenceAnchorMs('2027-01-20', '10:00', 'Asia/Kolkata');
		expect(new Date(ms).toISOString()).toBe('2027-01-20T04:30:00.000Z');
	});

	it('dedupe keys are stable and distinct per recipient/time', () => {
		const base = { sourceType: 'event', sourceId: '11111111-1111-1111-1111-111111111111', ruleId: 'r1', userId: 'u1', channel: 'in_app', scheduledAtMs: Date.parse('2027-01-17T10:00:00Z'), timezone: 'UTC' };
		expect(reminderDedupeKey(base)).toBe(reminderDedupeKey(base));
		expect(reminderDedupeKey({ ...base, userId: 'u2' })).not.toBe(reminderDedupeKey(base));
		expect(reminderDedupeKey({ ...base, scheduledAtMs: base.scheduledAtMs + 86400000 })).not.toBe(reminderDedupeKey(base));
	});
});

describe('working days and holidays', () => {
	const holidays = [
		{ start_date: '2027-01-20', end_date: '2027-01-20', is_working_day_override: false, college_id: null, approval_status: 'approved', is_published: true },
		{ start_date: '2027-01-23', end_date: '2027-01-23', is_working_day_override: true, college_id: 'cA', approval_status: 'approved', is_published: true }
	];
	it('approved holiday makes the day non-working', () => {
		expect(isWorkingDayPure({ date: '2027-01-20', collegeId: 'cA', holidays, rules: [], weeklyOffDays: [0] })).toBe(false);
	});
	it('special working day overrides even on a Saturday', () => {
		expect(isWorkingDayPure({ date: '2027-01-23', collegeId: 'cA', holidays, rules: [], weeklyOffDays: [0, 6] })).toBe(true);
	});
	it('different colleges can have different holidays', () => {
		const onlyA = [{ start_date: '2027-01-20', end_date: '2027-01-20', is_working_day_override: false, college_id: 'cA', approval_status: 'approved', is_published: true }];
		expect(isWorkingDayPure({ date: '2027-01-20', collegeId: 'cB', holidays: onlyA, rules: [], weeklyOffDays: [0] })).toBe(true);
	});
	it('pending holidays do not affect working days', () => {
		const pending = [{ start_date: '2027-01-20', end_date: '2027-01-20', is_working_day_override: false, college_id: null, approval_status: 'pending', is_published: true }];
		expect(isWorkingDayPure({ date: '2027-01-20', collegeId: 'cA', holidays: pending, rules: [], weeklyOffDays: [0] })).toBe(true);
	});
	it('dated working-day rule beats weekly-off default', () => {
		const rules = [{ day_of_week: 0, is_working_day: true, effective_from: '2027-01-01', effective_to: '2027-12-31', college_id: null }];
		// 2027-01-24 is a Sunday
		expect(isWorkingDayPure({ date: '2027-01-24', collegeId: 'cA', holidays: [], rules, weeklyOffDays: [0] })).toBe(true);
	});
});

describe('overlap and month grid', () => {
	it('dateRangesOverlap detects multi-day spans', () => {
		expect(dateRangesOverlap('2027-01-20', '2027-01-22', '2027-01-22', '2027-01-25')).toBe(true);
		expect(dateRangesOverlap('2027-01-20', '2027-01-22', '2027-01-23', '2027-01-25')).toBe(false);
	});
	it('timeRangesOverlap flags lecture conflicts, all-day overlaps anything', () => {
		expect(timeRangesOverlap('10:30', '11:30', '10:00', '11:00')).toBe(true);
		expect(timeRangesOverlap('11:00', '12:00', '10:00', '11:00')).toBe(false);
		expect(timeRangesOverlap(null, null, '10:00', '11:00', true)).toBe(true);
	});
	it('buildMonthGrid starts on configured week start and covers the month', () => {
		const grid = buildMonthGrid(2027, 0, 1); // Jan 2027, Monday start
		expect(grid).toHaveLength(42);
		expect(new Date(grid[0].date + 'T00:00:00Z').getUTCDay()).toBe(1);
		expect(grid.some((c) => c.date === '2027-01-01' && c.inMonth)).toBe(true);
	});
	it('addDays crosses month boundaries', () => {
		expect(addDays('2027-01-31', 1)).toBe('2027-02-01');
	});
});
