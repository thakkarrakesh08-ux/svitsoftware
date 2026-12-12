<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { FileText, ArrowLeft } from '@lucide/svelte';
	import type { PageData } from './$types';

	let { data, form }: { data: PageData; form?: { error?: string } } = $props();
	const { warning } = data;

	let successMessage = $derived(page.url.searchParams.get('success'));
</script>

<svelte:head>
	<title>Edit warning {warning.warning_number} | SVIT CAMPUS360</title>
</svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">WARNING MANAGEMENT</p>
		<h1>Edit warning details</h1>
		<p>Closed warnings cannot be edited. The issued letter snapshot is preserved.</p>
	</div>
	<a class="secondary-button" href={`/hod/warnings/${warning.id}`}><FileText size={14} style="margin-right:6px" /> Back to warning</a>
</section>

{#if successMessage}<div class="success success-banner" role="status">{successMessage}</div>{/if}
{#if form?.error}<div class="alert error-banner" role="alert">{form.error}</div>{/if}

<section class="panel">
	<div class="panel-body">
		<form method="POST" action="?/updateDetails" use:enhance>
			<input type="hidden" name="warning_id" value={warning.id} />
			<div class="form-stack" style="gap:10px">
				<label class="form-field"><span>Title <b>*</b></span><input name="title" value={warning.title} required /></label>
				<label class="form-field span-two"><span>Reason <b>*</b></span><textarea name="reason" rows="4" required>{warning.reason}</textarea></label>
			</div>
			<div class="form-actions">
				<button class="secondary-button" type="button" onclick={() => history.back()}> <ArrowLeft size={14} style="margin-right:6px" /> Back</button>
				<button class="primary-button" type="submit">Save changes</button>
			</div>
		</form>
	</div>
</section>