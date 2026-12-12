<script lang="ts">
	import SettingsForm from '../../../../../lib/components/assignments/SettingsForm.svelte';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>College assignment settings | SVIT CAMPUS360</title><meta name="description" content="College-level assignment settings with university inheritance." /></svelte:head>

<section class="page-heading"><div><p class="eyebrow">PRINCIPAL</p><h1>College assignment settings</h1><p>Your college settings override university defaults for assignments in your college only.</p></div></section>

<SettingsForm {data} {form} />
