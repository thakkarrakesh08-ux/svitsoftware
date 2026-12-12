<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import type { PageData } from './$types';
	import { Plus, Trash2, Edit2, CheckCircle } from '@lucide/svelte';

	let { data, form }: { data: PageData; form?: { error?: string } } = $props();
	const { templates } = data;

	let openForm = $state(false);
	let editingId: string | null = null;
	let formError = $derived(form?.error ?? null);
	let successMessage = $derived(page.url.searchParams.get('success'));

	let editName = $state('');
	let editCode = $state('');
	let editLanguage = $state('en');
	let editCategoryId = $state('');
	let editSeverityId = $state('');
	let editSubject = $state('');
	let editBody = $state('');

	const tpl = editingId ? templates.find((t) => t.id === editingId) : null;

	function openCreate() {
		openForm = true;
		editingId = null;
		editName = '';
		editCode = '';
		editLanguage = 'en';
		editCategoryId = '';
		editSeverityId = '';
		editSubject = '';
		editBody = '';
	}

	function openEdit(tplItem: (typeof templates)[number]) {
		openForm = true;
		editingId = tplItem.id;
		editName = tplItem.name;
		editCode = tplItem.code;
		editLanguage = tplItem.language;
		editCategoryId = tplItem.category_id ?? '';
		editSeverityId = tplItem.severity_id ?? '';
		editSubject = tplItem.subject_template ?? '';
		editBody = tplItem.body_template ?? '';
	}
</script>

<svelte:head>
	<title>Warning templates | SVIT CAMPUS360</title>
</svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">WARNING MANAGEMENT &gt; TEMPLATES</p>
		<h1>Warning templates</h1>
		<p>Manage email/letter templates for warning communications.</p>
	</div>
	<button class="secondary-button" onclick={openCreate}><Plus size={14} style="margin-right:6px" /> Add template</button>
</section>

{#if formError}<div class="alert error-banner" role="alert">{formError}</div>{/if}
{#if successMessage}<div class="success success-banner" role="status">{successMessage}</div>{/if}

<section class="panel">
	<div class="panel-body">
		<table class="manager-table"><thead><tr><th>Name</th><th>Code</th><th>Language</th><th>Category</th><th>Subject</th><th>Status</th><th>Actions</th></tr></thead><tbody>
			{#each templates as t (t.id)}
				<tr>
					<td><strong>{t.name}</strong></td>
					<td style="font-size:10px;font-family:ui-monospace;text-transform:uppercase">{t.code}</td>
					<td style="font-size:10px;text-transform:uppercase">{t.language}</td>
					<td style="font-size:10px;color:#46556b">{t.category_id ? 'Set' : '—'}</td>
					<td style="white-space:normal;font-size:10px;color:#46556b">{t.subject_template ?? '—'}</td>
					<td><span class="status-pill" class:active={t.is_active} class:inactive={!t.is_active}>{t.is_active ? 'Active' : 'Inactive'}</span></td>
					<td class="actions-column">
						<button class="icon-button" onclick={() => openEdit(t)} title="Edit"><Edit2 size={13} /></button>
						<form method="POST" action="?/remove" onsubmit={(e) => { if (!window.confirm('Deactivate this template?')) e.preventDefault(); }} style="display:inline">
							<input type="hidden" name="id" value={t.id} />
							<button class="icon-button danger-button" type="submit" title="Deactivate"><Trash2 size={13} /></button>
						</form>
					</td>
				</tr>
			{/each}
		</tbody></table>
		{#if templates.length === 0}
			<div class="empty-state"><strong>No templates found</strong>Add your first warning template.</div>
		{/if}
	</div>
</section>

{#if openForm}
	<div class="backdrop" onclick={openCreate}></div>
	<div class="modal">
		<div class="modal-header">
			<h2>{editingId ? 'Edit template' : 'Add template'}</h2>
			<button class="icon-button" onclick={openCreate}><CheckCircle size={16} /></button>
		</div>
		<form method="POST" action="?/upsert" use:enhance>
			<input type="hidden" name="id" value={editingId ?? ''} />
			<label class="form-field"><span>Template name <b>*</b></span><input name="name" required value={editName} oninput={(e) => { editName = (e.target as HTMLInputElement).value; }} /></label>
			<label class="form-field"><span>Code <b>*</b></span><input name="code" required value={editCode} oninput={(e) => { editCode = (e.target as HTMLInputElement).value; }} placeholder="e.g. attendance_warn" /></label>
			<label class="form-field"><span>Language <b>*</b></span><select name="language" value={editLanguage} onchange={(e) => { editLanguage = (e.target as HTMLSelectElement).value; }}>
				<option value="en">English</option>
				<option value="gu">Gujarati</option>
			</select></label>
			<label class="form-field"><span>Category ID</span><input name="category_id" value={editCategoryId} oninput={(e) => { editCategoryId = (e.target as HTMLInputElement).value; }} placeholder="Category UUID (optional)" /></label>
			<label class="form-field"><span>Severity ID</span><input name="severity_id" value={editSeverityId} oninput={(e) => { editSeverityId = (e.target as HTMLInputElement).value; }} placeholder="Severity UUID (optional)" /></label>
			<label class="form-field span-two"><span>Subject template <b>*</b></span><input name="subject_template" required value={editSubject} oninput={(e) => { editSubject = (e.target as HTMLInputElement).value; }} placeholder="e.g. Warning issued: title" /></label>
			<label class="form-field span-two"><span>Body template <b>*</b></span><textarea name="body_template" required rows="4" value={editBody} oninput={(e) => { editBody = (e.target as HTMLTextAreaElement).value; }} placeholder="Dear {{name}}, ..."></textarea></label>
			<label class="form-field"><span>Active</span><input type="checkbox" name="is_active" checked={editingId ? (tpl?.is_active ?? true) : true} /></label>
			<div class="form-actions">
				<button class="secondary-button" type="button" onclick={openCreate}>Cancel</button>
				<button class="primary-button" type="submit">{editingId ? 'Save changes' : 'Create template'}<CheckCircle size={14} style="margin-left:6px" /></button>
			</div>
		</form>
	</div>
{/if}

<style>
	.actions-column { width: 140px; }
	.backdrop { position: fixed; inset: 0; background: rgba(23,36,59,0.45); backdrop-filter: blur(2px); z-index: 40; }
	.modal { position: fixed; top: 12vh; left: 50%; transform: translateX(-50%); width: min(800px, 94vw); max-height: 80vh; overflow-y: auto; background: #ffffff; border: 1px solid #e3e8f0; border-radius: 10px; box-shadow: 0 20px 40px -10px rgba(23,36,59,0.18); z-index: 50; padding: 24px; }
	.modal-header { display:flex;align-items:center;justify-content:space-between;margin-bottom:16px }
	.modal-header h2 { margin:0; font-size:16px; font-weight:800 }
	.form-actions { display:flex;gap:10px;justify-content:flex-end;margin-top:16px }
</style>