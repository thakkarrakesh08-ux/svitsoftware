<script lang="ts">
	import CalendarPageShell from '../../../../lib/components/calendar/CalendarPageShell.svelte';
	let { data }: any = $props();
</script>
<CalendarPageShell {data} />
