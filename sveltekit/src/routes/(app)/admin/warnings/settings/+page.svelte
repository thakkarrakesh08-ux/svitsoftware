<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import type { PageData } from './$types';
	import { CheckCircle } from '@lucide/svelte';

	let { data, form }: { data: PageData; form?: { error?: string } } = $props();
	const settings = data.settings;

	let formError = $derived(form?.error ?? null);
	let successMessage = $derived(page.url.searchParams.get('success'));

	let dueDays = $state(settings?.default_due_days ?? 7);
	let reminderDays = $state(settings?.reminder_days ?? [1, 3]);
	let maxFileSize = $state(settings?.max_file_size_bytes ?? 10485760);
	let allowDocs = $state(settings?.allow_recipient_documents ?? true);
	let notifications = $state(settings?.notifications_enabled ?? true);
	let escalation = $state(settings?.escalation_enabled ?? true);
</script>

<svelte:head>
	<title>Warning settings | SVIT CAMPUS360</title>
</svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">WARNING MANAGEMENT &gt; SETTINGS</p>
		<h1>Warning settings</h1>
		<p>Configure university-wide default behavior for warning issuance and reminders.</p>
	</div>
</section>

{#if formError}<div class="alert error-banner" role="alert">{formError}</div>{/if}
{#if successMessage}<div class="success success-banner" role="status">{successMessage}</div>{/if}

<section class="panel">
	<div class="panel-body">
		<form method="POST" action="?/upsert" use:enhance>
			<div class="fields-grid" style="grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px">
				<label class="form-field"><span>Default respond-by days <b>*</b></span><input type="number" name="default_due_days" required min="1" max="365" value={dueDays} oninput={(e) => { dueDays = parseInt((e.target as HTMLInputElement).value) || 0; }} /></label>
				<label class="form-field"><span>Reminder days (comma-separated)</span><input name="reminder_days" value={reminderDays.join(',')} oninput={(e) => { reminderDays = (e.target as HTMLInputElement).value.split(',').map((s) => parseInt(s.trim())).filter((n) => !isNaN(n)); }} placeholder="e.g. 1,3,7" /></label>
				<label class="form-field"><span>Max file size (bytes)</span><input type="number" name="max_file_size_bytes" min="0" value={maxFileSize} oninput={(e) => { maxFileSize = parseInt((e.target as HTMLInputElement).value) || 0; }} /></label>
			</div>
			<div class="fields-grid" style="grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px;margin-top:16px">
				<label class="form-field"><span>Allow recipient documents</span><input type="checkbox" name="allow_recipient_documents" checked={allowDocs} /></label>
				<label class="form-field"><span>Notifications enabled</span><input type="checkbox" name="notifications_enabled" checked={notifications} /></label>
				<label class="form-field"><span>Escalation enabled</span><input type="checkbox" name="escalation_enabled" checked={escalation} /></label>
			</div>
			<div class="form-actions" style="margin-top:16px">
				<button class="primary-button" type="submit">Save settings<CheckCircle size={14} style="margin-left:6px" /></button>
			</div>
		</form>
	</div>
</section>

<style>
	.form-actions { display:flex;gap:10px;justify-content:flex-end;margin-top:16px }
</style>