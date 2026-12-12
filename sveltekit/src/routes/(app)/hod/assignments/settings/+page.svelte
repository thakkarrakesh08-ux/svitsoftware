<script lang="ts">
	import SettingsForm from '../../../../../lib/components/assignments/SettingsForm.svelte';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
</script>

<svelte:head><title>Assignment settings | SVIT CAMPUS360</title><meta name="description" content="Effective assignment settings for your department." /></svelte:head>

<section class="page-heading"><div><p class="eyebrow">ASSIGNMENTS</p><h1>Assignment settings</h1><p>Effective settings inherited from your college/university. College-level changes are made by your Principal.</p></div></section>

<SettingsForm {data} readonly />
