<script lang="ts">
	import AnnouncementForm from '../../../../../lib/components/notifications/AnnouncementForm.svelte';
	let { data, form }: any = $props();
</script>
<AnnouncementForm {data} {form} />
