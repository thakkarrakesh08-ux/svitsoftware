<script lang="ts">
	import MonitorTable from '../../../../../../lib/components/assignments/MonitorTable.svelte';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Assignment monitor | SVIT CAMPUS360</title><meta name="description" content="Live monitoring for this assignment — overdue is calculated server-side from due timestamps." /></svelte:head>

<section class="page-heading">
	<div><p class="eyebrow">FACULTY WORK MONITORING</p><h1>Assignment monitor</h1><p>Live monitoring for this assignment — overdue is calculated server-side from due timestamps.</p></div>
	<div class="heading-actions">
		<a class="secondary-button" href="/api/assignments/export.csv?report=overdue">Export CSV</a>
		<a class="secondary-button" href="/api/assignments/export.xls?report=overdue">Excel</a>
		<a class="secondary-button" href="/api/assignments/export.pdf?report=overdue">PDF</a>
	</div>
</section>

<MonitorTable {data} {form} basePath="/hod/assignments" detailBase="/hod/assignments" showSuggestions={false} />
