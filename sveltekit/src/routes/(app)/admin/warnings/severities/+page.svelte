<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import type { PageData } from './$types';
	import { Plus, Trash2, Edit2, CheckCircle } from '@lucide/svelte';

	let { data, form }: { data: PageData; form?: { error?: string } } = $props();
	const { severities } = data;

	let openForm = $state(false);
	let editingId: string | null = null;
	let formError = $derived(form?.error ?? null);
	let successMessage = $derived(page.url.searchParams.get('success'));

	let editName = $state('');
	let editCode = $state('');
	let editWeight = $state('');
	function normalizeHexColor(value: string | null | undefined, fallback = '#2563EB') {
		return /^#[0-9A-Fa-f]{6}$/.test(value ?? '') ? (value as string).toUpperCase() : fallback;
	}
	let editColor = $state('#2563EB');
	let editDescription = $state('');

	const sev = editingId ? severities.find((s) => s.id === editingId) : null;

	function openCreate() {
		openForm = true;
		editingId = null;
		editName = '';
		editCode = '';
		editWeight = '';
		editColor = '#D97706';
		editDescription = '';
	}

	function openEdit(sevItem: (typeof severities)[number]) {
		openForm = true;
		editingId = sevItem.id;
		editName = sevItem.name;
		editCode = sevItem.code;
		editWeight = String(sevItem.weight);
		editColor = normalizeHexColor(sevItem.color, '#2563EB');
		editDescription = sevItem.description ?? '';
	}
</script>

<svelte:head>
	<title>Warning severity levels | SVIT CAMPUS360</title>
</svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">WARNING MANAGEMENT &gt; SEVERITY LEVELS</p>
		<h1>Warning severity levels</h1>
		<p>Manage severity levels and their colors used when issuing warnings.</p>
	</div>
	<button class="secondary-button" onclick={openCreate}><Plus size={14} style="margin-right:6px" /> Add severity level</button>
</section>

{#if formError}<div class="alert error-banner" role="alert">{formError}</div>{/if}
{#if successMessage}<div class="success success-banner" role="status">{successMessage}</div>{/if}

<section class="panel">
	<div class="panel-body">
		<table class="manager-table"><thead><tr><th>Name</th><th>Code</th><th>Weight</th><th>Color</th><th>Description</th><th>Status</th><th>Actions</th></tr></thead><tbody>
			{#each severities as s (s.id)}
				<tr>
					<td><strong>{s.name}</strong></td>
					<td style="font-size:10px;font-family:ui-monospace;text-transform:uppercase">{s.code}</td>
					<td style="font-size:10px">{s.weight}</td>
					<td><span style="display:inline-block;width:14px;height:14px;border:1px solid #d0d5dd;border-radius:4px;background:{s.color}" title={s.color}></span></td>
					<td style="font-size:10px;color:#46556b">{s.description ?? '—'}</td>
					<td><span class="status-pill" class:active={s.is_active} class:inactive={!s.is_active}>{s.is_active ? 'Active' : 'Inactive'}</span></td>
					<td class="actions-column">
						<button class="icon-button" onclick={() => openEdit(s)} title="Edit"><Edit2 size={13} /></button>
						<form method="POST" action="?/remove" onsubmit={(e) => { if (!window.confirm('Deactivate this severity level?')) e.preventDefault(); }} style="display:inline">
							<input type="hidden" name="id" value={s.id} />
							<button class="icon-button danger-button" type="submit" title="Deactivate"><Trash2 size={13} /></button>
						</form>
					</td>
				</tr>
			{/each}
		</tbody></table>
		{#if severities.length === 0}
			<div class="empty-state"><strong>No severity levels found</strong>Add your first warning severity level.</div>
		{/if}
	</div>
</section>

{#if openForm}
	<div class="backdrop" onclick={openCreate}></div>
	<div class="modal">
		<div class="modal-header">
			<h2>{editingId ? 'Edit severity level' : 'Add severity level'}</h2>
			<button class="icon-button" onclick={openCreate}><CheckCircle size={16} /></button>
		</div>
		<form method="POST" action="?/upsert" use:enhance>
			<input type="hidden" name="id" value={editingId ?? ''} />
			<label class="form-field"><span>Severity name <b>*</b></span><input name="name" required value={editName} oninput={(e) => { editName = (e.target as HTMLInputElement).value; }} /></label>
			<label class="form-field"><span>Code <b>*</b></span><input name="code" required value={editCode} oninput={(e) => { editCode = (e.target as HTMLInputElement).value; }} placeholder="e.g. low" /></label>
			<label class="form-field"><span>Weight <b>*</b></span><input type="number" name="weight" required min="0" max="100" value={editWeight} oninput={(e) => { editWeight = (e.target as HTMLInputElement).value; }} /></label>
			<label class="form-field"><span>Color <b>*</b></span><input type="color" name="color" required value={editColor} /></label>
			<label class="form-field span-two"><span>Description</span><textarea name="description" rows="3" value={editDescription} oninput={(e) => { editDescription = (e.target as HTMLTextAreaElement).value; }} /></label>
			<label class="form-field"><span>Active</span><input type="checkbox" name="is_active" checked={editingId ? (sev?.is_active ?? true) : true} /></label>
			<div class="form-actions">
				<button class="secondary-button" type="button" onclick={openCreate}>Cancel</button>
				<button class="primary-button" type="submit">{editingId ? 'Save changes' : 'Create severity level'}<CheckCircle size={14} style="margin-left:6px" /></button>
			</div>
		</form>
	</div>
{/if}

<style>
	.actions-column { width: 140px; }
	.backdrop { position: fixed; inset: 0; background: rgba(23,36,59,0.45); backdrop-filter: blur(2px); z-index: 40; }
	.modal { position: fixed; top: 12vh; left: 50%; transform: translateX(-50%); width: min(720px, 92vw); max-height: 80vh; overflow-y: auto; background: #ffffff; border: 1px solid #e3e8f0; border-radius: 10px; box-shadow: 0 20px 40px -10px rgba(23,36,59,0.18); z-index: 50; padding: 24px; }
	.modal-header { display:flex;align-items:center;justify-content:space-between;margin-bottom:16px }
	.modal-header h2 { margin:0; font-size:16px; font-weight:800 }
	.form-actions { display:flex;gap:10px;justify-content:flex-end;margin-top:16px }
</style>