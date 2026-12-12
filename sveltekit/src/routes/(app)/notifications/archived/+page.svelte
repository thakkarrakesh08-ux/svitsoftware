<script lang="ts">
	import NotificationCenter from '../../../../lib/components/notifications/NotificationCenter.svelte';
	let { data, form }: any = $props();
</script>
<NotificationCenter {data} {form} />
