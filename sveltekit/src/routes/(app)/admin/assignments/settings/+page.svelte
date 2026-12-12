<script lang="ts">
	import SettingsForm from '../../../../../lib/components/assignments/SettingsForm.svelte';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Assignment settings | SVIT CAMPUS360</title><meta name="description" content="University assignment numbering, reminders, late policy, uploads, review workflow and completion rules." /></svelte:head>

<section class="page-heading"><div><p class="eyebrow">UNIVERSITY ADMIN</p><h1>Assignment settings</h1><p>Defaults inherited by colleges. Principals may override at college level.</p></div></section>

<SettingsForm {data} {form} showCollegePicker />
