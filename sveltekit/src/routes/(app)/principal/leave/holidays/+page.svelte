<script lang="ts">
	import LeaveHolidaysManager from '../../../../../lib/components/leave/LeaveHolidaysManager.svelte';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>College holidays & weekly offs | SVIT CAMPUS360</title><meta name="description" content="Manage holidays and weekly-off rules for your college." /></svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">PRINCIPAL · HOLIDAYS</p>
		<h1>Holidays &amp; weekly offs</h1>
		<p>College-wide and department holidays for your college, plus recurring weekly-off rules. University-wide holidays are managed by the University Admin.</p>
	</div>
</section>

<LeaveHolidaysManager {data} {form} actionBase="/principal/leave/holidays" />
