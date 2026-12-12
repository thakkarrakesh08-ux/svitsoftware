<script lang="ts">
	import CalendarView from './CalendarView.svelte';

	let { data }: { data: any } = $props();
	const modes = ['month', 'week', 'day', 'agenda', 'list', 'year'];
	const anchorDate = $derived(new Date(data.anchor + 'T00:00:00Z'));
	function shift(days: number): string {
		const d = new Date(anchorDate.getTime() + days * 86400000);
		return d.toISOString().slice(0, 10);
	}
	function shiftMonth(months: number): string {
		const d = new Date(anchorDate.getTime());
		d.setUTCMonth(d.getUTCMonth() + months);
		return d.toISOString().slice(0, 10);
	}
	function navHref(dir: 1 | -1): string {
		const next =
			data.mode === 'week'
				? shift(7 * dir)
				: data.mode === 'day'
					? shift(dir)
					: data.mode === 'year'
						? shiftMonth(12 * dir)
						: shiftMonth(dir);
		return `?view=${data.mode}&date=${next}`;
	}
	const today = new Date().toISOString().slice(0, 10);
	const isManager = ['university_admin', 'principal', 'hod'].includes(data.role);
	const canCreate = isManager;
	const options = data.options;
</script>

{#if data.successMessage}
	<div class="alert success">Saved: {data.successMessage.replaceAll('-', ' ')}</div>
{/if}

<header class="page-head">
	<div>
		<p class="eyebrow">Academic Calendar</p>
		<h1>{data.mode === 'year' ? data.anchor.slice(0, 4) : data.mode} view</h1>
		<p class="muted">Showing {data.range.start} to {data.range.end} · timezone {data.timezone}</p>
	</div>
	<div class="head-actions">
		{#if canCreate}
			<a class="button primary" href="{data.basePath}/events/new">New event</a>
		{/if}
		<a class="button secondary" href="{data.basePath}/reminders">Reminders</a>
	</div>
</header>

<div class="toolbar">
	<nav class="mode-tabs" aria-label="Calendar view">
		{#each modes as m (m)}
			<a class:active={data.mode === m} href="?view={m}&date={data.anchor}">{m}</a>
		{/each}
	</nav>
	<div class="nav-buttons">
		<a class="button secondary small" href={navHref(-1)}>‹ Previous</a>
		<a class="button secondary small" href="?view={data.mode}&date={today}">Today</a>
		<a class="button secondary small" href={navHref(1)}>Next ›</a>
	</div>
</div>

<form class="filter-toolbar" method="GET">
	<input type="hidden" name="view" value={data.mode} />
	<label class="filter-field"><span>Search</span><input name="q" value={data.filters.q ?? ''} placeholder="Title, location…" /></label>
	<label class="filter-field"><span>Date</span><input type="date" name="date" value={data.anchor} onchange={(e) => e.currentTarget.form?.requestSubmit()} /></label>
	<label class="filter-field"><span>Category</span>
		<select name="category_id">
			<option value="">All categories</option>
			{#each options.categories as c (c.id)}<option value={c.id} selected={data.filters.category_id === c.id}>{c.category_name}</option>{/each}
		</select>
	</label>
	{#if data.role === 'university_admin'}
		<label class="filter-field"><span>College</span>
			<select name="college_id">
				<option value="">All colleges</option>
				{#each options.colleges as c (c.id)}<option value={c.id} selected={data.filters.college_id === c.id}>{c.college_name}</option>{/each}
			</select>
		</label>
	{/if}
	<label class="filter-field"><span>Department</span>
		<select name="department_id">
			<option value="">All departments</option>
			{#each options.departments as d (d.id)}<option value={d.id} selected={data.filters.department_id === d.id}>{d.department_name}</option>{/each}
		</select>
	</label>
	<label class="filter-field"><span>Branch</span>
		<select name="branch_id">
			<option value="">All branches</option>
			{#each options.branches as b (b.id)}<option value={b.id} selected={data.filters.branch_id === b.id}>{b.branch_name}</option>{/each}
		</select>
	</label>
	<label class="filter-field"><span>Semester</span>
		<select name="semester_id">
			<option value="">All semesters</option>
			{#each options.semesters as s (s.id)}<option value={s.id} selected={data.filters.semester_id === s.id}>{s.semester_name}</option>{/each}
		</select>
	</label>
	<label class="filter-field"><span>Status</span>
		<select name="event_status">
			<option value="">All</option>
			{#each ['draft', 'published', 'cancelled', 'completed'] as st (st)}<option selected={data.filters.event_status === st}>{st}</option>{/each}
		</select>
	</label>
	<label class="filter-field"><span>Approval</span>
		<select name="approval_status">
			<option value="">All</option>
			{#each ['not_required', 'pending', 'approved', 'rejected'] as st (st)}<option selected={data.filters.approval_status === st}>{st}</option>{/each}
		</select>
	</label>
	<button class="button primary small" type="submit">Filter</button>
	<a class="link-button" href="{data.basePath}?view={data.mode}&date={data.anchor}">Clear</a>
</form>

{#if data.pendingApprovals?.length}
	<section class="panel warn-panel">
		<header class="panel-header"><div><h2>Pending approvals ({data.pendingApprovals.length})</h2><p>Events waiting for a decision in your scope.</p></div></header>
		<div class="panel-body">
			{#each data.pendingApprovals as ev (ev.id)}
				<div class="agenda-row-static">
					<span><strong>{ev.event_title}</strong><small>{ev.start_date} · {ev.visibility}</small></span>
					<a class="link-button" href="{data.basePath}/events/{ev.id}">Review</a>
				</div>
			{/each}
		</div>
	</section>
{/if}

<CalendarView
	mode={data.mode}
	anchor={data.anchor}
	occurrences={data.occurrences}
	holidays={data.holidays}
	workingByDate={data.workingByDate}
	basePath={data.basePath}
	timezone={data.timezone}
	weekStart={data.weekStart}
	integrations={data.mode === 'agenda' || data.mode === 'list' ? data.integrations : []}
/>

{#if data.integrations?.length && data.mode !== 'agenda' && data.mode !== 'list'}
	<section class="panel">
		<header class="panel-header"><div><h2>Linked deadlines in view</h2><p>From assignments, lesson plans, attendance, leave, proxy and timetable.</p></div></header>
		<div class="panel-body">
			{#each data.integrations as item (item.kind + item.date + item.label + (item.sourceId ?? ''))}
				<div class="agenda-row-static">
					<span class="date-pill">{item.date.slice(8)}<small>{item.date.slice(5, 7)}</small></span>
					<span><strong>{item.label}</strong><small>{item.kind.replace('_', ' ')} · {item.detail}</small></span>
					{#if item.href}<a class="link-button" href={item.href}>Open source</a>{/if}
					{#if isManager && item.sourceId}
						<form method="POST" action="?/scheduleSource" class="inline-form">
							<input type="hidden" name="source_type" value={item.sourceType} />
							<input type="hidden" name="source_id" value={item.sourceId} />
							<button class="button secondary small" type="submit">Schedule reminders</button>
						</form>
					{/if}
				</div>
			{/each}
		</div>
	</section>
{/if}
