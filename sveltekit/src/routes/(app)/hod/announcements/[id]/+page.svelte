<script lang="ts">
	import AnnouncementDetail from '../../../../../lib/components/notifications/AnnouncementDetail.svelte';
	let { data, form }: any = $props();
</script>
<AnnouncementDetail {data} {form} />
