<script lang="ts">
	import ConversationView from '../../../../lib/components/notifications/ConversationView.svelte';
	let { data, form }: any = $props();
</script>
<ConversationView {data} {form} />
