<script lang="ts">
	import MonitorTable from '../../../../../lib/components/assignments/MonitorTable.svelte';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Assignment monitoring dashboard | SVIT CAMPUS360</title><meta name="description" content="Department-wide view: acknowledgement, progress, submissions, overdue days and completion by faculty." /></svelte:head>

<section class="page-heading">
	<div><p class="eyebrow">FACULTY WORK MONITORING</p><h1>Assignment monitoring dashboard</h1><p>Department-wide view: acknowledgement, progress, submissions, overdue days and completion by faculty.</p></div>
	<div class="heading-actions">
		<a class="secondary-button" href="/api/assignments/export.csv?report=overdue">Export CSV</a>
		<a class="secondary-button" href="/api/assignments/export.xls?report=overdue">Excel</a>
		<a class="secondary-button" href="/api/assignments/export.pdf?report=overdue">PDF</a>
	</div>
</section>

<MonitorTable {data} {form} basePath="/hod/assignments/monitor" detailBase="/hod/assignments" showSuggestions={true} />
