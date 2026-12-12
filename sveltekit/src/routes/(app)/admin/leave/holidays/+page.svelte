<script lang="ts">
	import LeaveHolidaysManager from '../../../../../lib/components/leave/LeaveHolidaysManager.svelte';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>University holidays & weekly offs | SVIT CAMPUS360</title><meta name="description" content="Manage holidays and weekly-off rules for your college." /></svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">UNIVERSITY ADMIN · HOLIDAYS</p>
		<h1>Holidays &amp; weekly offs</h1>
		<p>University-wide, college-wide and department holidays, plus recurring weekly-off rules. Each holiday's scope is chosen in the form.</p>
	</div>
</section>

<LeaveHolidaysManager {data} {form} actionBase="/admin/leave/holidays" />
