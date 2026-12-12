<script lang="ts">
	import EventDetail from '../../../../../../lib/components/calendar/EventDetail.svelte';
	let { data, form }: any = $props();
</script>
<EventDetail {data} {form} />
