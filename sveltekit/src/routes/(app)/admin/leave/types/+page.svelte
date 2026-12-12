<script lang="ts">
	import { Pencil, Plus, ToggleLeft, ToggleRight, Trash2 } from '@lucide/svelte';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
	const t = $derived(data.editingType as any);
	const empCodes = $derived(data.employmentTypes.map((e: any) => e.employment_type_code).join(', '));
	const desCodes = $derived(data.designations.map((d: any) => d.designation_code).join(', '));
	function listText(v: unknown): string {
		return Array.isArray(v) ? v.join(', ') : '';
	}
</script>

<svelte:head><title>Leave types | SVIT CAMPUS360</title><meta name="description" content="Dynamic leave types per college — paid/unpaid, approval, document and limit rules." /></svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">UNIVERSITY ADMIN · MASTERS</p>
		<h1>Leave types</h1>
		<p>Seeded defaults (CL, SL, EL…) carry no entitlements — policies define units per college. Edit freely; inactive types disappear from applications.</p>
	</div>
</section>

{#if (form as any)?.error}<div class="alert error-banner" role="alert">{(form as any).error}</div>{/if}
{#if (form as any)?.success}<div class="success error-banner" role="status">Saved successfully.</div>{/if}

<div class="content-grid">
	<section class="panel" style="align-self:start">
		<header class="panel-header"><div><h2>{t ? 'Edit leave type' : 'Add leave type'}</h2><p>Blank applicability lists mean “everyone”.</p></div></header>
		<form method="POST" action="?/type" class="form-stack">
			{#if t}<input type="hidden" name="id" value={t.id} />{/if}
			<div class="fields-grid">
				<label class="form-field"><span>College scope</span>
					<select name="college_id">
						<option value="" selected={!t?.college_id}>University-wide</option>
						{#each data.colleges as c (c.id)}<option value={c.id} selected={t?.college_id === c.id}>{c.college_name}</option>{/each}
					</select>
				</label>
				<label class="form-field"><span>Code *</span><input name="leave_code" required maxlength="20" value={t?.leave_code ?? ''} placeholder="e.g. CL" /></label>
				<label class="form-field span-two"><span>Name *</span><input name="leave_name" required value={t?.leave_name ?? ''} placeholder="e.g. Casual Leave" /></label>
				<label class="form-field span-two"><span>Description</span><input name="description" value={t?.description ?? ''} /></label>
				<label class="form-field"><span>Gender restriction</span>
					<select name="gender_restriction">
						<option value="" selected={!t?.gender_restriction}>Everyone</option>
						{#each ['female', 'male', 'other'] as g (g)}<option value={g} selected={t?.gender_restriction === g}>{g}</option>{/each}
					</select>
				</label>
				<label class="form-field"><span>Display order</span><input type="number" name="display_order" step="1" value={t?.display_order ?? 0} /></label>
				<label class="form-field"><span>Max consecutive days (0 = unlimited)</span><input type="number" name="maximum_consecutive_days" step="1" min="0" value={t?.maximum_consecutive_days ?? 0} /></label>
				<label class="form-field"><span>Max days per application (0 = unlimited)</span><input type="number" name="maximum_days_per_application" step="0.5" min="0" value={t?.maximum_days_per_application ?? 0} /></label>
				<label class="form-field"><span>Minimum notice days</span><input type="number" name="minimum_notice_days" step="1" min="0" value={t?.minimum_notice_days ?? 0} /></label>
				<label class="form-field"><span>Document required after days (0 = always when required)</span><input type="number" name="document_required_after_days" step="1" min="0" value={t?.document_required_after_days ?? 0} /></label>
				<label class="form-field"><span>Maximum carry-forward days</span><input type="number" name="maximum_carry_forward_days" step="0.5" min="0" value={t?.maximum_carry_forward_days ?? 0} /></label>
				<label class="form-field span-two"><span>Applicable employment types (codes, comma separated — blank = all)</span>
					<input name="applicable_employment_types" value={listText(t?.applicable_employment_types)} placeholder="Codes: {empCodes}" />
				</label>
				<label class="form-field span-two"><span>Applicable designations (codes, comma separated — blank = all)</span>
					<input name="applicable_designations" value={listText(t?.applicable_designations)} placeholder="Codes: {desCodes}" />
				</label>
				<label class="checkbox-field"><input type="checkbox" name="is_paid" checked={t ? t.is_paid : true} /> Paid leave</label>
				<label class="checkbox-field"><input type="checkbox" name="requires_approval" checked={t ? t.requires_approval : true} /> Requires approval</label>
				<label class="checkbox-field"><input type="checkbox" name="requires_document" checked={t?.requires_document ?? false} /> Requires document</label>
				<label class="checkbox-field"><input type="checkbox" name="allow_half_day" checked={t ? t.allow_half_day : true} /> Allow half day</label>
				<label class="checkbox-field"><input type="checkbox" name="allow_past_date_application" checked={t?.allow_past_date_application ?? false} /> Allow past dates</label>
				<label class="checkbox-field"><input type="checkbox" name="allow_negative_balance" checked={t?.allow_negative_balance ?? false} /> Allow negative balance</label>
				<label class="checkbox-field"><input type="checkbox" name="carry_forward_allowed" checked={t?.carry_forward_allowed ?? false} /> Carry forward allowed</label>
				<label class="checkbox-field"><input type="checkbox" name="encashment_allowed" checked={t?.encashment_allowed ?? false} /> Encashment allowed</label>
				<label class="checkbox-field"><input type="checkbox" name="is_active" checked={t ? t.is_active : true} /> Active</label>
			</div>
			<div class="inline-form">
				<button class="primary-button" type="submit"><Plus size={14} /> {t ? 'Save leave type' : 'Add leave type'}</button>
				{#if t}<a class="secondary-button" href="/admin/leave/types">Cancel edit</a>{/if}
			</div>
		</form>
	</section>

	<section class="panel" style="align-self:start">
		<header class="panel-header"><div><h2>Configured types</h2><p>{data.types.length} type(s).</p></div></header>
		{#if data.types.length}
			<div class="table-wrap"><table class="manager-table"><thead><tr><th>Code</th><th>Name</th><th>Scope</th><th>Rules</th><th>Status</th><th>Actions</th></tr></thead><tbody>
				{#each data.types as type (type.id)}
					<tr>
						<td><strong>{type.leave_code}</strong></td>
						<td>{type.leave_name}<small class="cell-subtitle">{type.is_paid ? 'Paid' : 'Unpaid'}{type.requires_document ? ' · document' : ''}{type.encashment_allowed ? ' · encashment' : ''}</small></td>
						<td>{type.college_id ? data.colleges.find((c: any) => c.id === type.college_id)?.college_name ?? 'College' : 'University-wide'}</td>
						<td>approval: {type.requires_approval ? 'yes' : 'auto'}<small class="cell-subtitle">half-day: {type.allow_half_day ? 'yes' : 'no'} · notice: {type.minimum_notice_days}d</small></td>
						<td><span class="status-pill {type.is_active ? 'active' : 'inactive'}">{type.is_active ? 'Active' : 'Inactive'}</span></td>
						<td>
							<div class="inline-form">
								<a class="secondary-button" href={`/admin/leave/types?edit=${type.id}`}><Pencil size={13} /> Edit</a>
								<form method="POST" action="?/type">
									<input type="hidden" name="intent" value="toggle" /><input type="hidden" name="id" value={type.id} />
									<button class="secondary-button" type="submit">{#if type.is_active}<ToggleLeft size={13} /> Disable{:else}<ToggleRight size={13} /> Enable{/if}</button>
								</form>
								<form method="POST" action="?/type" onsubmit={(e) => { if (!confirm('Delete this leave type? Applications referencing it may block deletion.')) e.preventDefault(); }}>
									<input type="hidden" name="intent" value="delete" /><input type="hidden" name="id" value={type.id} />
									<button class="danger-button" type="submit"><Trash2 size={13} /></button>
								</form>
							</div>
						</td>
					</tr>
				{/each}
			</tbody></table></div>
		{:else}
			<div class="empty-state"><strong>No leave types</strong>Seed defaults come from the Phase 12 migration; add types here if none exist.</div>
		{/if}
	</section>
</div>
