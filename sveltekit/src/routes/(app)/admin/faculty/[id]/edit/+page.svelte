<script lang="ts">
	import { page } from '$app/state';
	import FacultyForm from '../../../../../../lib/FacultyForm.svelte';
	import FacultyMasters from '../../../../../../lib/FacultyMasters.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let successMessage = $derived(page.url.searchParams.get('success'));
	let values = $derived(((form as { values?: Record<string, string> } | null)?.values ?? data.values) as Record<string, string>);
</script>

<svelte:head>
	<title>Edit Faculty | SVIT CAMPUS360</title>
</svelte:head>

<a class="back-link" href="/admin/faculty">← Back to faculty</a>

<section class="page-heading">
	<div>
		<p class="eyebrow">FACULTY MASTER</p>
		<h1>Edit Faculty</h1>
		<p>Update employment details. Changes are scoped to this university.</p>
	</div>
</section>

{#if form?.error}<div class="alert error-banner" role="alert">{form.error}</div>{/if}
{#if successMessage === 'updated'}<div class="success error-banner" role="status">Faculty details saved.</div>{/if}
{#if successMessage === 'designation'}<div class="success error-banner" role="status">Designation created.</div>{/if}
{#if successMessage === 'employment-type'}<div class="success error-banner" role="status">Employment type created.</div>{/if}

{#if successMessage === 'designation-updated'}<div class="success error-banner" role="status">Designation updated.</div>{/if}
{#if successMessage === 'employment-type-updated'}<div class="success error-banner" role="status">Employment type updated.</div>{/if}

<form method="POST" action="?/save" class="form-layout">
	<FacultyForm options={data.options} values={values} submitLabel="Save changes" idValue={String(data.faculty.id)} />
</form>

<FacultyMasters designations={data.options.allDesignations} employmentTypes={data.options.allEmploymentTypes} colleges={data.options.colleges} returnTo={`/admin/faculty/${data.faculty.id}/edit`} />
