<script lang="ts">
	import CommsDashboard from '../../../../lib/components/notifications/CommsDashboard.svelte';
	let { data }: any = $props();
</script>
<CommsDashboard {data} />
