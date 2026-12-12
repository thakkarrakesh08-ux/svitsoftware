<script lang="ts">
	import { ArrowLeft } from '@lucide/svelte';
	import { page } from '$app/state';
	import CollegeForm from '../../../../../../lib/CollegeForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let warningMessage = $derived(page.url.searchParams.get('warning'));
	let successMessage = $derived(page.url.searchParams.get('success'));
</script>

<svelte:head><title>Edit {data.college.college_name} | SVIT CAMPUS360</title></svelte:head>

<section class="page-heading">
	<div><p class="eyebrow">COLLEGE MANAGEMENT</p><h1>Edit college</h1><p>Update {data.college.college_name} and its institution-specific configuration.</p></div>
	<a class="secondary-button" href={`/admin/colleges/${data.college.id}`}><ArrowLeft size={15} /> College details</a>
</section>
{#if successMessage === 'updated'}
	<div class="success error-banner" role="status">College details saved successfully.</div>
{/if}
{#if warningMessage === 'logo-cleanup'}
	<div class="alert error-banner" role="status">College saved, but the replaced private logo could not be removed. Remove it manually from Supabase Storage.</div>
{/if}

<CollegeForm
	mode="edit"
	college={data.college}
	logoUrl={data.logoUrl}
	principals={data.principals}
	errorMessage={form?.error}
/>
