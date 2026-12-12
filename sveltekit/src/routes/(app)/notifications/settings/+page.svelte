<script lang="ts">
	import NotificationSettings from '../../../../lib/components/notifications/NotificationSettings.svelte';
	let { data, form }: any = $props();
</script>
<NotificationSettings {data} {form} />
