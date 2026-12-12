<script lang="ts">
	import HolidaysPage from '../../../../../lib/components/calendar/HolidaysPage.svelte';
	let { data, form }: any = $props();
</script>
<HolidaysPage {data} {form} />
