<script lang="ts">
	let {
		designations = [],
		employmentTypes = [],
		returnTo = '/admin/faculty/new'
	}: {
		designations: Array<{ id: string; designation_code: string; designation_name: string }>;
		employmentTypes: Array<{ id: string; employment_type_code: string; employment_type_name: string }>;
		returnTo?: string;
	} = $props();
</script>

<section class="panel" id="quick-masters" style="margin-top:15px">
	<header class="panel-header"><div><h2>Quick masters</h2><p>Designations and employment types used in the form above. Add the ones your university needs.</p></div></header>
	<div class="faculty-masters-grid">
		<form method="POST" action="?/createDesignation" class="form-stack" style="padding:19px">
			<input type="hidden" name="return_to" value={returnTo} />
			<strong class="faculty-masters-title">New designation</strong>
			<label class="form-field"><span>Name</span><input name="designation_name" required placeholder="e.g. Assistant Professor" /></label>
			<label class="form-field"><span>Code</span><input name="designation_code" required placeholder="ASST-PROF" /></label>
			<button class="secondary-button" type="submit" style="justify-self:start">Add designation</button>
			{#if designations.length}
				<div class="chip-row" style="margin:0">{#each designations as d (d.id)}<code>{d.designation_code}</code>{/each}</div>
			{:else}
				<small class="faculty-masters-empty">No designations yet.</small>
			{/if}
		</form>
		<form method="POST" action="?/createEmploymentType" class="form-stack" style="padding:19px">
			<input type="hidden" name="return_to" value={returnTo} />
			<strong class="faculty-masters-title">New employment type</strong>
			<label class="form-field"><span>Name</span><input name="employment_type_name" required placeholder="e.g. Permanent" /></label>
			<label class="form-field"><span>Code</span><input name="employment_type_code" required placeholder="PERMANENT" /></label>
			<button class="secondary-button" type="submit" style="justify-self:start">Add employment type</button>
			{#if employmentTypes.length}
				<div class="chip-row" style="margin:0">{#each employmentTypes as t (t.id)}<code>{t.employment_type_code}</code>{/each}</div>
			{:else}
				<small class="faculty-masters-empty">No employment types yet.</small>
			{/if}
		</form>
	</div>
</section>

<style>
	.faculty-masters-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0; }
	.faculty-masters-grid > form + form { border-left: 1px solid #edf0f5; }
	.faculty-masters-title { font-size: 11px; }
	.faculty-masters-empty { color: #8793a3; font-size: 9px; font-weight: 450; }

	@media (max-width: 900px) {
		.faculty-masters-grid { grid-template-columns: 1fr; }
		.faculty-masters-grid > form + form { border-left: 0; border-top: 1px solid #edf0f5; }
	}
</style>
