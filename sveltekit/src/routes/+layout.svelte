<script lang="ts">
	import favicon from '#lib/assets/favicon.svg';
	import PwaUpdatePrompt from '#lib/components/PwaUpdatePrompt.svelte';
	import type { LayoutProps } from './$types';
	import '../app.css';

	let { children }: LayoutProps = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<meta name="theme-color" content="#142b4a" />
</svelte:head>

<PwaUpdatePrompt />
{@render children()}
