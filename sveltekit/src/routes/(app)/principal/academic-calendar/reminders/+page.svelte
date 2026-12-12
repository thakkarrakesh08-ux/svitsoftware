<script lang="ts">
	import RemindersPage from '../../../../../lib/components/calendar/RemindersPage.svelte';
	let { data, form }: any = $props();
</script>
<RemindersPage {data} {form} />
