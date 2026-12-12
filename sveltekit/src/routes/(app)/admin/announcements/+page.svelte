<script lang="ts">
	import AnnouncementList from '../../../../lib/components/notifications/AnnouncementList.svelte';
	let { data, form }: any = $props();
</script>
<AnnouncementList {data} {form} />
