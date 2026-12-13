<script lang="ts">
	let {
		designations = [],
		employmentTypes = [],
		colleges = [],
		returnTo = '/admin/faculty/new'
	}: {
		designations: Array<{ id: string; college_id: string | null; code: string; name: string; description?: string | null; is_active: boolean; display_order: number }>;
		employmentTypes: Array<{ id: string; college_id: string | null; code: string; name: string; description?: string | null; is_active: boolean; display_order: number }>;
		colleges?: Array<{ id: string; college_name: string }>;
		returnTo?: string;
	} = $props();

	function collegeName(id: string | null) {
		if (!id) return 'University-wide';
		return colleges.find((c) => c.id === id)?.college_name ?? 'College';
	}
</script>

<section class="panel" id="quick-masters" style="margin-top:15px">
	<header class="panel-header"><div><h2>Designation & employment type masters</h2><p>Dynamic configuration used by the faculty form. Add university-wide defaults or college-specific options. Inactive options stay on historical records but cannot be selected for new records.</p></div></header>
	<div class="faculty-masters-grid">
		<form method="POST" action="?/createDesignation" class="form-stack" style="padding:19px">
			<input type="hidden" name="return_to" value={returnTo} />
			<strong class="faculty-masters-title">New designation</strong>
			<label class="form-field"><span>Scope</span>
				<select name="college_id">
					<option value="">University-wide</option>
					{#each colleges as college (college.id)}<option value={college.id}>{college.college_name}</option>{/each}
				</select>
			</label>
			<label class="form-field"><span>Name</span><input name="designation_name" required placeholder="e.g. Assistant Professor" /></label>
			<label class="form-field"><span>Code</span><input name="designation_code" required placeholder="ASST_PROF" /></label>
			<label class="form-field"><span>Display order</span><input name="display_order" type="number" min="0" step="1" value="0" /></label>
			<label class="form-field"><span>Description</span><input name="description" placeholder="Optional" /></label>
			<label class="form-field"><span>Status</span><select name="is_active"><option value="true">Active</option><option value="false">Inactive</option></select></label>
			<button class="secondary-button" type="submit" style="justify-self:start">Add designation</button>
		</form>
		<form method="POST" action="?/createEmploymentType" class="form-stack" style="padding:19px">
			<input type="hidden" name="return_to" value={returnTo} />
			<strong class="faculty-masters-title">New employment type</strong>
			<label class="form-field"><span>Scope</span>
				<select name="college_id">
					<option value="">University-wide</option>
					{#each colleges as college (college.id)}<option value={college.id}>{college.college_name}</option>{/each}
				</select>
			</label>
			<label class="form-field"><span>Name</span><input name="employment_type_name" required placeholder="e.g. Permanent" /></label>
			<label class="form-field"><span>Code</span><input name="employment_type_code" required placeholder="PERMANENT" /></label>
			<label class="form-field"><span>Display order</span><input name="display_order" type="number" min="0" step="1" value="0" /></label>
			<label class="form-field"><span>Description</span><input name="description" placeholder="Optional" /></label>
			<label class="form-field"><span>Status</span><select name="is_active"><option value="true">Active</option><option value="false">Inactive</option></select></label>
			<button class="secondary-button" type="submit" style="justify-self:start">Add employment type</button>
		</form>
	</div>

	<div class="faculty-masters-grid" style="border-top:1px solid #edf0f5">
		<div style="padding:19px">
			<strong class="faculty-masters-title">Existing designations</strong>
			{#if designations.length}
				<div class="table-wrap" style="margin-top:10px"><table class="manager-table"><thead><tr><th>Name</th><th>Code</th><th>Scope</th><th>Order</th><th>Status</th><th></th></tr></thead><tbody>
					{#each designations as d (d.id)}
						<tr>
							<td colspan="6">
								<form method="POST" action="?/updateDesignation" style="display:grid;grid-template-columns:1.2fr .8fr 1fr .5fr .7fr auto;gap:8px;align-items:center">
									<input type="hidden" name="id" value={d.id} />
									<input type="hidden" name="return_to" value={returnTo} />
									<input name="designation_name" value={d.name} required />
									<input name="designation_code" value={d.code} required />
									<select name="college_id"><option value="" selected={!d.college_id}>University-wide</option>{#each colleges as college (college.id)}<option value={college.id} selected={d.college_id === college.id}>{college.college_name}</option>{/each}</select>
									<input name="display_order" type="number" min="0" step="1" value={String(d.display_order ?? 0)} />
									<select name="is_active"><option value="true" selected={d.is_active}>Active</option><option value="false" selected={!d.is_active}>Inactive</option></select>
									<button class="secondary-button" type="submit">Save</button>
								</form>
							</td>
						</tr>
					{/each}
				</tbody></table></div>
			{:else}
				<small class="faculty-masters-empty">No designations yet.</small>
			{/if}
		</div>
		<div style="padding:19px;border-left:1px solid #edf0f5">
			<strong class="faculty-masters-title">Existing employment types</strong>
			{#if employmentTypes.length}
				<div class="table-wrap" style="margin-top:10px"><table class="manager-table"><thead><tr><th>Name</th><th>Code</th><th>Scope</th><th>Order</th><th>Status</th><th></th></tr></thead><tbody>
					{#each employmentTypes as t (t.id)}
						<tr>
							<td colspan="6">
								<form method="POST" action="?/updateEmploymentType" style="display:grid;grid-template-columns:1.2fr .8fr 1fr .5fr .7fr auto;gap:8px;align-items:center">
									<input type="hidden" name="id" value={t.id} />
									<input type="hidden" name="return_to" value={returnTo} />
									<input name="employment_type_name" value={t.name} required />
									<input name="employment_type_code" value={t.code} required />
									<select name="college_id"><option value="" selected={!t.college_id}>University-wide</option>{#each colleges as college (college.id)}<option value={college.id} selected={t.college_id === college.id}>{college.college_name}</option>{/each}</select>
									<input name="display_order" type="number" min="0" step="1" value={String(t.display_order ?? 0)} />
									<select name="is_active"><option value="true" selected={t.is_active}>Active</option><option value="false" selected={!t.is_active}>Inactive</option></select>
									<button class="secondary-button" type="submit">Save</button>
								</form>
							</td>
						</tr>
					{/each}
				</tbody></table></div>
			{:else}
				<small class="faculty-masters-empty">No employment types yet.</small>
			{/if}
		</div>
	</div>
</section>

<style>
	.faculty-masters-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0; }
	.faculty-masters-grid > * + * { border-left: 1px solid #edf0f5; }
	.faculty-masters-title { font-size: 11px; }
	.faculty-masters-empty { color: #8793a3; font-size: 9px; font-weight: 450; }
	@media (max-width: 1100px) {
		.faculty-masters-grid { grid-template-columns: 1fr; }
		.faculty-masters-grid > * + * { border-left: 0; border-top: 1px solid #edf0f5; }
	}
</style>
