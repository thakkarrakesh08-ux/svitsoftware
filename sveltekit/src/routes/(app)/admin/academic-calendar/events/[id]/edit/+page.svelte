<script lang="ts">
	import EventForm from '../../../../../../../lib/components/calendar/EventForm.svelte';
	let { data, form }: any = $props();
</script>
{#if form?.error}<div class="alert error">{form.error}</div>{/if}
<header class="page-head"><div><p class="eyebrow">Academic Calendar</p><h1>Edit event</h1>
<p class="muted">Changes are saved as a new revision. Changing dates recalculates reminders.</p></div></header>
<form method="POST" action="?/updateEvent" class="form-panel" enctype="multipart/form-data">
	<EventForm options={data.options} settings={data.settings} initial={data.initial} mode="edit" role={data.role} defaultCollegeId={data.collegeId} defaultDepartmentId={data.departmentId} timezone={data.timezone} />
	<div class="form-actions"><a class="button secondary" href="{data.basePath}/events/{data.initial.id}">Cancel</a><button class="button primary" type="submit">Save changes</button></div>
</form>
