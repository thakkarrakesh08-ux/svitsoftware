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
		<p>Create a faculty master record. Link a login profile UUID only if the person already has a Supabase Auth account.</p>
	</div>
</section>

{#if form?.error}<div class="alert error-banner" role="alert">{form.error}</div>{/if}
{#if successMessage === 'designation'}<div class="success error-banner" role="status">Designation created.</div>{/if}
{#if successMessage === 'employment-type'}<div class="success error-banner" role="status">Employment type created.</div>{/if}

<form method="POST" action="?/create" class="form-layout">
	<FacultyForm options={data.options} submitLabel="Create faculty" />
</form>

<FacultyMasters designations={data.options.designations} employmentTypes={data.options.employmentTypes} returnTo="/admin/faculty/new" />
