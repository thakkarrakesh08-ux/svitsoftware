<script lang="ts">
	import NewMessagePage from '../../../../lib/components/notifications/NewMessagePage.svelte';
	let { data, form }: any = $props();
</script>
<NewMessagePage {data} {form} />
