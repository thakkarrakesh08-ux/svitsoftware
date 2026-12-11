<script lang="ts">
	import { Pencil, Plus, ToggleLeft, ToggleRight, Trash2 } from '@lucide/svelte';

	type Props = { data: any; kind: 'categories' | 'priorities' | 'statuses' | 'types'; title: string; singular: string; form?: any };
	let { data, kind, title, singular, form }: Props = $props();
	const rows = $derived(data.masters[kind] ?? []);
	const success = $derived(data.successMessage);
</script>

{#if form?.error}<div class="alert error-banner" role="alert">{form.error}</div>{/if}
{#if success}<div class="success error-banner" role="status">{success}</div>{/if}

<section class="panel" style="margin-bottom:16px">
	<header class="panel-header"><div><h2>New {singular.toLowerCase()}</h2><p>Dynamic master — changes apply immediately to the creation form. Inactive records are hidden from creators.</p></div><Plus size={18} /></header>
	<form method="POST" action="?/create" class="form-stack" style="padding:0 19px 19px">
		<input type="hidden" name="intent" value="create" />
		<div class="fields-grid">
			<label class="form-field"><span>Name <b>*</b></span><input name="name" required /></label>
			<label class="form-field"><span>Code <b>*</b></span><input name="code" required placeholder="e.g. lesson_plan" /></label>
			{#if kind === 'categories'}
				<label class="form-field"><span>Kind</span><select name="kind"><option value="academic">Academic</option><option value="administrative">Administrative</option><option value="other">Other</option></select></label>
				<label class="form-field"><span>Description</span><input name="description" /></label>
				<label class="form-field"><span>Sort order</span><input type="number" name="sort_order" value="0" /></label>
			{/if}
			{#if kind === 'priorities' || kind === 'statuses'}
				<label class="form-field"><span>Color</span><span class="color-field"><input type="color" name="color" value="#2563eb" /><span>Badge color</span></span></label>
				<label class="form-field"><span>Display order</span><input type="number" name="display_order" value="0" /></label>
			{/if}
			{#if kind === 'statuses'}
				<label class="form-field span-two"><span>Permitted next status codes (comma separated)</span><input name="allowed_next_codes" placeholder="acknowledged, in_progress, submitted" /></label>
				<label class="checkbox-option"><input type="checkbox" name="is_terminal" /><span>Terminal status (completed/closed)</span></label>
			{/if}
			{#if kind === 'types'}
				<label class="form-field"><span>Description</span><input name="description" /></label>
				<label class="form-field"><span>Allowed roles (comma separated)</span><input name="allowed_roles" placeholder="university_admin, principal, hod" /></label>
				<label class="form-field"><span>Sort order</span><input type="number" name="sort_order" value="0" /></label>
			{/if}
			<label class="form-field"><span>College scope (blank = university)</span><select name="college_id"><option value="">University</option>{#each data.masters.colleges as c (c.id)}<option value={c.id}>{c.college_name}</option>{/each}</select></label>
		</div>
		<button class="primary-button" type="submit"><Plus size={15} /> Create {singular.toLowerCase()}</button>
	</form>
</section>

<section class="panel">
	<header class="panel-header"><div><h2>{title}</h2><p>{rows.length} record(s) in this university.</p></div></header>
	{#if rows.length}
		<div class="table-wrap"><table class="manager-table"><thead><tr><th>Name</th><th>Code</th>{#if kind === 'categories'}<th>Kind</th>{/if}{#if kind === 'statuses'}<th>Flow</th>{/if}<th>Scope</th><th>Active</th><th>Actions</th></tr></thead><tbody>
			{#each rows as row (row.id)}
				<tr>
					<td><strong>{row.name}</strong></td><td class="code-text">{row.code}</td>
					{#if kind === 'categories'}<td>{row.kind}</td>{/if}
					{#if kind === 'statuses'}<td>{row.is_terminal ? 'Terminal' : (row.allowed_next_codes ?? []).join(', ')}</td>{/if}
					<td>{row.college_id ? 'College' : 'University'}</td>
					<td>{row.is_active ? 'Yes' : 'No'}</td>
					<td><div class="table-actions">
						<details class="edit-details"><summary class="icon-button" title="Edit"><Pencil size={15} /></summary>
							<div class="edit-popover"><form method="POST" action="?/update" class="form-stack">
								<input type="hidden" name="intent" value="update" /><input type="hidden" name="id" value={row.id} />
								<label class="form-field"><span>Name</span><input name="name" value={row.name} required /></label>
								<label class="form-field"><span>Code</span><input name="code" value={row.code} required /></label>
								{#if kind === 'statuses'}<label class="form-field"><span>Next codes</span><input name="allowed_next_codes" value={(row.allowed_next_codes ?? []).join(', ')} /></label><label class="checkbox-option"><input type="checkbox" name="is_terminal" checked={row.is_terminal} /><span>Terminal</span></label>{/if}
								{#if kind === 'types'}<label class="form-field"><span>Allowed roles</span><input name="allowed_roles" value={(row.allowed_roles ?? []).join(', ')} /></label>{/if}
								{#if kind === 'categories'}<label class="form-field"><span>Kind</span><select name="kind"><option value="academic" selected={row.kind === 'academic'}>Academic</option><option value="administrative" selected={row.kind === 'administrative'}>Administrative</option><option value="other" selected={row.kind === 'other'}>Other</option></select></label>{/if}
								<button class="primary-button" type="submit">Save</button>
							</form></div>
						</details>
						<form method="POST" action="?/toggle"><input type="hidden" name="intent" value="toggle" /><input type="hidden" name="id" value={row.id} /><button class="icon-button" type="submit" title="Activate/deactivate">{#if row.is_active}<ToggleRight size={15} />{:else}<ToggleLeft size={15} />{/if}</button></form>
						<form method="POST" action="?/remove" onsubmit={(e) => { if (!window.confirm('Delete this master record? Existing assignments keep their snapshot.')) e.preventDefault(); }}><input type="hidden" name="intent" value="delete" /><input type="hidden" name="id" value={row.id} /><button class="icon-button deactivate" type="submit" title="Delete"><Trash2 size={15} /></button></form>
					</div></td>
				</tr>
			{/each}
		</tbody></table></div>
	{:else}
		<div class="empty-state"><strong>No records</strong>Create the first record above.</div>
	{/if}
</section>
