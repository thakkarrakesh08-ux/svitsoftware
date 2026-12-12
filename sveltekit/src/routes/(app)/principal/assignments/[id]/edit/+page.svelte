<script lang="ts">
	import AssignmentForm from '../../../../../../lib/components/assignments/AssignmentForm.svelte';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Edit assignment draft | SVIT CAMPUS360</title><meta name="description" content="Edit a draft assignment before publishing." /></svelte:head>

<a class="back-link" href={`/principal/assignments/${data.assignment.id}`}>← Back to assignment</a>
<section class="page-heading">
	<div><p class="eyebrow">ASSIGNMENT {data.assignment.assignment_number}</p><h1>Edit draft</h1><p>Only drafts can be edited. After publishing, use authorized actions (extend, instructions update, cancel) — every change is recorded.</p></div>
</section>

<AssignmentForm {data} assignment={data.assignment} {form} />
