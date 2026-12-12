<script lang="ts">
	import AssignmentForm from '../../../../../lib/components/assignments/AssignmentForm.svelte';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>New college assignment | SVIT CAMPUS360</title><meta name="description" content="Create and publish a faculty assignment with independent per-recipient tracking." /></svelte:head>

<section class="page-heading">
	<div><p class="eyebrow">ASSIGNMENTS</p><h1>New college assignment</h1><p>Complete the guided steps, preview the recipients, then save a draft or publish atomically.</p></div>
</section>

<AssignmentForm {data} {form} />
