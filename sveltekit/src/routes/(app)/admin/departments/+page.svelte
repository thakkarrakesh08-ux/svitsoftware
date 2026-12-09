<script lang="ts">
	import AcademicList from '../../../../lib/AcademicList.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<AcademicList {data} />
