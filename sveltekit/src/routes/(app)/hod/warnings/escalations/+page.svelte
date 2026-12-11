<script lang="ts">
	import { page } from '$app/state';
	import type { PageData } from './$types';
	import WarningList from '../../../../../lib/components/warnings/WarningList.svelte';

	let { data }: { data: PageData } = $props();
</script>

<WarningList {data} title="Escalated warnings" issueHref="/hod/warnings/new" />
