<script lang="ts">
	import MonitorTable from '../../../../../lib/components/assignments/MonitorTable.svelte';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Review submissions | SVIT CAMPUS360</title><meta name="description" content="Submitted work awaiting your review. Open an assignment to approve, reject, return for revision or request more information — per recipient." /></svelte:head>

<section class="page-heading">
	<div><p class="eyebrow">FACULTY WORK MONITORING</p><h1>Review submissions</h1><p>Submitted work awaiting your review. Open an assignment to approve, reject, return for revision or request more information — per recipient.</p></div>
	<div class="heading-actions">
		<a class="secondary-button" href="/api/assignments/export.csv?report=overdue">Export CSV</a>
		<a class="secondary-button" href="/api/assignments/export.xls?report=overdue">Excel</a>
		<a class="secondary-button" href="/api/assignments/export.pdf?report=overdue">PDF</a>
	</div>
</section>

<MonitorTable {data} {form} basePath="/hod/assignments/review" detailBase="/hod/assignments" showSuggestions={false} />
