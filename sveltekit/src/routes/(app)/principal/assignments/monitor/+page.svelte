<script lang="ts">
	import MonitorTable from '../../../../../lib/components/assignments/MonitorTable.svelte';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>College assignment monitoring | SVIT CAMPUS360</title><meta name="description" content="Every recipient record in your college with independent status, progress and overdue calculation." /></svelte:head>

<section class="page-heading">
	<div><p class="eyebrow">FACULTY WORK MONITORING</p><h1>College assignment monitoring</h1><p>Every recipient record in your college with independent status, progress and overdue calculation.</p></div>
	<div class="heading-actions">
		<a class="secondary-button" href="/api/assignments/export.csv?report=overdue">Export CSV</a>
		<a class="secondary-button" href="/api/assignments/export.xls?report=overdue">Excel</a>
		<a class="secondary-button" href="/api/assignments/export.pdf?report=overdue">PDF</a>
	</div>
</section>

<MonitorTable {data} {form} basePath="/principal/assignments/monitor" detailBase="/principal/assignments" showSuggestions={true} />
