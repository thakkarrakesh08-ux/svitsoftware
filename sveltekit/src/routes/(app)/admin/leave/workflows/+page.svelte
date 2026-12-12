<script lang="ts">
	import { ArrowRight, Pencil, Plus, ToggleLeft, ToggleRight, Trash2 } from '@lucide/svelte';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
	const w = $derived(data.editingWorkflow as any);
	const roleOptions = [
		['', '— no step —'],
		['hod', 'HOD'],
		['principal', 'Principal'],
		['university_admin', 'University Admin']
	] as const;
	function stepRole(i: number): string {
		if (w?.steps?.[i]?.approver_role) return w.steps[i].approver_role;
		if (!w) return i === 0 ? 'hod' : i === 1 ? 'principal' : '';
		return '';
	}
	const scopeText = (wf: any) =>
		[
			wf.college_id ? data.colleges.find((c: any) => c.id === wf.college_id)?.college_name ?? 'College' : 'All colleges',
			wf.department_id ? data.departments.find((d: any) => d.id === wf.department_id)?.department_name ?? 'Dept' : null,
			wf.leave_type_id ? data.types.find((t: any) => t.id === wf.leave_type_id)?.leave_code ?? 'Type' : null
		]
			.filter(Boolean)
			.join(' · ');
</script>

<svelte:head><title>Leave approval workflows | SVIT CAMPUS360</title><meta name="description" content="Configurable multi-step leave approval workflows per college, department and leave type." /></svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">UNIVERSITY ADMIN · MASTERS</p>
		<h1>Approval workflows</h1>
		<p>Steps run in order; rejection stops the chain and clarification returns the application to the applicant. Most specific active workflow wins.</p>
	</div>
</section>

{#if (form as any)?.error}<div class="alert error-banner" role="alert">{(form as any).error}</div>{/if}
{#if (form as any)?.success}<div class="success error-banner" role="status">Saved successfully.</div>{/if}

<div class="content-grid">
	<section class="panel" style="align-self:start">
		<header class="panel-header"><div><h2>{w ? 'Edit workflow' : 'Add workflow'}</h2><p>Leave empty rows to end the chain.</p></div></header>
		<form method="POST" action="?/workflow" class="form-stack">
			{#if w}<input type="hidden" name="id" value={w.id} />{/if}
			<div class="fields-grid">
				<label class="form-field"><span>Workflow name *</span><input name="workflow_name" required value={w?.workflow_name ?? ''} placeholder="e.g. HOD then Principal" /></label>
				<label class="form-field"><span>Code *</span><input name="workflow_code" required value={w?.workflow_code ?? ''} placeholder="e.g. DEFAULT_HOD_PRINCIPAL" /></label>
				<label class="form-field"><span>College</span>
					<select name="college_id">
						<option value="" selected={!w?.college_id}>All colleges</option>
						{#each data.colleges as c (c.id)}<option value={c.id} selected={w?.college_id === c.id}>{c.college_name}</option>{/each}
					</select>
				</label>
				<label class="form-field"><span>Department</span>
					<select name="department_id">
						<option value="" selected={!w?.department_id}>All departments</option>
						{#each data.departments as d (d.id)}<option value={d.id} selected={w?.department_id === d.id}>{d.department_name}</option>{/each}
					</select>
				</label>
				<label class="form-field"><span>Leave type</span>
					<select name="leave_type_id">
						<option value="" selected={!w?.leave_type_id}>All leave types</option>
						{#each data.types as t (t.id)}<option value={t.id} selected={w?.leave_type_id === t.id}>{t.leave_code} — {t.leave_name}</option>{/each}
					</select>
				</label>
				<label class="form-field"><span>Employment type</span>
					<select name="employment_type_id">
						<option value="" selected={!w?.employment_type_id}>All</option>
						{#each data.employmentTypes as e (e.id)}<option value={e.id} selected={w?.employment_type_id === e.id}>{e.employment_type_code}</option>{/each}
					</select>
				</label>
				<label class="form-field"><span>Designation</span>
					<select name="designation_id">
						<option value="" selected={!w?.designation_id}>All</option>
						{#each data.designations as d (d.id)}<option value={d.id} selected={w?.designation_id === d.id}>{d.designation_code}</option>{/each}
					</select>
				</label>
				<label class="form-field"><span>Min leave days (optional)</span><input type="number" name="min_leave_days" step="0.5" min="0" value={w?.min_leave_days ?? ''} placeholder="blank = no min" /></label>
				<label class="form-field"><span>Max leave days (optional)</span><input type="number" name="max_leave_days" step="0.5" min="0" value={w?.max_leave_days ?? ''} placeholder="blank = no max" /></label>
				<label class="form-field"><span>Effective from</span><input type="date" name="effective_from" value={w?.effective_from ?? ''} /></label>
				<label class="form-field"><span>Effective to</span><input type="date" name="effective_to" value={w?.effective_to ?? ''} /></label>
				<fieldset class="span-two" style="border:1px solid var(--border,#d8dee9);border-radius:8px;padding:10px">
					<legend style="font-size:12px;font-weight:700;padding:0 4px">Approval steps (in order)</legend>
					<div style="display:grid;gap:8px">
						{#each [0, 1, 2, 3] as i (i)}
							<label class="form-field"><span>Step {i + 1}</span>
								<select name="step_role">
									{#each roleOptions as [v, l] (v)}<option value={v} selected={stepRole(i) === v}>{l}</option>{/each}
								</select>
							</label>
						{/each}
					</div>
				</fieldset>
				<label class="checkbox-field"><input type="checkbox" name="is_active" checked={w ? w.is_active : true} /> Active</label>
			</div>
			<div class="inline-form">
				<button class="primary-button" type="submit"><Plus size={14} /> {w ? 'Save workflow' : 'Add workflow'}</button>
				{#if w}<a class="secondary-button" href="/admin/leave/workflows">Cancel edit</a>{/if}
			</div>
		</form>
	</section>

	<section class="panel" style="align-self:start">
		<header class="panel-header"><div><h2>Configured workflows</h2><p>{data.workflows.length} workflow(s).</p></div></header>
		{#if data.workflows.length}
			<div class="table-wrap"><table class="manager-table"><thead><tr><th>Workflow</th><th>Scope</th><th>Steps</th><th>Status</th><th>Actions</th></tr></thead><tbody>
				{#each data.workflows as wf (wf.id)}
					<tr>
						<td><strong>{wf.workflow_name}</strong><small class="cell-subtitle">{wf.workflow_code}</small></td>
						<td>{scopeText(wf)}{#if wf.min_leave_days || wf.max_leave_days}<small class="cell-subtitle">{wf.min_leave_days ?? '0'} – {wf.max_leave_days ?? '∞'} day(s)</small>{/if}</td>
						<td>
							{#each wf.steps as s, i (s.id)}
								{#if i > 0}<ArrowRight size={12} />{/if}<span class="status-pill info" style="text-transform:capitalize">{s.approver_role.replace('_', ' ')}</span>
							{/each}
						</td>
						<td><span class="status-pill {wf.is_active ? 'active' : 'inactive'}">{wf.is_active ? 'Active' : 'Inactive'}</span></td>
						<td>
							<div class="inline-form">
								<a class="secondary-button" href={`/admin/leave/workflows?edit=${wf.id}`}><Pencil size={13} /> Edit</a>
								<form method="POST" action="?/workflow">
									<input type="hidden" name="intent" value="toggle" /><input type="hidden" name="id" value={wf.id} />
									<button class="secondary-button" type="submit">{#if wf.is_active}<ToggleLeft size={13} /> Disable{:else}<ToggleRight size={13} /> Enable{/if}</button>
								</form>
								<form method="POST" action="?/workflow" onsubmit={(e) => { if (!confirm('Delete this workflow?')) e.preventDefault(); }}>
									<input type="hidden" name="intent" value="delete" /><input type="hidden" name="id" value={wf.id} />
									<button class="danger-button" type="submit"><Trash2 size={13} /></button>
								</form>
							</div>
						</td>
					</tr>
				{/each}
			</tbody></table></div>
		{:else}
			<div class="empty-state"><strong>No workflows</strong>The seeded default (HOD → Principal) comes from the migration. Add workflows here for other scopes.</div>
		{/if}
	</section>
</div>
