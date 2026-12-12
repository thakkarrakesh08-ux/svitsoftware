<script lang="ts">
	import EventsList from '../../../../../lib/components/calendar/EventsList.svelte';
	let { data, form }: any = $props();
</script>
<EventsList {data} {form} />
