<script lang="ts">
	import AdminNotifications from '../../../../../lib/components/notifications/AdminNotifications.svelte';
	let { data, form }: any = $props();
</script>
<AdminNotifications {data} {form} />
