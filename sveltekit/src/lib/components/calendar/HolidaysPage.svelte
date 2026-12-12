<script lang="ts">
	import { DAY_NAMES } from '../../shared/calendar-schemas';

	let { data, form }: { data: any; form: any } = $props();
	const isAdmin = data.role === 'university_admin';
	const previewRows: any[] = form?.previewRows ?? [];
</script>

{#if form?.error}<div class="alert error">{form.error}</div>{/if}
{#if data.successMessage}<div class="alert success">Done: {data.successMessage.replaceAll('-', ' ')}</div>{/if}

<header class="page-head">
	<div>
		<p class="eyebrow">Academic Calendar</p>
		<h1>Holidays &amp; Working Days</h1>
		<p class="muted">Each college keeps its own holiday calendar. Approved holidays never overwrite timetable entries — conflicts are reported on the event page.</p>
	</div>
	<div class="head-actions"><a class="button secondary" href="{data.basePath}">Calendar</a></div>
</header>

<section class="panel">
	<header class="panel-header"><div><h2>This month</h2><p>Working-day status honours special working-day overrides first, then approved holidays, then configured working days / weekly off days.</p></div></header>
	<div class="panel-body">
		<div class="wd-grid">
			{#each Object.entries(data.workingByDate) as [ds, working] (ds)}
				<span class="wd-cell" class:off={!working} title="{ds}: {working ? 'Working day' : 'Non-working'}">{ds.slice(8)}</span>
			{/each}
		</div>
		<p class="muted small">Day numbers of the current calendar month. Red = non-working.</p>
	</div>
</section>

<div class="two-col">
	<section class="panel">
		<header class="panel-header"><div><h2>Holidays</h2></div></header>
		<div class="panel-body">
			{#each data.holidays as h (h.id)}
				<div class="agenda-row-static">
					<span><strong>{h.holiday_name}</strong><small class="cell-subtitle">{h.holiday_type} · {h.start_date} → {h.end_date}{#if h.is_working_day_override} · special working day{/if}{#if h.college_id === null} · university-wide{/if} · {h.approval_status}</small></span>
					{#if h.approval_status === 'pending' && isAdmin}
						<form method="POST" action="?/approveHoliday" class="inline-form">
							<input type="hidden" name="id" value={h.id} /><input type="hidden" name="decision" value="approved" />
							<button class="button primary small" type="submit">Approve</button>
						</form>
						<form method="POST" action="?/approveHoliday" class="inline-form">
							<input type="hidden" name="id" value={h.id} /><input type="hidden" name="decision" value="rejected" />
							<button class="button danger small" type="submit">Reject</button>
						</form>
					{/if}
				</div>
			{:else}
				<p class="muted">No holidays in this window.</p>
			{/each}
		</div>
	</section>

	<div class="stack-col">
		<section class="panel">
			<header class="panel-header"><div><h2>Add / edit holiday</h2></div></header>
			<div class="panel-body">
				<form method="POST" action="?/upsertHoliday" class="stack-form">
					<label class="form-field"><span>Name *</span><input name="holiday_name" required /></label>
					<label class="form-field"><span>Type</span>
						<select name="holiday_type">
							{#each ['public', 'college', 'government', 'university', 'festival', 'optional', 'vacation', 'special_working_day', 'other'] as t (t)}<option>{t}</option>{/each}
						</select>
					</label>
					{#if isAdmin}
						<label class="form-field"><span>College (blank = university-wide)</span>
							<select name="college_id"><option value="">University-wide</option>
								{#each data.options.colleges as c (c.id)}<option value={c.id}>{c.college_name}</option>{/each}
							</select>
						</label>
					{/if}
					<label class="form-field"><span>Department exception (optional)</span>
						<select name="department_id"><option value="">All departments</option>
							{#each data.options.departments as d (d.id)}<option value={d.id}>{d.department_name}</option>{/each}
						</select>
					</label>
					<div class="form-section-grid">
						<label class="form-field"><span>Start *</span><input type="date" name="start_date" required /></label>
						<label class="form-field"><span>End *</span><input type="date" name="end_date" required /></label>
					</div>
					<label class="checkbox-field"><input type="checkbox" name="is_optional" /> Optional holiday</label>
					<label class="checkbox-field"><input type="checkbox" name="is_working_day_override" /> Special working day (overrides weekly off / holiday)</label>
					<label class="checkbox-field"><input type="checkbox" name="confirm_duplicate" /> Create anyway if a duplicate date range exists</label>
					<button class="button primary" type="submit">Save holiday</button>
				</form>
			</div>
		</section>

		<section class="panel">
			<header class="panel-header"><div><h2>Working days</h2><p>Overrides the weekly-off default for an effective period.</p></div></header>
			<div class="panel-body">
				{#each data.workingDayRules as w (w.id)}
					<p class="recipient-line">{DAY_NAMES[w.day_of_week]}: <strong>{w.is_working_day ? 'Working' : 'Off'}</strong>{#if w.working_hours_start}<small> {w.working_hours_start.slice(0, 5)}–{w.working_hours_end?.slice(0, 5)}</small>{/if}<small> · from {w.effective_from ?? '—'} to {w.effective_to ?? '—'}{#if w.college_id} · college-specific{/if}</small></p>
				{:else}
					<p class="muted">No configured overrides — defaults from calendar settings apply.</p>
				{/each}
				<form method="POST" action="?/upsertWorkingDay" class="stack-form">
					<label class="form-field"><span>Day of week</span>
						<select name="day_of_week">{#each DAY_NAMES as d, i (d)}<option value={i}>{d}</option>{/each}</select>
					</label>
					{#if isAdmin}
						<label class="form-field"><span>College (blank = university default)</span>
							<select name="college_id"><option value="">University default</option>
								{#each data.options.colleges as c (c.id)}<option value={c.id}>{c.college_name}</option>{/each}
							</select>
						</label>
					{/if}
					<label class="checkbox-field"><input type="checkbox" name="is_working_day" checked /> Working day</label>
					<div class="form-section-grid">
						<label class="form-field"><span>Hours from</span><input type="time" name="working_hours_start" /></label>
						<label class="form-field"><span>Hours to</span><input type="time" name="working_hours_end" /></label>
						<label class="form-field"><span>Effective from</span><input type="date" name="effective_from" /></label>
						<label class="form-field"><span>Effective to</span><input type="date" name="effective_to" /></label>
					</div>
					<button class="button primary" type="submit">Save working day</button>
				</form>
			</div>
		</section>

		<section class="panel">
			<header class="panel-header"><div><h2>Import holidays (CSV)</h2><p>Columns: holiday_name, holiday_type, start_date, end_date, college_code, is_optional. Duplicates are detected and skipped.</p></div></header>
			<div class="panel-body">
				<form method="POST" action="?/holidayImportPreview" class="stack-form" enctype="multipart/form-data">
					<label class="form-field"><span>CSV file</span><input type="file" name="file" accept=".csv,text/csv" /></label>
					<label class="form-field"><span>…or paste CSV</span><textarea name="csv_text" rows="4" placeholder="holiday_name,holiday_type,start_date,end_date&#10;New Year,public,2027-01-01,2027-01-01,"></textarea></label>
					<button class="button secondary" type="submit">Preview import</button>
				</form>
				{#if previewRows.length}
					<table class="data-table">
						<thead><tr><th>Name</th><th>Dates</th><th>College</th><th>Status</th></tr></thead>
						<tbody>
							{#each previewRows as r (r.holiday_name + r.start_date)}
								<tr><td>{r.holiday_name}</td><td>{r.start_date} → {r.end_date}</td><td>{r.college_code || 'default'}</td>
								<td>{#if r.invalid}<span class="chip-ref rejected">invalid: {r.invalid}</span>{:else if r.duplicateOf}<span class="chip-ref pending">duplicate of {r.duplicateOf}</span>{:else}<span class="chip-ref approved">ready</span>{/if}</td></tr>
							{/each}
						</tbody>
					</table>
					<form method="POST" action="?/importHolidays">
						<input type="hidden" name="rows_json" value={JSON.stringify(previewRows)} />
						<button class="button primary" type="submit">Import ready rows</button>
					</form>
				{/if}
			</div>
		</section>
	</div>
</div>

<style>
	.wd-grid { display: flex; flex-wrap: wrap; gap: 4px; }
	.wd-cell { width: 34px; height: 34px; display: grid; place-items: center; border: 1px solid #d8dee9; border-radius: 8px; font-size: 12px; font-weight: 700; background: #eef7ee; }
	.wd-cell.off { background: #fdecec; color: #b3261e; }
	.two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; align-items: start; }
	.stack-col { display: grid; gap: 16px; }
	.stack-form { display: grid; gap: 10px; }
	.recipient-line { border-bottom: 1px solid #e5eaf2; padding: 6px 0; margin: 0; }
	.small { font-size: 12px; }
	@media (max-width: 900px) { .two-col { grid-template-columns: 1fr; } }
</style>
