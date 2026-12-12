<script lang="ts">
	import StudentForm from '../../../../../../lib/StudentForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let values = $derived((form?.values ?? data.values) as Record<string, string>);
</script>

<svelte:head>
	<title>Edit Student | SVIT CAMPUS360</title>
</svelte:head>

<a class="back-link" href={`/admin/students/${data.student.id}`}>← Back to profile</a>

<section class="page-heading">
	<div>
		<p class="eyebrow">STUDENT MASTER</p>
		<h1>Edit Student</h1>
		<p>Update personal details, academic placement and admission identifiers.</p>
	</div>
</section>

{#if form?.error}<div class="alert error-banner" role="alert">{form.error}</div>{/if}

<form method="POST" enctype="multipart/form-data" class="form-layout">
	<StudentForm options={data.options} values={values} submitLabel="Save changes" idValue={String(data.student.id)} />
</form>
