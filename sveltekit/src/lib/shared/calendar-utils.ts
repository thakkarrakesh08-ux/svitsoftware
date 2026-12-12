// Pure helpers for the Academic Calendar module (Phase 15).
// Used by server loaders and UI components; unit-tested in calendar-utils.test.ts.

export type RecurrenceRule = {
	freq?: 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom';
	interval?: number;
	until?: string; // YYYY-MM-DD inclusive
	count?: number;
	byday?: number[]; // 0=Sunday .. 6=Saturday (custom weekly)
};

export type CalendarEventLike = {
	id: string;
	start_date: string;
	end_date: string;
	college_id?: string | null;
	category_id?: string | null;
	category_color?: string | null;
	category_name?: string;
	event_title?: string;
	event_description?: string | null;
	event_location?: string | null;
	event_priority?: string;
	department_id?: string | null;
	branch_id?: string | null;
	semester_id?: string | null;
	approval_status?: string;
	visibility?: string;
	start_time?: string | null;
	end_time?: string | null;
	is_all_day?: boolean;
	is_recurring?: boolean;
	recurrence_rule?: RecurrenceRule | string | null;
	recurrence_end_date?: string | null;
	parent_event_id?: string | null;
	occurrence_date?: string | null;
	event_status?: string;
	[key: string]: unknown;
};

export type WorkingDayRule = {
	day_of_week: number;
	is_working_day: boolean;
	effective_from?: string | null;
	effective_to?: string | null;
	college_id?: string | null;
};

export type HolidayLike = {
	start_date: string;
	end_date: string;
	is_working_day_override?: boolean;
	college_id?: string | null;
	approval_status?: string;
	is_published?: boolean | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;

export function parseDateOnly(value: string): Date {
	const [y, m, d] = value.split('-').map(Number);
	return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
}

export function toDateOnly(date: Date): string {
	return date.toISOString().slice(0, 10);
}

export function addDays(dateOnly: string, days: number): string {
	const d = parseDateOnly(dateOnly);
	d.setUTCDate(d.getUTCDate() + days);
	return toDateOnly(d);
}

export function parseRule(rule: CalendarEventLike['recurrence_rule']): RecurrenceRule {
	if (!rule) return {};
	if (typeof rule === 'string') {
		try {
			return JSON.parse(rule) as RecurrenceRule;
		} catch {
			return {};
		}
	}
	return rule;
}

/** Next occurrence strictly after `current`, or null when the series ended. */
export function nextOccurrence(
	event: Pick<CalendarEventLike, 'start_date' | 'end_date' | 'is_recurring' | 'recurrence_rule' | 'recurrence_end_date'>,
	current: string,
	occurrenceIndex: number
): string | null {
	if (!event.is_recurring) return null;
	const rule = parseRule(event.recurrence_rule);
	const interval = Math.max(1, Math.floor(rule.interval ?? 1));
	const endLimit = event.recurrence_end_date ?? rule.until ?? null;
	if (rule.count != null && occurrenceIndex >= rule.count) return null;
	const cur = parseDateOnly(current);
	let next: Date;
	switch (rule.freq ?? 'weekly') {
		case 'daily':
			next = new Date(cur.getTime() + interval * DAY_MS);
			break;
		case 'monthly': {
			// Anchor on the series start day so Jan 31 -> Feb 28 -> Mar 31 (no drift).
			const anchorDay = parseDateOnly(event.start_date).getUTCDate();
			next = new Date(cur.getTime());
			next.setUTCMonth(next.getUTCMonth() + interval, 1);
			const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
			next.setUTCDate(Math.min(anchorDay, lastDay));
			break;
		}
		case 'yearly': {
			next = new Date(cur.getTime());
			next.setUTCFullYear(next.getUTCFullYear() + interval);
			break;
		}
		case 'custom':
		case 'weekly':
		default: {
			const byday = rule.byday && rule.byday.length ? rule.byday : [cur.getUTCDay()];
			next = new Date(cur.getTime());
			for (let i = 1; i <= 7; i++) {
				const candidate = new Date(cur.getTime() + i * DAY_MS);
				if (byday.includes(candidate.getUTCDay())) {
					next = candidate;
					break;
				}
				next = new Date(cur.getTime() + 7 * interval * DAY_MS);
			}
			break;
		}
	}
	const nextStr = toDateOnly(next);
	if (endLimit && nextStr > endLimit) return null;
	return nextStr;
}

/**
 * Expand an event into occurrence start-dates within [rangeStart, rangeEnd].
 * Bounded by maxOccurrences so a bad rule can never generate unbounded dates.
 * Cancellation/exception handling is applied by the caller.
 */
export function expandOccurrences(
	event: CalendarEventLike,
	rangeStart: string,
	rangeEnd: string,
	maxOccurrences = 500
): string[] {
	const out: string[] = [];
	const durationDays = Math.round(
		(parseDateOnly(event.end_date).getTime() - parseDateOnly(event.start_date).getTime()) / DAY_MS
	);
	void durationDays;
	if (!event.is_recurring) {
		if (event.start_date <= rangeEnd && event.end_date >= rangeStart) out.push(event.start_date);
		return out;
	}
	let current: string | null = event.start_date;
	let index = 0;
	while (current && index < maxOccurrences) {
		if (current > rangeEnd) break;
		if (current >= rangeStart) out.push(current);
		index += 1;
		current = nextOccurrence(event, current, index);
	}
	return out;
}

export type ExpandedOccurrence<T extends CalendarEventLike> = {
	event: T;
	occurrenceDate: string;
	startDate: string;
	endDate: string;
	isException: boolean;
};

/**
 * Expand a set of events, applying "this occurrence only" exceptions:
 * an exception row replaces the parent occurrence on its occurrence_date.
 */
export function expandEvents<T extends CalendarEventLike>(
	events: T[],
	rangeStart: string,
	rangeEnd: string,
	maxOccurrences = 500
): ExpandedOccurrence<T>[] {
	const exceptionsByParent = new Map<string, Map<string, T>>();
	for (const e of events) {
		if (e.parent_event_id && e.occurrence_date) {
			if (!exceptionsByParent.has(e.parent_event_id)) exceptionsByParent.set(e.parent_event_id, new Map());
			exceptionsByParent.get(e.parent_event_id)?.set(e.occurrence_date, e);
		}
	}
	const out: ExpandedOccurrence<T>[] = [];
	for (const e of events) {
		if (e.parent_event_id) continue; // handled with its parent below
		const exMap = exceptionsByParent.get(e.id) ?? new Map<string, T>();
		for (const occ of expandOccurrences(e, rangeStart, rangeEnd, maxOccurrences)) {
			const ex = exMap.get(occ);
			if (ex) {
				out.push({ event: ex, occurrenceDate: occ, startDate: ex.start_date, endDate: ex.end_date, isException: true });
			} else {
				const shift = Math.round(
					(parseDateOnly(occ).getTime() - parseDateOnly(e.start_date).getTime()) / DAY_MS
				);
				out.push({
					event: e,
					occurrenceDate: occ,
					startDate: occ,
					endDate: addDays(e.end_date, shift),
					isException: false
				});
			}
		}
		// Exceptions whose shifted start falls in range but whose occurrence_date
		// is outside the parent expansion window are still included once.
		for (const [occ, ex] of exMap) {
			if (ex.start_date >= rangeStart && ex.start_date <= rangeEnd && occ < rangeStart) {
				out.push({ event: ex, occurrenceDate: occ, startDate: ex.start_date, endDate: ex.end_date, isException: true });
			}
		}
	}
	return out.sort((a, b) => a.startDate.localeCompare(b.startDate));
}

/** Anchor timestamp (ms) for an occurrence, interpreting date+time in `timezone` via Intl echo. */
export function occurrenceAnchorMs(
	dateOnly: string,
	time: string | null | undefined,
	timezone: string
): number {
	const hhmm = time ? time.slice(0, 5) : '08:00';
	const asUtc = Date.parse(`${dateOnly}T${hhmm}:00Z`);
	if (!timezone || timezone === 'UTC') return asUtc;
	try {
		const parts = new Intl.DateTimeFormat('en-US', {
			timeZone: timezone,
			hourCycle: 'h23',
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
			second: '2-digit'
		}).formatToParts(new Date(asUtc));
		const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
		const tzAsUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'));
		return asUtc + (asUtc - tzAsUtc);
	} catch {
		return asUtc;
	}
}

export type ReminderRuleLike = {
	trigger_type: string;
	days_before?: number | null;
	hours_before?: number | null;
	trigger_config?: { time_of_day?: string; repeat_every_days?: number } | string | null;
};

/** Compute when a reminder fires for one occurrence (mirrors the SQL engine). */
export function computeReminderTime(
	rule: ReminderRuleLike,
	occurrenceDate: string,
	startTime: string | null | undefined,
	endDate: string,
	endTime: string | null | undefined,
	timezone: string
): number {
	const anchor = occurrenceAnchorMs(occurrenceDate, startTime, timezone);
	const endAnchor = occurrenceAnchorMs(endDate, endTime, timezone);
	switch (rule.trigger_type) {
		case 'days_before':
			return anchor - (rule.days_before ?? 0) * DAY_MS;
		case 'hours_before':
			return anchor - (rule.hours_before ?? 0) * 60 * 60 * 1000;
		case 'specified_time': {
			const cfg = typeof rule.trigger_config === 'string' ? safeJson(rule.trigger_config) : rule.trigger_config;
			return occurrenceAnchorMs(occurrenceDate, cfg?.time_of_day ?? '08:00', timezone);
		}
		case 'after_deadline':
		case 'overdue_repeat':
			return endAnchor + (rule.days_before ?? 0) * DAY_MS;
		case 'on_create':
			return Date.now();
		case 'on_day':
		default:
			return anchor;
	}
}

function safeJson(s: string): { time_of_day?: string; repeat_every_days?: number } | null {
	try {
		return JSON.parse(s);
	} catch {
		return null;
	}
}

/** Stable dedupe key (mirrors the SQL engine format for events). */
export function reminderDedupeKey(input: {
	sourceType: string;
	sourceId: string;
	ruleId?: string | null;
	userId: string;
	channel: string;
	scheduledAtMs: number;
	timezone: string;
}): string {
	const stamp = new Intl.DateTimeFormat('en-CA', {
		timeZone: input.timezone || 'UTC',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23'
	}).format(new Date(input.scheduledAtMs));
	const compact = stamp.replace(/[^0-9]/g, '');
	return `${input.sourceType === 'event' ? 'evt' : 'src'}:${input.sourceId}:${input.ruleId ?? ''}:${input.userId}:${input.channel}:${compact}00`;
}

/**
 * Working-day resolution (mirrors cal_is_working_day):
 * special working-day override > approved holiday > dated working-day rule >
 * weekly off days setting.
 */
export function isWorkingDayPure(input: {
	date: string;
	collegeId: string | null;
	holidays: HolidayLike[];
	rules: WorkingDayRule[];
	weeklyOffDays: number[];
}): boolean {
	const approved = input.holidays.filter(
		(h) =>
			(h.approval_status == null || h.approval_status === 'approved') &&
			h.is_published !== false &&
			(h.college_id == null || input.collegeId == null || h.college_id === input.collegeId) &&
			input.date >= h.start_date &&
			input.date <= h.end_date
	);
	if (approved.some((h) => h.is_working_day_override)) return true;
	if (approved.length > 0) return false;
	const dow = parseDateOnly(input.date).getUTCDay();
	const rule = input.rules
		.filter(
			(r) =>
				r.day_of_week === dow &&
				(r.college_id == null || input.collegeId == null || r.college_id === input.collegeId) &&
				(!r.effective_from || input.date >= r.effective_from) &&
				(!r.effective_to || input.date <= r.effective_to)
		)
		.sort((a, b) => Number(b.college_id != null) - Number(a.college_id != null))[0];
	if (rule) return rule.is_working_day;
	return !input.weeklyOffDays.includes(dow);
}

export type MonthCell = { date: string; inMonth: boolean };

export function buildMonthGrid(year: number, month: number, weekStartDay = 1): MonthCell[] {
	const first = new Date(Date.UTC(year, month, 1));
	const startDow = first.getUTCDay();
	const offset = (startDow - weekStartDay + 7) % 7;
	const gridStart = new Date(first.getTime() - offset * DAY_MS);
	const cells: MonthCell[] = [];
	for (let i = 0; i < 42; i++) {
		const d = new Date(gridStart.getTime() + i * DAY_MS);
		cells.push({ date: toDateOnly(d), inMonth: d.getUTCMonth() === month });
	}
	return cells;
}

export function dateRangeOf(dateOnly: string, days: number): { start: string; end: string } {
	return { start: dateOnly, end: addDays(dateOnly, days - 1) };
}

/** True when [aStart,aEnd] overlaps [bStart,bEnd] at date granularity. */
export function dateRangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
	return aStart <= bEnd && bStart <= aEnd;
}

/** Time overlap for same-day entries; all-day/null times overlap anything. */
export function timeRangesOverlap(
	aStart: string | null | undefined,
	aEnd: string | null | undefined,
	bStart: string,
	bEnd: string,
	isAllDay = false
): boolean {
	if (isAllDay || !aStart || !aEnd) return true;
	return aStart < bEnd && bStart < aEnd;
}

export function formatInTimezone(iso: string | Date, timezone: string, withTime = true): string {
	try {
		return new Intl.DateTimeFormat('en-IN', {
			timeZone: timezone || undefined,
			day: '2-digit',
			month: 'short',
			year: 'numeric',
			...(withTime ? { hour: '2-digit' as const, minute: '2-digit' as const } : {})
		}).format(typeof iso === 'string' ? new Date(iso) : iso);
	} catch {
		return typeof iso === 'string' ? iso : iso.toISOString();
	}
}

/** Split a series at an occurrence (pure mirror of the recurrence_edit RPC). */
export function splitSeries(input: {
	parentStart: string;
	rules: RecurrenceRule;
	occurrenceDate: string;
}): { parentEnd: string; newStart: string } {
	return { parentEnd: addDays(input.occurrenceDate, -1), newStart: input.occurrenceDate };
}
