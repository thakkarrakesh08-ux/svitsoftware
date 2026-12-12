<script lang="ts">
	import { page } from '$app/state';
import FacultyForm from '../../../../../lib/FacultyForm.svelte';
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

<section class="panel" style="margin-top:15px">
	<header class="panel-header"><div><h2>Quick masters</h2><p>Designations and employment types used in the form above.</p></div></header>
	<div style="display:grid;grid-template-columns:1fr 1fr;gap:0">
		<form method="POST" action="?/createDesignation" class="form-stack" style="padding:19px">
			<strong style="font-size:11px">New designation</strong>
			<label class="form-field"><span>Name</span><input name="designation_name" required placeholder="e.g. Assistant Professor" /></label>
			<label class="form-field"><span>Code</span><input name="designation_code" required placeholder="ASST-PROF" /></label>
			<button class="secondary-button" type="submit" style="justify-self:start">Add designation</button>
			{#if data.options.designations.length}<div class="chip-row" style="margin:0">{#each data.options.designations as d (d.id)}<code>{d.designation_code}</code>{/each}</div>{/if}
		</form>
		<form method="POST" action="?/createEmploymentType" class="form-stack" style="padding:19px;border-left:1px solid #edf0f5">
			<strong style="font-size:11px">New employment type</strong>
			<label class="form-field"><span>Name</span><input name="employment_type_name" required placeholder="e.g. Permanent" /></label>
			<label class="form-field"><span>Code</span><input name="employment_type_code" required placeholder="PERMANENT" /></label>
			<button class="secondary-button" type="submit" style="justify-self:start">Add employment type</button>
			{#if data.options.employmentTypes.length}<div class="chip-row" style="margin:0">{#each data.options.employmentTypes as t (t.id)}<code>{t.employment_type_code}</code>{/each}</div>{/if}
		</form>
	</div>
</section>
