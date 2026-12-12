<script lang="ts">
	import { Pencil, Plus, ToggleLeft, ToggleRight, Trash2 } from '@lucide/svelte';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
	const p = $derived(data.editingPolicy as any);
	const typeLabel = (id: string) => {
		const t = data.types.find((x: any) => x.id === id);
		return t ? `${t.leave_code} — ${t.leave_name}` : 'Leave type';
	};
</script>

<svelte:head><title>Leave policies | SVIT CAMPUS360</title><meta name="description" content="Per-college leave entitlement policies — annual or monthly accrual, carry forward and negative limits." /></svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">UNIVERSITY ADMIN · MASTERS</p>
		<h1>Leave policies</h1>
		<p>Entitlements live here, per college / employment type / designation — never hardcoded. A missing policy produces a Configuration Warning and no balance debit.</p>
	</div>
</section>

{#if (form as any)?.error}<div class="alert error-banner" role="alert">{(form as any).error}</div>{/if}
{#if (form as any)?.success}<div class="success error-banner" role="status">Saved successfully.</div>{/if}

<div class="content-grid">
	<section class="panel" style="align-self:start">
		<header class="panel-header"><div><h2>{p ? 'Edit policy' : 'Add policy'}</h2><p>Most specific active policy wins (college + employment + designation).</p></div></header>
		<form method="POST" action="?/policy" class="form-stack">
			{#if p}<input type="hidden" name="id" value={p.id} />{/if}
			<div class="fields-grid">
				<label class="form-field span-two"><span>Policy name *</span><input name="policy_name" required value={p?.policy_name ?? ''} placeholder="e.g. CL — Teaching Faculty (College A)" /></label>
				<label class="form-field"><span>College scope</span>
					<select name="college_id">
						<option value="" selected={!p?.college_id}>University-wide</option>
						{#each data.colleges as c (c.id)}<option value={c.id} selected={p?.college_id === c.id}>{c.college_name}</option>{/each}
					</select>
				</label>
				<label class="form-field"><span>Leave type *</span>
					<select name="leave_type_id" required>
						<option value="">Select leave type</option>
						{#each data.types as t (t.id)}<option value={t.id} selected={p?.leave_type_id === t.id}>{t.leave_code} — {t.leave_name}</option>{/each}
					</select>
				</label>
				<label class="form-field"><span>Employment type</span>
					<select name="employment_type_id">
						<option value="" selected={!p?.employment_type_id}>All employment types</option>
						{#each data.employmentTypes as e (e.id)}<option value={e.id} selected={p?.employment_type_id === e.id}>{e.employment_type_code}</option>{/each}
					</select>
				</label>
				<label class="form-field"><span>Designation</span>
					<select name="designation_id">
						<option value="" selected={!p?.designation_id}>All designations</option>
						{#each data.designations as d (d.id)}<option value={d.id} selected={p?.designation_id === d.id}>{d.designation_code}</option>{/each}
					</select>
				</label>
				<label class="form-field"><span>Effective from *</span><input type="date" name="effective_from" required value={p?.effective_from ?? ''} /></label>
				<label class="form-field"><span>Effective to</span><input type="date" name="effective_to" value={p?.effective_to ?? ''} /></label>
				<label class="form-field"><span>Accrual method</span>
					<select name="accrual_method">
						{#each [['annual_credit', 'Annual credit'], ['monthly_accrual', 'Monthly accrual'], ['manual', 'Manual only']] as [v, l] (v)}<option value={v} selected={(p?.accrual_method ?? 'annual_credit') === v}>{l}</option>{/each}
					</select>
				</label>
				<label class="form-field"><span>Annual entitlement (days)</span><input type="number" name="annual_entitlement" step="0.5" min="0" value={p?.annual_entitlement ?? 0} /></label>
				<label class="form-field"><span>Monthly accrual (days)</span><input type="number" name="monthly_accrual" step="0.5" min="0" value={p?.monthly_accrual ?? 0} /></label>
				<label class="form-field"><span>Maximum carry forward</span><input type="number" name="maximum_carry_forward" step="0.5" min="0" value={p?.maximum_carry_forward ?? 0} /></label>
				<label class="form-field"><span>Maximum negative balance</span><input type="number" name="maximum_negative_balance" step="0.5" min="0" value={p?.maximum_negative_balance ?? 0} /></label>
				<label class="form-field"><span>Minimum service days</span><input type="number" name="minimum_service_days" step="1" min="0" value={p?.minimum_service_days ?? 0} /></label>
				<label class="checkbox-field"><input type="checkbox" name="carry_forward_allowed" checked={p?.carry_forward_allowed ?? false} /> Carry forward allowed</label>
				<label class="checkbox-field"><input type="checkbox" name="allow_negative_balance" checked={p?.allow_negative_balance ?? false} /> Allow negative balance</label>
				<label class="checkbox-field"><input type="checkbox" name="probation_applicable" checked={p?.probation_applicable ?? false} /> Applicable on probation</label>
				<label class="checkbox-field"><input type="checkbox" name="encashment_allowed" checked={p?.encashment_allowed ?? false} /> Encashment allowed</label>
				<label class="checkbox-field"><input type="checkbox" name="is_active" checked={p ? p.is_active : true} /> Active</label>
			</div>
			<div class="inline-form">
				<button class="primary-button" type="submit"><Plus size={14} /> {p ? 'Save policy' : 'Add policy'}</button>
				{#if p}<a class="secondary-button" href="/admin/leave/policies">Cancel edit</a>{/if}
			</div>
		</form>
	</section>

	<section class="panel" style="align-self:start">
		<header class="panel-header"><div><h2>Configured policies</h2><p>{data.policies.length} policy(ies). Credits post as ledger entries (Annual/Monthly Credit) when balances are ensured at approval time.</p></div></header>
		{#if data.policies.length}
			<div class="table-wrap"><table class="manager-table"><thead><tr><th>Policy</th><th>Leave type</th><th>Entitlement</th><th>Effective</th><th>Status</th><th>Actions</th></tr></thead><tbody>
				{#each data.policies as policy (policy.id)}
					<tr>
						<td><strong>{policy.policy_name}</strong><small class="cell-subtitle">{policy.college_id ? data.colleges.find((c: any) => c.id === policy.college_id)?.college_name ?? 'College' : 'University-wide'}{policy.employment_type_id ? ` · ${data.employmentTypes.find((e: any) => e.id === policy.employment_type_id)?.employment_type_code ?? ''}` : ''}{policy.designation_id ? ` · ${data.designations.find((d: any) => d.id === policy.designation_id)?.designation_code ?? ''}` : ''}</small></td>
						<td>{typeLabel(policy.leave_type_id)}</td>
						<td>{policy.accrual_method === 'monthly_accrual' ? `${policy.monthly_accrual}/month` : `${policy.annual_entitlement}/year`}<small class="cell-subtitle">{policy.accrual_method.replace('_', ' ')}</small></td>
						<td>{policy.effective_from} to {policy.effective_to ?? '—'}</td>
						<td><span class="status-pill {policy.is_active ? 'active' : 'inactive'}">{policy.is_active ? 'Active' : 'Inactive'}</span></td>
						<td>
							<div class="inline-form">
								<a class="secondary-button" href={`/admin/leave/policies?edit=${policy.id}`}><Pencil size={13} /> Edit</a>
								<form method="POST" action="?/policy">
									<input type="hidden" name="intent" value="toggle" /><input type="hidden" name="id" value={policy.id} />
									<button class="secondary-button" type="submit">{#if policy.is_active}<ToggleLeft size={13} /> Disable{:else}<ToggleRight size={13} /> Enable{/if}</button>
								</form>
								<form method="POST" action="?/policy" onsubmit={(e) => { if (!confirm('Delete this policy?')) e.preventDefault(); }}>
									<input type="hidden" name="intent" value="delete" /><input type="hidden" name="id" value={policy.id} />
									<button class="danger-button" type="submit"><Trash2 size={13} /></button>
								</form>
							</div>
						</td>
					</tr>
				{/each}
			</tbody></table></div>
		{:else}
			<div class="empty-state"><strong>No policies yet</strong>Until a policy exists, applications get a Configuration Warning and no balance debit. Add one per leave type and scope.</div>
		{/if}
	</section>
</div>
