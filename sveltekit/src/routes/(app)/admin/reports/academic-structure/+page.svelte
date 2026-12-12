<script lang="ts">
	import { ArrowLeft, Download, FileText, Printer, Table2 } from '@lucide/svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	function queryString() {
		const params = new URLSearchParams();
		params.set('report', data.key);
		if (data.collegeId) params.set('college_id', data.collegeId);
		return params.toString();
	}
</script>

<svelte:head><title>Academic reports | SVIT CAMPUS360</title></svelte:head>

<section class="page-heading print-hidden">
	<div>
		<p class="eyebrow">REPORTS</p>
		<h1>Academic structure reports</h1>
		<p>Live, tenant-scoped reports for {data.university.name}. Export to CSV/Excel or print to PDF.</p>
	</div>
	<div class="heading-actions">
		<a class="secondary-button" href="/admin/academic-structure"><ArrowLeft size={15} /> Structure</a>
		<a class="secondary-button" href={`/admin/reports/academic-structure/export.csv?${queryString()}`}><Download size={15} /> CSV</a>
		<a class="secondary-button" href={`/admin/reports/academic-structure/export.xls?${queryString()}`}><Table2 size={15} /> Excel</a>
		<button class="primary-button" type="button" onclick={() => window.print()}><Printer size={15} /> Print / PDF</button>
	</div>
</section>

<nav class="report-tabs print-hidden" aria-label="Report type">
	{#each data.definitions as definition (definition.key)}
		<a class:active={definition.key === data.key} href={`/admin/reports/academic-structure?report=${definition.key}${data.collegeId ? `&college_id=${data.collegeId}` : ''}`}>
			{definition.label}
		</a>
	{/each}
</nav>

<form class="manager-filters print-hidden" method="GET" action="/admin/reports/academic-structure">
	<input type="hidden" name="report" value={data.key} />
	<label>
		<span>College</span>
		<select name="college_id" value={data.collegeId}>
			<option value="">All colleges</option>
			{#each data.colleges as college (college.id)}
				<option value={college.id}>{college.label} · {college.code}</option>
			{/each}
		</select>
	</label>
	<button class="secondary-button" type="submit">Apply</button>
</form>

<section class="panel report-panel">
	<header class="panel-header">
		<div>
			<h2>{data.report.title}</h2>
			<p>{data.report.rows.length.toLocaleString()} row(s) · generated {new Date(data.report.generatedAt).toLocaleString('en')}</p>
		</div>
		<span class="report-badge"><FileText size={14} /> Live data</span>
	</header>
	{#if data.report.rows.length}
		<div class="table-wrap">
			<table class="manager-table report-table">
				<thead>
					<tr>{#each data.report.columns as column (column)}<th>{column}</th>{/each}</tr>
				</thead>
				<tbody>
					{#each data.report.rows as row, index (index)}
						<tr>
							{#each row as cell, cellIndex (cellIndex)}<td>{cell}</td>{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<div class="empty-state"><strong>No data for this report</strong>Add academic structure records or change the filters.</div>
	{/if}
</section>
