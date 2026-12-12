<script lang="ts">
	import LeaveReports from '../../../../../lib/components/leave/LeaveReports.svelte';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
</script>

<svelte:head><title>College leave reports | SVIT CAMPUS360</title><meta name="description" content="University-wide faculty leave reports with CSV, Excel, PDF and print exports." /></svelte:head>

<LeaveReports {data} />
