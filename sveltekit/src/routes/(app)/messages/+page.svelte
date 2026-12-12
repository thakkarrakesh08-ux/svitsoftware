<script lang="ts">
	import MessagesPage from '../../../lib/components/notifications/MessagesPage.svelte';
	let { data }: any = $props();
</script>
<MessagesPage {data} />
