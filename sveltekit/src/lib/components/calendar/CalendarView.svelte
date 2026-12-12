<script lang="ts">
	import { buildMonthGrid, formatInTimezone, parseDateOnly, toDateOnly } from '../../shared/calendar-utils';

	type Occ = {
		eventId: string;
		title: string;
		startDate: string;
		endDate: string;
		occurrenceDate: string;
		isAllDay: boolean;
		startTime: string | null;
		endTime: string | null;
		location: string | null;
		status: string;
		approval: string;
		visibility: string;
		priority: string;
		categoryName: string;
		categoryColor: string;
		isRecurring: boolean;
		isException: boolean;
	};
	type Holiday = {
		id: string;
		name: string;
		type: string;
		start: string;
		end: string;
		isWorkingOverride: boolean;
		isOptional: boolean;
		approval: string;
	};

	let {
		mode,
		anchor,
		occurrences,
		holidays,
		workingByDate = {},
		basePath,
		timezone = 'Asia/Kolkata',
		weekStart = 1,
		integrations = []
	}: {
		mode: string;
		anchor: string;
		occurrences: Occ[];
		holidays: Holiday[];
		workingByDate?: Record<string, boolean>;
		basePath: string;
		timezone?: string;
		weekStart?: number;
		integrations?: Array<{ kind: string; label: string; detail: string; date: string; endDate?: string }>;
	} = $props();

	let selected = $state<Occ | null>(null);

	const anchorDate = $derived(parseDateOnly(anchor));
	const year = $derived(anchorDate.getUTCFullYear());
	const month = $derived(anchorDate.getUTCMonth());
	const monthLabel = $derived(
		new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(anchorDate)
	);
	const weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
	const orderedWeekdays = $derived(Array.from({ length: 7 }, (_, i) => (weekStart + i) % 7));

	function expandHolidayDates(h: Holiday, from: string, to: string): string[] {
		const out: string[] = [];
		let cur = parseDateOnly(h.start);
		const end = parseDateOnly(h.end);
		while (cur <= end) {
			const ds = toDateOnly(cur);
			if (ds >= from && ds <= to) out.push(ds);
			cur = new Date(cur.getTime() + 86400000);
		}
		return out;
	}
	const holidayByDate = $derived.by(() => {
		const map = new Map<string, Holiday[]>();
		for (const h of holidays) {
			for (const ds of expandHolidayDates(h, '1970-01-01', '2999-12-31')) {
				if (!map.has(ds)) map.set(ds, []);
				map.get(ds)?.push(h);
			}
		}
		return map;
	});

	function occOn(date: string): Occ[] {
		return occurrences.filter((o) => date >= o.startDate && date <= o.endDate);
	}
	function occStarting(date: string): Occ[] {
		return occurrences.filter((o) => o.startDate === date);
	}
	const grid = $derived(buildMonthGrid(year, month, weekStart));
	const weekDates = $derived.by(() => {
		const dow = anchorDate.getUTCDay();
		const offset = (dow - weekStart + 7) % 7;
		const start = new Date(anchorDate.getTime() - offset * 86400000);
		return Array.from({ length: 7 }, (_, i) => toDateOnly(new Date(start.getTime() + i * 86400000)));
	});

	function fmtDate(ds: string): string {
		return formatInTimezone(`${ds}T08:00:00Z`, timezone, false);
	}
	function timeLabel(o: Occ): string {
		if (o.isAllDay) return 'All day';
		return `${o.startTime ?? ''}–${o.endTime ?? ''}`.trim();
	}
</script>

{#if selected}
	<div class="modal-backdrop" role="presentation" onclick={() => (selected = null)}>
		<div class="modal-card" role="dialog" aria-modal="true" aria-label="Event details" tabindex="-1" onkeydown={(e) => e.key === 'Escape' && (selected = null)} onclick={(e) => e.stopPropagation()}>
			<button class="icon-button modal-close" onclick={() => (selected = null)} aria-label="Close">✕</button>
			<div class="chip" style="background:{selected.categoryColor}">{selected.categoryName || 'Event'}</div>
			<h3>{selected.title}</h3>
			<p class="muted">
				{fmtDate(selected.startDate)}{#if selected.endDate !== selected.startDate} – {fmtDate(selected.endDate)}{/if}
				{#if timeLabel(selected)} · {timeLabel(selected)}{/if}
			</p>
			{#if selected.location}<p><strong>Location:</strong> {selected.location}</p>{/if}
			<p class="muted">
				Status: {selected.status} · Approval: {selected.approval} · Priority: {selected.priority} · Visibility: {selected.visibility}
				{#if selected.isRecurring} · Recurring series{/if}
				{#if selected.isException} · Edited occurrence{/if}
			</p>
			<div class="form-actions">
				<a class="link-button" href="{basePath}/events/{selected.eventId}">View details</a>
				<button class="button secondary" onclick={() => selected = null}>Close</button>
			</div>
		</div>
	</div>
{/if}

{#if mode === 'month'}
	<div class="cal-grid" role="grid" aria-label="Month view">
		{#each orderedWeekdays as wd (wd)}
			<div class="cal-head">{weekdayNames[wd]}</div>
		{/each}
		{#each grid as cell (cell.date)}
			{@const dayOcc = occOn(cell.date)}
			{@const dayHol = holidayByDate.get(cell.date) ?? []}
			<div class="cal-cell" class:outside={!cell.inMonth} class:holiday-cell={dayHol.length > 0} class:nonworking={workingByDate[cell.date] === false}>
				<div class="cal-date">{cell.date.slice(8)}</div>
				{#each dayHol.slice(0, 2) as h (h.id)}
					<div class="hol-chip" class:override={h.isWorkingOverride} title="{h.name} ({h.type})">
						{h.isWorkingOverride ? 'Working day: ' : ''}{h.name}
					</div>
				{/each}
				{#each dayOcc.slice(0, 4) as o (o.eventId + o.occurrenceDate + o.startDate)}
					<button type="button" class="ev-chip" style="--chip:{o.categoryColor}" title="{o.title} — {o.categoryName}" onclick={() => (selected = o)}>
						{timeLabel(o) ? `${timeLabel(o)} ` : ''}{o.title}
					</button>
				{/each}
				{#if dayOcc.length > 4}<div class="more-label">+ {dayOcc.length - 4} more</div>{/if}
			</div>
		{/each}
	</div>
{:else if mode === 'week'}
	<div class="week-grid">
		{#each weekDates as ds (ds)}
			<div class="week-col">
				<a class="week-head" href="?view=day&date={ds}">{weekdayNames[parseDateOnly(ds).getUTCDay()]}<br />{ds.slice(8)}</a>
				{#each occStarting(ds) as o (o.eventId + o.occurrenceDate)}
					<button type="button" class="ev-chip block" style="--chip:{o.categoryColor}" onclick={() => (selected = o)}>
						{timeLabel(o)} {o.title}
					</button>
				{/each}
				{#each holidayByDate.get(ds) ?? [] as h (h.id)}
					<div class="hol-chip">{h.name}</div>
				{/each}
			</div>
		{/each}
	</div>
{:else if mode === 'day'}
	<section class="panel">
		<header class="panel-header"><div><h2>{fmtDate(anchor)}</h2><p>{weekdayNames[anchorDate.getUTCDay()]}</p></div></header>
		<div class="panel-body">
			{#each occOn(anchor) as o (o.eventId + o.occurrenceDate)}
				<button type="button" class="agenda-row" onclick={() => (selected = o)}>
					<span class="ev-dot" style="background:{o.categoryColor}"></span>
					<span><strong>{o.title}</strong><small>{timeLabel(o)} · {o.categoryName} · {o.location ?? ''}</small></span>
				</button>
			{:else}
				<p class="muted">No events on this day.</p>
			{/each}
			{#each holidayByDate.get(anchor) ?? [] as h (h.id)}
				<p class="hol-chip inline">{h.isWorkingOverride ? 'Special working day: ' : 'Holiday: '}{h.name}</p>
			{/each}
		</div>
	</section>
{:else if mode === 'year'}
	<div class="year-grid">
		{#each Array.from({ length: 12 }, (_, m) => m) as m (m)}
			<div class="year-month">
				<h4>{new Intl.DateTimeFormat('en-IN', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(year, m, 1)))}</h4>
				<div class="mini-grid">
					{#each buildMonthGrid(year, m, weekStart) as cell (cell.date)}
						{@const dayOcc = occOn(cell.date)}
						<span class="mini-cell" class:outside={!cell.inMonth} title={dayOcc.map((o) => o.title).join(', ') || (holidayByDate.get(cell.date)?.[0]?.name ?? '')}>
							{cell.date.slice(8)}
							{#if dayOcc.length}<i class="mini-dot"></i>{/if}
							{#if holidayByDate.get(cell.date)?.length}<i class="mini-dot hol"></i>{/if}
						</span>
					{/each}
				</div>
				<a class="link-button small" href="?view=month&date={year}-{String(m + 1).padStart(2, '0')}-01">Open month</a>
			</div>
		{/each}
	</div>
{:else}
	<!-- agenda + list -->
	<section class="panel">
		<div class="panel-body">
			{#if mode === 'list'}
				<table class="data-table">
					<thead><tr><th>Date</th><th>Time</th><th>Event</th><th>Category</th><th>Location</th><th>Status</th></tr></thead>
					<tbody>
						{#each occurrences as o (o.eventId + o.occurrenceDate + o.startDate)}
							<tr>
								<td>{fmtDate(o.startDate)}{#if o.endDate !== o.startDate} – {fmtDate(o.endDate)}{/if}</td>
								<td>{timeLabel(o)}</td>
								<td><button type="button" class="link-button" onclick={() => (selected = o)}>{o.title}</button></td>
								<td><span class="ev-dot" style="background:{o.categoryColor}"></span>{o.categoryName}</td>
								<td>{o.location ?? '—'}</td>
								<td>{o.status} · {o.approval}</td>
							</tr>
						{:else}
							<tr><td colspan="6" class="muted">No events in this period.</td></tr>
						{/each}
					</tbody>
				</table>
			{:else}
				{#each occurrences as o (o.eventId + o.occurrenceDate + o.startDate)}
					<button type="button" class="agenda-row" onclick={() => (selected = o)}>
						<span class="date-pill">{o.startDate.slice(8)}<small>{o.startDate.slice(5, 7)}</small></span>
						<span><strong>{o.title}</strong><small>{fmtDate(o.startDate)} · {timeLabel(o)} · {o.categoryName} · {o.location ?? ''}</small></span>
					</button>
				{:else}
					<p class="muted">No upcoming events in the next 30 days.</p>
				{/each}
			{/if}
			{#if integrations.length}
				<h3 class="section-title">Linked deadlines &amp; schedules</h3>
				{#each integrations as item (item.kind + item.date + item.label)}
					<div class="agenda-row static">
						<span class="date-pill">{item.date.slice(8)}<small>{item.date.slice(5, 7)}</small></span>
						<span><strong>{item.label}</strong><small>{item.kind.replace('_', ' ')} · {item.detail}</small></span>
					</div>
				{/each}
			{/if}
		</div>
	</section>
{/if}

<style>
	.cal-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 4px; }
	.cal-head { font-weight: 700; font-size: 12px; text-align: center; padding: 6px 0; color: #475569; }
	.cal-cell { border: 1px solid #d8dee9; border-radius: 8px; min-height: 88px; padding: 4px 6px; background: #fff; display: flex; flex-direction: column; gap: 2px; }
	.cal-cell.outside { opacity: 0.45; }
	.cal-cell.holiday-cell { background: #fdf2f2; }
	.cal-cell.nonworking .cal-date { color: #b3261e; }
	.cal-date { font-size: 12px; font-weight: 700; }
	.ev-chip { --chip: #2563eb; display: block; width: 100%; text-align: left; font-size: 11px; line-height: 1.25; padding: 2px 6px; border-radius: 4px; border: 0; border-left: 3px solid var(--chip); background: color-mix(in srgb, var(--chip) 14%, white); color: #1e293b; cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.ev-chip:hover { background: color-mix(in srgb, var(--chip) 26%, white); }
	.hol-chip { font-size: 10px; font-weight: 700; color: #b3261e; background: #fde8e8; border-radius: 4px; padding: 1px 5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.hol-chip.override { color: #14632f; background: #def7e6; }
	.hol-chip.inline { display: inline-block; margin-top: 8px; }
	.more-label { font-size: 10px; color: #64748b; }
	.week-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 6px; }
	.week-col { border: 1px solid #d8dee9; border-radius: 8px; padding: 6px; min-height: 180px; background: #fff; }
	.week-head { font-weight: 700; font-size: 13px; display: block; margin-bottom: 6px; text-decoration: none; color: #142b4a; }
	.agenda-row { display: flex; gap: 12px; align-items: center; width: 100%; text-align: left; background: none; border: 0; border-bottom: 1px solid #e5eaf2; padding: 10px 4px; cursor: pointer; }
	.agenda-row.static { cursor: default; }
	.agenda-row small { display: block; color: #64748b; }
	.date-pill { min-width: 44px; text-align: center; background: #142b4a; color: #fff; border-radius: 8px; padding: 6px 4px; font-weight: 700; }
	.date-pill small { display: block; font-size: 9px; color: #cbd5e1; }
	.ev-dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 6px; }
	.year-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 12px; }
	.year-month { border: 1px solid #d8dee9; border-radius: 10px; padding: 10px; background: #fff; }
	.mini-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 1px; font-size: 10px; }
	.mini-cell { position: relative; text-align: center; padding: 2px 0; }
	.mini-cell.outside { opacity: 0.35; }
	.mini-dot { display: block; width: 5px; height: 5px; border-radius: 50%; background: #2563eb; margin: 0 auto; }
	.mini-dot.hol { background: #dc2626; }
	.modal-backdrop { position: fixed; inset: 0; background: rgba(15, 23, 42, 0.45); display: flex; align-items: center; justify-content: center; z-index: 60; padding: 16px; }
	.modal-card { position: relative; background: #fff; border-radius: 14px; padding: 22px; max-width: 480px; width: 100%; }
	.modal-close { position: absolute; top: 10px; right: 10px; }
	.chip { display: inline-block; color: #fff; font-size: 11px; font-weight: 700; padding: 2px 10px; border-radius: 999px; }
	.muted { color: #64748b; }
	.section-title { margin-top: 20px; }
	.data-table { width: 100%; border-collapse: collapse; }
	.data-table th, .data-table td { border-bottom: 1px solid #e5eaf2; padding: 8px; text-align: left; font-size: 13px; }
	@media (max-width: 720px) {
		.cal-grid, .week-grid { grid-template-columns: 1fr; }
		.cal-head { display: none; }
		.cal-cell { min-height: 0; }
	}
</style>
