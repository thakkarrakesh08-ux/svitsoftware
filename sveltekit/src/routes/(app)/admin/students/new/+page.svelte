<script lang="ts">
	import StudentForm from '../../../../../lib/StudentForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let values = $derived((form?.values ?? {}) as Record<string, string>);
</script>

<svelte:head>
	<title>Add Student | SVIT CAMPUS360</title>
</svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">STUDENT MASTER</p>
		<h1>Add New Student</h1>
		<p>Creates the student master record with academic placement. Guardian, address and document details can be added from the student profile afterwards.</p>
	</div>
</section>

{#if form?.error}<div class="alert error-banner" role="alert">{form.error}</div>{/if}

<form method="POST" enctype="multipart/form-data" class="form-layout">
	<StudentForm options={data.options} values={values} submitLabel="Create student" />
</form>
