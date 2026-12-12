<script lang="ts">
	import LeaveDetailView from '../../../../../lib/components/leave/LeaveDetailView.svelte';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Leave {data.application.leave_application_number} | SVIT CAMPUS360</title><meta name="description" content="College leave application with approval workflow, conflicts and timetable impact." /></svelte:head>

<LeaveDetailView {data} basePath="/admin/leave" backLabel="Back to faculty leave management" {form} firstHalfLabel={data.settingsLabels.firstHalf} secondHalfLabel={data.settingsLabels.secondHalf} />
