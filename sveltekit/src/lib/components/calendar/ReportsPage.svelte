<script lang="ts">

	let { data }: { data: any } = $props();
	const reports: Array<{ key: string; label: string }> = [
		{ key: 'university-calendar', label: 'University Academic Calendar' },
		{ key: 'college-calendar', label: 'College Academic Calendar' },
		{ key: 'department-calendar', label: 'Department Academic Calendar' },
		{ key: 'annual-holidays', label: 'Annual Holiday List' },
		{ key: 'college-holidays', label: 'College-wise Holiday Report' },
		{ key: 'examination-calendar', label: 'Examination Calendar' },
		{ key: 'upcoming-events', label: 'Upcoming Event Report' },
		{ key: 'event-approvals', label: 'Event Approval Report' },
		{ key: 'pending-approvals', label: 'Pending Event Approval Report' },
		{ key: 'reminder-delivery', label: 'Reminder Delivery Report' },
		{ key: 'failed-reminders', label: 'Failed Reminder Report' },
		{ key: 'assignment-deadlines', label: 'Assignment Deadline Calendar' },
		{ key: 'lesson-plan-deadlines', label: 'Lesson Plan Deadline Calendar' },
		{ key: 'faculty-meetings', label: 'Faculty Meeting Calendar' },
		{ key: 'leave-calendar', label: 'Faculty Leave Calendar' },
		{ key: 'proxy-calendar', label: 'Proxy Schedule Calendar' },
		{ key: 'working-days', label: 'Working Days Report' },
		{ key: 'year-summary', label: 'Academic Year Event Summary' }
	];
	const current = reports.find((r) => r.key === data.report) ?? reports[0];
	const params = new URLSearchParams({
		report: data.report,
		date_from: data.filters.date_from ?? '',
		date_to: data.filters.date_to ?? '',
		college_id: data.filters.college_id ?? '',
		department_id: data.filters.department_id ?? '',
		category_id: data.filters.category_id ?? ''
	});
</script>

<header class="page-head">
	<div>
		<p class="eyebrow">Academic Calendar</p>
		<h1>Reports &amp; exports</h1>
		<p class="muted">Exports respect your role scope. Reminder delivery reports are administrator-only.</p>
	</div>
	<div class="head-actions">
		<button class="button secondary" onclick={() => window.print()}>Print</button>
	</div>
</header>

<form class="filter-toolbar no-print" method="GET">
	<label class="filter-field"><span>Report</span>
		<select name="report">
			{#each reports as r (r.key)}<option value={r.key} selected={data.report === r.key}>{r.label}</option>{/each}
		</select>
	</label>
	<label class="filter-field"><span>From</span><input type="date" name="date_from" value={data.filters.date_from ?? ''} /></label>
	<label class="filter-field"><span>To</span><input type="date" name="date_to" value={data.filters.date_to ?? ''} /></label>
	{#if data.role === 'university_admin'}
		<label class="filter-field"><span>College</span>
			<select name="college_id"><option value="">All</option>
				{#each data.options.colleges as c (c.id)}<option value={c.id} selected={data.filters.college_id === c.id}>{c.college_name}</option>{/each}
			</select>
		</label>
	{/if}
	<label class="filter-field"><span>Department</span>
		<select name="department_id"><option value="">All</option>
			{#each data.options.departments as d (d.id)}<option value={d.id} selected={data.filters.department_id === d.id}>{d.department_name}</option>{/each}
		</select>
	</label>
	<label class="filter-field"><span>Category</span>
		<select name="category_id"><option value="">All</option>
			{#each data.options.categories as c (c.id)}<option value={c.id} selected={data.filters.category_id === c.id}>{c.category_name}</option>{/each}
		</select>
	</label>
	<button class="button primary small" type="submit">Run report</button>
</form>

<div class="export-row no-print">
	<a class="button secondary small" href="/api/calendar/export.csv?{params.toString()}">Download CSV</a>
	<a class="button secondary small" href="/api/calendar/export.xls?{params.toString()}">Download Excel</a>
	<a class="button secondary small" href="/api/calendar/export.pdf?{params.toString()}">Download PDF</a>
	<span class="muted">{data.rows.length} row(s) · {current.label}</span>
</div>

<section class="panel">
	<header class="panel-header"><div><h2>{current.label}</h2><p>{data.filters.date_from ?? ''} → {data.filters.date_to ?? ''}</p></div></header>
	<div class="panel-body">
		{#if data.rows.length}
			<table class="data-table">
				<thead><tr>{#each data.headers as h (h)}<th>{h}</th>{/each}</tr></thead>
				<tbody>
					{#each data.rows as row (JSON.stringify(row))}
						<tr>{#each data.headers as h (h)}<td>{row[h] ?? ''}</td>{/each}</tr>
					{/each}
				</tbody>
			</table>
		{:else}
			<p class="muted">No rows for the selected filters.</p>
		{/if}
	</div>
</section>

<style>
	.export-row { display: flex; gap: 8px; align-items: center; margin: 12px 0; flex-wrap: wrap; }
	@media print {
		.no-print { display: none !important; }
	}
</style>