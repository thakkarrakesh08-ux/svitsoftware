<script lang="ts">
	import { ArrowLeft } from '@lucide/svelte';
	import CollegeForm from '../../../../../lib/CollegeForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Add college | SVIT CAMPUS360</title></svelte:head>

<div class="page-heading">
	<div>
		<p class="eyebrow">COLLEGE MANAGEMENT</p>
		<h1>Add a new college</h1>
		<p>Create a college record under {data.university.name}.</p>
	</div>
	<a class="secondary-button" href="/admin/colleges"><ArrowLeft size={15} /> Back to colleges</a>
</div>

<CollegeForm
	mode="create"
	college={{}}
	logoUrl={null}
	principals={[]}
	errorMessage={form?.error}
/>
