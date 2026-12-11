// Phase 12 shared leave logic. Pure helpers mirroring the server-side SQL
// calculation in migration 202612110023 (calculate_leave_days / preview).
// The database remains authoritative; these helpers power instant UI
// previews, dashboard stats and unit tests.

export type SessionKind = 'full_day' | 'first_half' | 'second_half';

export const LEAVE_STATUSES = [
	'pending',
	'clarification_requested',
	'approved',
	'rejected',
	'cancelled',
	'cancellation_requested'
] as const;
export type LeaveStatus = (typeof LEAVE_STATUSES)[number];

export const APPROVAL_STEP_STATUSES = [
	'Pending',
	'Approved',
	'Rejected',
	'Returned for Clarification',
	'Skipped',
	'Cancelled'
] as const;

export function leaveStatusTone(status: string): string {
	if (status === 'approved') return 'active';
	if (status === 'rejected') return 'danger';
	if (status === 'cancelled') return 'inactive';
	if (status === 'pending' || status === 'clarification_requested' || status === 'cancellation_requested')
		return 'pending';
	return 'info';
}

export function leaveStatusLabel(status: string): string {
	switch (status) {
		case 'pending':
			return 'Pending approval';
		case 'clarification_requested':
			return 'Clarification requested';
		case 'approved':
			return 'Approved';
		case 'rejected':
			return 'Rejected';
		case 'cancelled':
			return 'Cancelled';
		case 'cancellation_requested':
			return 'Cancellation requested';
		default:
			return status;
	}
}

/** Only approved leave (incl. approved leave whose cancellation is still
 *  awaiting a decision) counts as official absence. Pending leave is only
 *  a tentative conflict; rejected/cancelled never count. */
export function isOfficialAbsence(status: string): boolean {
	return status === 'approved' || status === 'cancellation_requested';
}

export function isPendingLike(status: string): boolean {
	return status === 'pending' || status === 'clarification_requested';
}

export interface LeaveDayCalcInput {
	fromDate: string; // yyyy-mm-dd
	toDate: string;
	startSession: SessionKind;
	endSession: SessionKind;
	/** yyyy-mm-dd dates that are holidays for this faculty scope. */
	holidays: ReadonlySet<string>;
	/** JS weekday numbers (0=Sun..6=Sat) that are weekly offs. */
	weeklyOffWeekdays: ReadonlySet<number>;
	countHolidaysAsLeave: boolean;
	countWeeklyOffAsLeave: boolean;
}

export interface LeaveDayCalc {
	date: string;
	session: SessionKind;
	isHoliday: boolean;
	isWeeklyOff: boolean;
	isCounted: boolean;
	units: number;
	reason: string;
}

export interface LeaveCalcResult {
	days: LeaveDayCalc[];
	totalCalendarDays: number;
	holidayDays: number;
	weeklyOffDays: number;
	countedDays: number;
	totalUnits: number;
}

export function dateToIso(d: Date): string {
	return d.toISOString().slice(0, 10);
}

export function addDaysIso(iso: string, days: number): string {
	const d = new Date(`${iso}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() + days);
	return dateToIso(d);
}

export function weekdayOf(iso: string): number {
	return new Date(`${iso}T00:00:00Z`).getUTCDay();
}

export function buildLeaveDays(input: LeaveDayCalcInput): LeaveCalcResult {
	const days: LeaveDayCalc[] = [];
	const cursor = new Date(`${input.fromDate}T00:00:00Z`);
	const end = new Date(`${input.toDate}T00:00:00Z`);
	let holidayDays = 0;
	let weeklyOffDays = 0;
	let countedDays = 0;
	let totalUnits = 0;
	while (cursor <= end) {
		const iso = dateToIso(cursor);
		const session: SessionKind =
			iso === input.fromDate ? input.startSession : iso === input.toDate ? input.endSession : 'full_day';
		const isHoliday = input.holidays.has(iso);
		const isWeeklyOff = input.weeklyOffWeekdays.has(cursor.getUTCDay());
		if (isHoliday) holidayDays += 1;
		if (isWeeklyOff) weeklyOffDays += 1;
		const counted = (!isHoliday || input.countHolidaysAsLeave) && (!isWeeklyOff || input.countWeeklyOffAsLeave);
		const units = counted ? (session === 'full_day' ? 1 : 0.5) : 0;
		if (counted) countedDays += 1;
		totalUnits += units;
		const reason = !counted
			? isHoliday && isWeeklyOff
				? 'Holiday and weekly off (not counted)'
				: isHoliday
					? 'Holiday (not counted as leave)'
					: 'Weekly off (not counted as leave)'
			: isHoliday
				? 'Holiday counted as leave per settings'
				: isWeeklyOff
					? 'Weekly off counted as leave per settings'
					: session === 'full_day'
						? 'Full day'
						: session === 'first_half'
							? 'First half day (0.5)'
							: 'Second half day (0.5)';
		days.push({ date: iso, session, isHoliday, isWeeklyOff, isCounted: counted, units, reason });
		cursor.setUTCDate(cursor.getUTCDate() + 1);
	}
	return {
		days,
		totalCalendarDays: days.length,
		holidayDays,
		weeklyOffDays,
		countedDays,
		totalUnits
	};
}

export interface LeaveTypeRules {
	allowHalfDay: boolean;
	allowPastDateApplication: boolean;
	minimumNoticeDays: number;
	maximumConsecutiveDays: number; // 0 = unlimited
	maximumDaysPerApplication: number; // 0 = unlimited
}

export interface LeaveRequestValidationInput {
	fromDate: string;
	toDate: string;
	startSession: SessionKind;
	endSession: SessionKind;
	isEmergency: boolean;
	totalUnits: number;
	totalCalendarDays: number;
	settingsAllowHalfDay: boolean;
}

/** Mirrors the SQL validation order/messages (short UI versions). */
export function validateLeaveRequest(
	input: LeaveRequestValidationInput,
	rules: LeaveTypeRules,
	todayIso: string
): string | null {
	if (!input.fromDate || !input.toDate || input.toDate < input.fromDate) {
		return 'From date and To date must be valid (To date on/after From date).';
	}
	if (input.fromDate === input.toDate && input.startSession !== input.endSession) {
		return 'For a single day, start session and end session must be the same.';
	}
	if (
		(input.startSession !== 'full_day' || input.endSession !== 'full_day') &&
		!(rules.allowHalfDay && input.settingsAllowHalfDay)
	) {
		return 'Half-day leave is not enabled for this leave type / institution settings.';
	}
	if (input.totalUnits <= 0) {
		return 'These dates count as 0 leave days (holidays/weekly offs). Adjust the dates.';
	}
	if (input.fromDate < todayIso && !rules.allowPastDateApplication && !input.isEmergency) {
		return 'Past-date applications are not allowed for this leave type.';
	}
	if (!input.isEmergency && rules.minimumNoticeDays > 0) {
		const earliest = addDaysIso(todayIso, rules.minimumNoticeDays);
		if (input.fromDate < earliest) {
			return `Minimum notice is ${rules.minimumNoticeDays} day(s). Earliest start date: ${earliest}.`;
		}
	}
	if (rules.maximumConsecutiveDays > 0 && input.totalCalendarDays > rules.maximumConsecutiveDays) {
		return `This leave type allows at most ${rules.maximumConsecutiveDays} consecutive calendar day(s) per application.`;
	}
	if (rules.maximumDaysPerApplication > 0 && input.totalUnits > rules.maximumDaysPerApplication) {
		return `This leave type allows at most ${rules.maximumDaysPerApplication} leave day(s) per application.`;
	}
	return null;
}

/** Session-aware conflict on the same date: full day conflicts with
 *  anything; first half and second half do not conflict with each other. */
export function sessionsConflict(a: SessionKind, b: SessionKind): boolean {
	if (a === 'full_day' || b === 'full_day') return true;
	return a === b;
}

export interface LeaveRange {
	fromDate: string;
	toDate: string;
	startSession: SessionKind;
	endSession: SessionKind;
}

export function leaveRangesOverlap(a: LeaveRange, b: LeaveRange): boolean {
	return a.fromDate <= b.toDate && b.fromDate <= a.toDate;
}

export interface BalanceProjection {
	available: number;
	projected: number;
	allowed: boolean;
}

export function computeProjectedBalance(args: {
	closingBalance: number;
	pendingReserved: number;
	requestedUnits: number;
	negativeAllowed: boolean;
	maximumNegativeBalance: number; // 0 = no explicit limit when negative allowed
}): BalanceProjection {
	const available = args.closingBalance - args.pendingReserved;
	const projected = available - args.requestedUnits;
	let allowed = true;
	if (projected < 0) {
		if (!args.negativeAllowed) allowed = false;
		else if (args.maximumNegativeBalance > 0 && projected < -args.maximumNegativeBalance) allowed = false;
	}
	return { available, projected, allowed };
}

/** UI hint only — the approval RPC is authoritative. */
export function canActOnLeaveStep(args: {
	role: string | null;
	stepRole: string;
	isApplicant: boolean;
	inScope: boolean;
}): boolean {
	if (args.isApplicant || !args.inScope) return false;
	return args.role === args.stepRole;
}

export interface LeaveStatsLike {
	status: string;
	from_date: string;
	to_date: string;
	is_emergency?: boolean | null;
	total_leave_days?: number | string | null;
}

export interface LeaveStats {
	total: number;
	pending: number;
	clarification: number;
	approved: number;
	rejected: number;
	cancelled: number;
	cancellationRequested: number;
	onLeaveToday: number;
	upcoming: number;
	emergency: number;
	totalUnits: number;
}

export function summarizeLeaveStats(rows: LeaveStatsLike[], todayIso: string): LeaveStats {
	const stats: LeaveStats = {
		total: rows.length,
		pending: 0,
		clarification: 0,
		approved: 0,
		rejected: 0,
		cancelled: 0,
		cancellationRequested: 0,
		onLeaveToday: 0,
		upcoming: 0,
		emergency: 0,
		totalUnits: 0
	};
	for (const r of rows) {
		switch (r.status) {
			case 'pending':
				stats.pending += 1;
				break;
			case 'clarification_requested':
				stats.clarification += 1;
				break;
			case 'approved':
				stats.approved += 1;
				break;
			case 'rejected':
				stats.rejected += 1;
				break;
			case 'cancelled':
				stats.cancelled += 1;
				break;
			case 'cancellation_requested':
				stats.cancellationRequested += 1;
				break;
		}
		if (isOfficialAbsence(r.status)) {
			if (r.from_date <= todayIso && todayIso <= r.to_date) stats.onLeaveToday += 1;
			if (r.from_date > todayIso) stats.upcoming += 1;
		}
		if (r.is_emergency) stats.emergency += 1;
		stats.totalUnits += Number(r.total_leave_days ?? 0) || 0;
	}
	return stats;
}

/** Is this faculty member officially absent on the given date? */
export function isAbsentOn(row: LeaveStatsLike, isoDate: string): boolean {
	return isOfficialAbsence(row.status) && row.from_date <= isoDate && isoDate <= row.to_date;
}

/** Tentative (pending) absence — shown as a warning, never official. */
export function isTentativeOn(row: LeaveStatsLike, isoDate: string): boolean {
	return isPendingLike(row.status) && row.from_date <= isoDate && isoDate <= row.to_date;
}

export function formatUnits(units: number): string {
	return Number.isInteger(units) ? String(units) : units.toFixed(1);
}

export interface MonthCell {
	date: string;
	inMonth: boolean;
	weekday: number; // 0=Sun..6=Sat
}

/** Monday-first month grid for calendar pages (5–6 rows of 7 cells). */
export function buildMonthGrid(year: number, month: number): MonthCell[][] {
	const first = new Date(Date.UTC(year, month - 1, 1));
	// Monday-first offset: Mon=0 ... Sun=6
	const offset = (first.getUTCDay() + 6) % 7;
	const start = new Date(first);
	start.setUTCDate(start.getUTCDate() - offset);
	const weeks: MonthCell[][] = [];
	for (let w = 0; w < 6; w++) {
		const week: MonthCell[] = [];
		for (let d = 0; d < 7; d++) {
			const cur = new Date(start);
			cur.setUTCDate(start.getUTCDate() + w * 7 + d);
			week.push({
				date: dateToIso(cur),
				inMonth: cur.getUTCMonth() === month - 1,
				weekday: cur.getUTCDay()
			});
		}
		weeks.push(week);
	}
	// Trim a trailing all-outside week.
	while (weeks.length > 4 && weeks[weeks.length - 1].every((c) => !c.inMonth)) weeks.pop();
	return weeks;
}

export function overlapsExistingLeave(
	candidate: LeaveRange,
	existing: Array<LeaveRange & { status: string }>,
	allowOverlapPending: boolean
): boolean {
	for (const other of existing) {
		if (other.status === 'approved' || other.status === 'cancellation_requested') {
			if (leaveRangesOverlap(candidate, other)) return true;
		} else if (isPendingLike(other.status) && !allowOverlapPending) {
			if (leaveRangesOverlap(candidate, other)) return true;
		}
	}
	return false;
}
