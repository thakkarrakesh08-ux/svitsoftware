<script lang="ts">
	import EventForm from '../../../../../../lib/components/calendar/EventForm.svelte';
	let { data, form }: any = $props();
</script>
{#if form?.error}<div class="alert error">{form.error}</div>{/if}
<header class="page-head"><div><p class="eyebrow">Academic Calendar</p><h1>New event</h1>
<p class="muted">Events you create may need approval depending on calendar settings (Settings → approval_workflow). Attachments upload after the event is created, in the same submit.</p></div></header>
<form method="POST" action="?/createEvent" class="form-panel" enctype="multipart/form-data">
	<EventForm options={data.options} settings={data.settings} role={data.role} defaultCollegeId={data.collegeId} defaultDepartmentId={data.departmentId} timezone={data.timezone} />
	<div class="form-actions"><a class="button secondary" href="{data.basePath}/events">Cancel</a><button class="button primary" type="submit">Create event</button></div>
</form>
