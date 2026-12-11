<script lang="ts">
	import { Download, Printer } from '@lucide/svelte';
	import { PROXY_STATUSES } from '../../shared/proxy-utils';

	type Props = { data: any };
	let { data }: Props = $props();
	const f = $derived(data.filters ?? {});
	const qs = $derived(
		new URLSearchParams({
			report: data.report,
			status: f.status ?? 'all',
			faculty: f.facultyId ?? '',
			original: f.originalFacultyId ?? '',
			college: f.collegeId ?? '',
			department: f.departmentId ?? '',
			from: f.from ?? '',
			to: f.to ?? ''
		}).toString()
	);
</script>

<section class="page-heading">
	<div>
		<p class="eyebrow">FACULTY PROXY</p>
		<h1>Proxy reports</h1>
		<p>Live reports from actual proxy records, scoped to your role. Exports include the full filtered set.</p>
	</div>
	<div class="heading-actions no-print">
		<a class="secondary-button" href={`/api/proxy/export.csv?${qs}`}><Download size={14} /> CSV</a>
		<a class="secondary-button" href={`/api/proxy/export.xls?${qs}`}><Download size={14} /> Excel</a>
		<a class="secondary-button" href={`/api/proxy/export.pdf?${qs}`}><Download size={14} /> PDF</a>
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
		<label class="filter-field"><select name="status" value={f.status ?? 'all'}><option value="all">All statuses</option>{#each PROXY_STATUSES as s (s)}<option value={s}>{s}</option>{/each}</select></label>
		{#if data.people?.length}
			<label class="filter-field"><select name="faculty" value={f.facultyId ?? ''}><option value="">All proxy faculty</option>{#each data.people as p (p.id)}<option value={p.id}>{p.full_name}</option>{/each}</select></label>
		{/if}
		{#if data.colleges?.length}
			<label class="filter-field"><select name="college" value={f.collegeId ?? ''}><option value="">All colleges</option>{#each data.colleges as c (c.id)}<option value={c.id}>{c.college_name}</option>{/each}</select></label>
		{/if}
		<label class="filter-field"><select name="department" value={f.departmentId ?? ''}><option value="">All departments</option>{#each data.departments as d (d.id)}<option value={d.id}>{d.department_name}</option>{/each}</select></label>
		<label class="filter-field"><input type="date" name="from" value={f.from ?? ''} /></label>
		<label class="filter-field"><input type="date" name="to" value={f.to ?? ''} /></label>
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
