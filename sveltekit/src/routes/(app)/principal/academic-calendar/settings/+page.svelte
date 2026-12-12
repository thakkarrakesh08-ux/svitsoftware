<script lang="ts">
	import SettingsPage from '../../../../../lib/components/calendar/SettingsPage.svelte';
	let { data, form }: any = $props();
</script>
<SettingsPage {data} {form} />
