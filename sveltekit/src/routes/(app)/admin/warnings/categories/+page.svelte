<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import type { PageData } from './$types';
	import { Plus, Trash2, Edit2, CheckCircle, AlertTriangle } from '@lucide/svelte';

	let { data, form }: { data: PageData; form?: { error?: string } } = $props();
	const { categories } = data;

	let openForm = $state(false);
	let editingId: string | null = null;
	let formError = $derived(form?.error ?? null);
	let successMessage = $derived(page.url.searchParams.get('success'));

	let editName = $state('');
	let editCode = $state('');
	let editDescription = $state('');
	let editDefaultSeverityId = $state('');

	const cat = editingId ? categories.find((c) => c.id === editingId) : null;

	function openCreate() {
		openForm = true;
		editingId = null;
		editName = '';
		editCode = '';
		editDescription = '';
		editDefaultSeverityId = '';
	}

	function openEdit(catItem: (typeof categories)[number]) {
		openForm = true;
		editingId = catItem.id;
		editName = catItem.name;
		editCode = catItem.code;
		editDescription = catItem.description ?? '';
		editDefaultSeverityId = catItem.default_severity_id ?? '';
	}
</script>

<svelte:head>
	<title>Warning categories | SVIT CAMPUS360</title>
</svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">WARNING MANAGEMENT &gt; CATEGORIES</p>
		<h1>Warning categories</h1>
		<p>Manage warning categories used when issuing warnings.</p>
	</div>
	<button class="secondary-button" onclick={openCreate}><Plus size={14} style="margin-right:6px" /> Add category</button>
</section>

{#if formError}<div class="alert error-banner" role="alert">{formError}</div>{/if}
{#if successMessage}<div class="success success-banner" role="status">{successMessage}</div>{/if}

<section class="panel">
	<div class="panel-body">
		<table class="manager-table"><thead><tr><th>Name</th><th>Code</th><th>Description</th><th>Default severity</th><th>Status</th><th>Actions</th></tr></thead><tbody>
			{#each categories as c (c.id)}
				<tr>
					<td><strong>{c.name}</strong></td>
					<td style="font-size:10px;font-family:ui-monospace;text-transform:uppercase">{c.code}</td>
					<td style="font-size:10px;color:#46556b">{c.description ?? '—'}</td>
					<td style="font-size:10px;color:#46556b">{c.default_severity_id ? 'Set' : '—'}</td>
					<td><span class="status-pill" class:active={c.is_active} class:inactive={!c.is_active}>{c.is_active ? 'Active' : 'Inactive'}</span></td>
					<td class="actions-column">
						<button class="icon-button" onclick={() => openEdit(c)} title="Edit"><Edit2 size={13} /></button>
						<form method="POST" action="?/remove" onsubmit={(e) => { if (!window.confirm('Deactivate this category?')) e.preventDefault(); }} style="display:inline">
							<input type="hidden" name="id" value={c.id} />
							<button class="icon-button danger-button" type="submit" title="Deactivate"><Trash2 size={13} /></button>
						</form>
					</td>
				</tr>
			{/each}
		</tbody></table>
		{#if categories.length === 0}
			<div class="empty-state"><strong>No categories found</strong>Add your first warning category.</div>
		{/if}
	</div>
</section>

{#if openForm}
	<div class="backdrop" onclick={openCreate}></div>
	<div class="modal">
		<div class="modal-header">
			<h2>{editingId ? 'Edit category' : 'Add category'}</h2>
			<button class="icon-button" onclick={openCreate}><CheckCircle size={16} /></button>
		</div>
		<form method="POST" action="?/upsert" use:enhance>
			<input type="hidden" name="id" value={editingId ?? ''} />
			<label class="form-field"><span>Category name <b>*</b></span><input name="name" required value={editName} oninput={(e) => { editName = (e.target as HTMLInputElement).value; }} /></label>
			<label class="form-field"><span>Code <b>*</b></span><input name="code" required value={editCode} oninput={(e) => { editCode = (e.target as HTMLInputElement).value; }} placeholder="e.g. attendance" /></label>
			<label class="form-field span-two"><span>Description</span><textarea name="description" rows="3" value={editDescription} oninput={(e) => { editDescription = (e.target as HTMLTextAreaElement).value; }} /></label>
			<label class="form-field"><span>Default severity</span><input name="default_severity_id" value={editDefaultSeverityId} oninput={(e) => { editDefaultSeverityId = (e.target as HTMLInputElement).value; }} placeholder="Severity UUID (optional)" /></label>
			<label class="form-field"><span>Active</span><input type="checkbox" name="is_active" checked={editingId ? (cat?.is_active ?? true) : true} /></label>
			<div class="form-actions">
				<button class="secondary-button" type="button" onclick={openCreate}>Cancel</button>
				<button class="primary-button" type="submit">{editingId ? 'Save changes' : 'Create category'}<CheckCircle size={14} style="margin-left:6px" /></button>
			</div>
		</form>
	</div>
{/if}

<style>
	.actions-column { width: 120px; }
	.backdrop { position: fixed; inset: 0; background: rgba(23,36,59,0.45); backdrop-filter: blur(2px); z-index: 40; }
	.modal { position: fixed; top: 12vh; left: 50%; transform: translateX(-50%); width: min(720px, 92vw); max-height: 80vh; overflow-y: auto; background: #ffffff; border: 1px solid #e3e8f0; border-radius: 10px; box-shadow: 0 20px 40px -10px rgba(23,36,59,0.18); z-index: 50; padding: 24px; }
	.modal-header { display:flex;align-items:center;justify-content:space-between;margin-bottom:16px }
	.modal-header h2 { margin:0; font-size:16px; font-weight:800 }
	.form-actions { display:flex;gap:10px;justify-content:flex-end;margin-top:16px }
</style>