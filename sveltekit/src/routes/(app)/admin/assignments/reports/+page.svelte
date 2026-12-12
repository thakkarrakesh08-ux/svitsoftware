<script lang="ts">
	import { Download, Printer } from '@lucide/svelte';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
	const qs = $derived(new URLSearchParams({ report: data.report, collegeId: data.filters.collegeId ?? '', departmentId: data.filters.departmentId ?? '', status: data.filters.status ?? 'all', from: data.filters.from ?? '', to: data.filters.to ?? '' }).toString());
</script>

<svelte:head><title>Assignment reports | SVIT CAMPUS360</title><meta name="description" content="University-wide assignment registers and completion reports with CSV, Excel, PDF and print exports." /></svelte:head>

<section class="page-heading">
	<div><p class="eyebrow">UNIVERSITY ADMIN</p><h1>Assignment reports</h1><p>Live reports from actual assignment records, scoped to this university. Completion = approved ÷ eligible recipients (excluding cancelled), with overdue derived from due timestamps server-side.</p></div>
	<div class="heading-actions no-print">
		<a class="secondary-button" href={`/api/assignments/export.csv?${qs}`}><Download size={14} /> CSV</a>
		<a class="secondary-button" href={`/api/assignments/export.xls?${qs}`}><Download size={14} /> Excel</a>
		<a class="secondary-button" href={`/api/assignments/export.pdf?${qs}`}><Download size={14} /> PDF</a>
		<button class="secondary-button" type="button" onclick={() => window.print()}><Printer size={14} /> Print</button>
	</div>
</section>

<section class="panel no-print" style="margin-bottom:16px">
	<div class="filter-toolbar" style="border:0">
		{#each data.reports as r (r.key)}<a class="secondary-button filter-submit" href={`/admin/assignments/reports?report=${r.key}`} style={data.report === r.key ? 'background:#142b4a;color:#fff' : ''}>{r.label}</a>{/each}
	</div>
	<form class="filter-toolbar" method="GET" action="/admin/assignments/reports" style="border-top:1px solid #edf0f5">
		<input type="hidden" name="report" value={data.report} />
		<label class="filter-field"><select name="collegeId" value={data.filters.collegeId ?? ''}><option value="">All colleges</option>{#each data.colleges as c (c.id)}<option value={c.id}>{c.college_name}</option>{/each}</select></label>
		<label class="filter-field"><select name="departmentId" value={data.filters.departmentId ?? ''}><option value="">All departments</option>{#each data.departments as d (d.id)}<option value={d.id}>{d.department_name}</option>{/each}</select></label>
		<label class="filter-field"><select name="categoryId" value={data.filters.categoryId ?? ''}><option value="">All categories</option>{#each data.categories as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
		<label class="filter-field"><select name="status" value={data.filters.status}><option value="all">All statuses</option>{#each data.statuses as s (s.code)}<option value={s.code}>{s.name}</option>{/each}</select></label>
		<label class="filter-field"><input type="date" name="from" value={data.filters.from} /></label>
		<label class="filter-field"><input type="date" name="to" value={data.filters.to} /></label>
		<button class="secondary-button filter-submit" type="submit">Apply</button>
	</form>
</section>

<section class="panel">
	<header class="panel-header"><div><h2>{data.report.replace(/-/g, ' ')} report</h2><p>Showing {data.rows.length} of {data.totalPreview} record(s). Exports include the full filtered set.</p></div></header>
	{#if data.rows.length}
		<div class="table-wrap"><table class="manager-table"><thead><tr>{#each data.headers as h (h)}<th>{h}</th>{/each}</tr></thead><tbody>
			{#each data.rows as row, i (i)}<tr>{#each data.headers as h (h)}<td>{String((row as Record<string, unknown>)[h] ?? '')}</td>{/each}</tr>{/each}
		</tbody></table></div>
	{:else}
		<div class="empty-state"><strong>No records for this report</strong></div>
	{/if}
</section>
