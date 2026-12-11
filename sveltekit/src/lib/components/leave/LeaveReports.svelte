<script lang="ts">
	import { Download, Printer } from '@lucide/svelte';

	type Props = { data: any };
	let { data }: Props = $props();
	const f = $derived(data.filters ?? {});
	const qs = $derived(
		new URLSearchParams({
			report: data.report,
			status: f.status ?? 'all',
			leave_type: f.leaveTypeId ?? '',
			faculty: f.facultyId ?? '',
			college: f.collegeId ?? '',
			department: f.departmentId ?? '',
			from: f.from ?? '',
			to: f.to ?? '',
			...(f.emergency ? { emergency: '1' } : {})
		}).toString()
	);
	const statuses = [
		['all', 'All statuses'],
		['pending', 'Pending'],
		['clarification_requested', 'Clarification requested'],
		['approved', 'Approved'],
		['rejected', 'Rejected'],
		['cancelled', 'Cancelled'],
		['cancellation_requested', 'Cancellation requested']
	] as const;
</script>

<section class="page-heading">
	<div>
		<p class="eyebrow">FACULTY LEAVE</p>
		<h1>Leave reports</h1>
		<p>Live reports from actual leave records, scoped to your role. Exports include the full filtered set.</p>
	</div>
	<div class="heading-actions no-print">
		<a class="secondary-button" href={`/api/leave/export.csv?${qs}`}><Download size={14} /> CSV</a>
		<a class="secondary-button" href={`/api/leave/export.xls?${qs}`}><Download size={14} /> Excel</a>
		<a class="secondary-button" href={`/api/leave/export.pdf?${qs}`}><Download size={14} /> PDF</a>
		<button class="secondary-button" type="button" onclick={() => window.print()}><Printer size={14} /> Print</button>
	</div>
</section>

<section class="panel no-print" style="margin-bottom:16px">
	<div class="filter-toolbar" style="border:0">
		{#each data.reports as r (r.key)}
			<a class="secondary-button filter-submit" href={`${data.basePath}?report=${r.key}`} style={data.report === r.key ? 'background:#142b4a;color:#fff' : ''}>{r.label}</a>
		{/each}
	</div>
	<form class="filter-toolbar" method="GET" action={data.basePath} style="border-top:1px solid #edf0f5">
		<input type="hidden" name="report" value={data.report} />
		<label class="filter-field"><select name="status" value={f.status ?? 'all'}>{#each statuses as [v, l] (v)}<option value={v}>{l}</option>{/each}</select></label>
		<label class="filter-field"><select name="leave_type" value={f.leaveTypeId ?? ''}><option value="">All leave types</option>{#each data.types as t (t.id)}<option value={t.id}>{t.leave_code} — {t.leave_name}</option>{/each}</select></label>
		{#if data.people?.length}
			<label class="filter-field"><select name="faculty" value={f.facultyId ?? ''}><option value="">All faculty</option>{#each data.people as p (p.id)}<option value={p.id}>{p.full_name}</option>{/each}</select></label>
		{/if}
		{#if data.colleges?.length}
			<label class="filter-field"><select name="college" value={f.collegeId ?? ''}><option value="">All colleges</option>{#each data.colleges as c (c.id)}<option value={c.id}>{c.college_name}</option>{/each}</select></label>
		{/if}
		<label class="filter-field"><select name="department" value={f.departmentId ?? ''}><option value="">All departments</option>{#each data.departments as d (d.id)}<option value={d.id}>{d.department_name}</option>{/each}</select></label>
		<label class="filter-field"><input type="date" name="from" value={f.from ?? ''} /></label>
		<label class="filter-field"><input type="date" name="to" value={f.to ?? ''} /></label>
		<label class="checkbox-field"><input type="checkbox" name="emergency" value="1" checked={!!f.emergency} /> Emergency only</label>
		<button class="secondary-button filter-submit" type="submit">Apply</button>
	</form>
</section>

<section class="panel">
	<header class="panel-header"><div><h2>{data.reportTitle}</h2><p>Showing {data.rows.length} of {data.totalPreview} record(s).</p></div></header>
	{#if data.rows.length}
		<div class="table-wrap"><table class="manager-table"><thead><tr>{#each data.headers as h (h)}<th>{h}</th>{/each}</tr></thead><tbody>
			{#each data.rows as row, i (i)}<tr>{#each data.headers as h (h)}<td>{String((row as Record<string, unknown>)[h] ?? '')}</td>{/each}</tr>{/each}
		</tbody></table></div>
	{:else}
		<div class="empty-state"><strong>No records for this report</strong>Try a different report or wider filters.</div>
	{/if}
</section>
