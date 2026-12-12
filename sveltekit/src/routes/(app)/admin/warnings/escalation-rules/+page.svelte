<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import type { PageData } from './$types';
	import { Plus, Trash2, Edit2, CheckCircle } from '@lucide/svelte';

	let { data, form }: { data: PageData; form?: { error?: string } } = $props();
	const { rules } = data;

	let openForm = $state(false);
	let editingId: string | null = null;
	let formError = $derived(form?.error ?? null);
	let successMessage = $derived(page.url.searchParams.get('success'));

	let editName = $state('');
	let editTriggerType = $state('overdue');
	let editThresholdDays = $state('');
	let editThresholdCount = $state('');
	let editEscalateToRole = $state('hod');
	let editCategoryId = $state('');
	let editSeverityId = $state('');
	let editDescription = $state('');

	const rule = editingId ? rules.find((r) => r.id === editingId) : null;

	function openCreate() {
		openForm = true;
		editingId = null;
		editName = '';
		editTriggerType = 'overdue';
		editThresholdDays = '';
		editThresholdCount = '';
		editEscalateToRole = 'hod';
		editCategoryId = '';
		editSeverityId = '';
		editDescription = '';
	}

	function openEdit(ruleItem: (typeof rules)[number]) {
		openForm = true;
		editingId = ruleItem.id;
		editName = ruleItem.name;
		editTriggerType = ruleItem.trigger_type;
		editThresholdDays = String(ruleItem.threshold_days);
		editThresholdCount = String(ruleItem.threshold_count);
		editEscalateToRole = ruleItem.escalate_to_role;
		editCategoryId = ruleItem.category_id ?? '';
		editSeverityId = ruleItem.severity_id ?? '';
		editDescription = ruleItem.description ?? '';
	}
</script>

<svelte:head>
	<title>Warning escalation rules | SVIT CAMPUS360</title>
</svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">WARNING MANAGEMENT &gt; ESCALATION RULES</p>
		<h1>Warning escalation rules</h1>
		<p>Configure automatic escalation rules for overdue or unreplied warnings.</p>
	</div>
	<button class="secondary-button" onclick={openCreate}><Plus size={14} style="margin-right:6px" /> Add rule</button>
</section>

{#if formError}<div class="alert error-banner" role="alert">{formError}</div>{/if}
{#if successMessage}<div class="success success-banner" role="status">{successMessage}</div>{/if}

<section class="panel">
	<div class="panel-body">
		<table class="manager-table"><thead><tr><th>Name</th><th>Trigger</th><th>Threshold</th><th>Escalate to</th><th>Category</th><th>Severity</th><th>Status</th><th>Actions</th></tr></thead><tbody>
			{#each rules as r (r.id)}
				<tr>
					<td><strong>{r.name}</strong></td>
					<td style="font-size:10px;text-transform:capitalize">{r.trigger_type}</td>
					<td style="font-size:10px">{r.threshold_days} days / {r.threshold_count} count</td>
					<td style="font-size:10px;text-transform:capitalize">{r.escalate_to_role}</td>
					<td style="font-size:10px;color:#46556b">{r.category_id ? 'Set' : '—'}</td>
					<td style="font-size:10px;color:#46556b">{r.severity_id ? 'Set' : '—'}</td>
					<td><span class="status-pill" class:active={r.is_active} class:inactive={!r.is_active}>{r.is_active ? 'Active' : 'Inactive'}</span></td>
					<td class="actions-column">
						<button class="icon-button" onclick={() => openEdit(r)} title="Edit"><Edit2 size={13} /></button>
						<form method="POST" action="?/remove" onsubmit={(e) => { if (!window.confirm('Deactivate this rule?')) e.preventDefault(); }} style="display:inline">
							<input type="hidden" name="id" value={r.id} />
							<button class="icon-button danger-button" type="submit" title="Deactivate"><Trash2 size={13} /></button>
						</form>
					</td>
				</tr>
			{/each}
		</tbody></table>
		{#if rules.length === 0}
			<div class="empty-state"><strong>No escalation rules found</strong>Add your first warning escalation rule.</div>
		{/if}
	</div>
</section>

{#if openForm}
	<div class="backdrop" onclick={openCreate}></div>
	<div class="modal">
		<div class="modal-header">
			<h2>{editingId ? 'Edit rule' : 'Add rule'}</h2>
			<button class="icon-button" onclick={openCreate}><CheckCircle size={16} /></button>
		</div>
		<form method="POST" action="?/upsert" use:enhance>
			<input type="hidden" name="id" value={editingId ?? ''} />
			<label class="form-field"><span>Rule name <b>*</b></span><input name="name" required value={editName} oninput={(e) => { editName = (e.target as HTMLInputElement).value; }} /></label>
			<label class="form-field"><span>Trigger type <b>*</b></span><select name="trigger_type" required value={editTriggerType} onchange={(e) => { editTriggerType = (e.target as HTMLSelectElement).value; }}>
				<option value="overdue">Overdue response</option>
				<option value="unacknowledged">Unacknowledged warning</option>
				<option value="unreplied">Unreplied warning</option>
			</select></label>
			<label class="form-field"><span>Threshold days <b>*</b></span><input type="number" name="threshold_days" required min="0" max="365" value={editThresholdDays} oninput={(e) => { editThresholdDays = (e.target as HTMLInputElement).value; }} /></label>
			<label class="form-field"><span>Threshold count <b>*</b></span><input type="number" name="threshold_count" required min="1" max="100" value={editThresholdCount} oninput={(e) => { editThresholdCount = (e.target as HTMLInputElement).value; }} /></label>
			<label class="form-field"><span>Escalate to role <b>*</b></span><select name="escalate_to_role" required value={editEscalateToRole} onchange={(e) => { editEscalateToRole = (e.target as HTMLSelectElement).value; }}>
				<option value="hod">HOD</option>
				<option value="principal">Principal</option>
				<option value="university_admin">University Admin</option>
			</select></label>
			<label class="form-field"><span>Category ID</span><input name="category_id" value={editCategoryId} oninput={(e) => { editCategoryId = (e.target as HTMLInputElement).value; }} placeholder="Category UUID (optional)" /></label>
			<label class="form-field"><span>Severity ID</span><input name="severity_id" value={editSeverityId} oninput={(e) => { editSeverityId = (e.target as HTMLInputElement).value; }} placeholder="Severity UUID (optional)" /></label>
			<label class="form-field span-two"><span>Description</span><textarea name="description" rows="3" value={editDescription} oninput={(e) => { editDescription = (e.target as HTMLTextAreaElement).value; }} /></label>
			<label class="form-field"><span>Active</span><input type="checkbox" name="is_active" checked={editingId ? (rule?.is_active ?? true) : true} /></label>
			<div class="form-actions">
				<button class="secondary-button" type="button" onclick={openCreate}>Cancel</button>
				<button class="primary-button" type="submit">{editingId ? 'Save changes' : 'Create rule'}<CheckCircle size={14} style="margin-left:6px" /></button>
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