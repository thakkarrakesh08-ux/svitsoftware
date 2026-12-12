<script lang="ts">
	import MonitorTable from '../../../../../lib/components/assignments/MonitorTable.svelte';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Overdue assignments | SVIT CAMPUS360</title><meta name="description" content="Open recipient assignments past their due date (or revision deadline), calculated server-side." /></svelte:head>

<section class="page-heading">
	<div><p class="eyebrow">FACULTY WORK MONITORING</p><h1>Overdue assignments</h1><p>Open recipient assignments past their due date (or revision deadline), calculated server-side.</p></div>
	<div class="heading-actions">
		<a class="secondary-button" href="/api/assignments/export.csv?report=overdue">Export CSV</a>
		<a class="secondary-button" href="/api/assignments/export.xls?report=overdue">Excel</a>
		<a class="secondary-button" href="/api/assignments/export.pdf?report=overdue">PDF</a>
	</div>
</section>

<MonitorTable {data} {form} basePath="/hod/assignments/overdue" detailBase="/hod/assignments" showSuggestions={false} />
