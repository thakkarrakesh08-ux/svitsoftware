<script lang="ts">
	import MastersManager from '../../../../../lib/components/assignments/MastersManager.svelte';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
	const successText: Record<string, string> = { master_created: 'Created.', master_updated: 'Updated.', master_deleted: 'Deleted.', settings_saved: 'Saved.' };
</script>

<svelte:head><title>Assignment statuses | SVIT CAMPUS360</title><meta name="description" content="Manage dynamic assignment assignment statuses." /></svelte:head>

<section class="page-heading"><div><p class="eyebrow">UNIVERSITY ADMIN · ASSIGNMENTS</p><h1>Assignment statuses</h1><p>Dynamic master data used by the assignment creation workflow. Deactivate instead of deleting when history may reference a record.</p></div></section>

<MastersManager {data} {form} kind="statuses" title="Assignment statuses" singular="Status" />
{#if data.successMessage}<p class="muted" style="margin-top:8px">{successText[data.successMessage] ?? data.successMessage}</p>{/if}
