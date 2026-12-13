<script lang="ts">
	import { page } from '$app/state';
import FacultyForm from '../../../../../lib/FacultyForm.svelte';
import FacultyMasters from '../../../../../lib/FacultyMasters.svelte';
import type { PageProps } from './$types';

let { data, form }: PageProps = $props();
let successMessage = $derived(page.url.searchParams.get('success'));
</script>

<svelte:head>
	<title>Add Faculty | SVIT CAMPUS360</title>
</svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">FACULTY MASTER</p>
		<h1>Add New Faculty</h1>
		<p>Create a faculty master record. Designation and employment type come from dynamic masters and can be scoped university-wide or to a college.</p>
	</div>
</section>

{#if form?.error}<div class="alert error-banner" role="alert">{form.error}</div>{/if}
{#if successMessage === 'designation'}<div class="success error-banner" role="status">Designation created.</div>{/if}
{#if successMessage === 'employment-type'}<div class="success error-banner" role="status">Employment type created.</div>{/if}
{#if successMessage === 'designation-updated'}<div class="success error-banner" role="status">Designation updated.</div>{/if}
{#if successMessage === 'employment-type-updated'}<div class="success error-banner" role="status">Employment type updated.</div>{/if}

<form method="POST" action="?/create" class="form-layout">
	<FacultyForm options={data.options} submitLabel="Create faculty" />
</form>

<FacultyMasters designations={data.options.allDesignations} employmentTypes={data.options.allEmploymentTypes} colleges={data.options.colleges} returnTo="/admin/faculty/new" />
