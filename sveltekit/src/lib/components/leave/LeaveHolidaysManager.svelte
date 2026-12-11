<script lang="ts">
	import { Pencil, Plus, ToggleLeft, ToggleRight, Trash2, Upload } from '@lucide/svelte';

	type Props = { data: any; form?: any; actionBase: string };
	let { data, form, actionBase }: Props = $props();

	const editing = $derived(data.editingHoliday ?? null);
	const holidayTypes = ['public', 'college', 'department', 'restricted', 'festival', 'other'];
	const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
	const collegeName = (id: string | null) => (id ? data.colleges.find((c: any) => c.id === id)?.college_name ?? 'College' : 'University-wide');
	const deptNames = (ids: string[] | null) =>
		ids && ids.length ? ids.map((id) => data.departments.find((d: any) => d.id === id)?.department_name ?? 'Dept').join(', ') : 'All departments';
</script>

{#if form?.error}<div class="alert error-banner" role="alert">{form.error}</div>{/if}
{#if form?.success}<div class="success error-banner" role="status">{form.success === 'holidays_imported' ? `Imported ${form.imported} holiday(s).` : 'Saved successfully.'}</div>{/if}

<div class="content-grid">
	<div style="display:grid;gap:16px;align-content:start">
		<section class="panel">
			<header class="panel-header"><div><h2>{editing ? 'Edit holiday' : 'Add holiday'}</h2><p>University-wide, college-wide or department-specific holidays. Server validates scope.</p></div></header>
			<form method="POST" action={`${actionBase}?/holiday`} class="form-stack">
				{#if editing}<input type="hidden" name="id" value={editing.id} />{/if}
				<div class="fields-grid">
					<label class="form-field"><span>Holiday name *</span><input name="holiday_name" required value={editing?.holiday_name ?? ''} placeholder="e.g. Diwali" /></label>
					<label class="form-field"><span>Date *</span><input type="date" name="holiday_date" required value={editing?.holiday_date ?? ''} /></label>
					<label class="form-field"><span>Type</span>
						<select name="holiday_type">
							{#each holidayTypes as t (t)}<option value={t} selected={editing?.holiday_type === t}>{t}</option>{/each}
						</select>
					</label>
					<label class="form-field"><span>Scope (college)</span>
						<select name="college_id">
							<option value="" selected={!editing?.college_id}>{data.isAdmin ? 'University-wide (all colleges)' : 'My college'}</option>
							{#each data.colleges as c (c.id)}<option value={c.id} selected={editing?.college_id === c.id}>{c.college_name}</option>{/each}
						</select>
					</label>
					<label class="form-field span-two"><span>Applicable employment types (codes, comma separated — blank = all)</span>
						<input name="applicable_employment_types" value={Array.isArray(editing?.applicable_employment_types) ? editing.applicable_employment_types.join(', ') : ''} placeholder="e.g. FT, CT" />
					</label>
					<fieldset class="span-two" style="border:1px solid var(--border,#d8dee9);border-radius:8px;padding:10px">
						<legend style="font-size:12px;font-weight:700;padding:0 4px">Applicable departments (none selected = all)</legend>
						<div style="display:flex;flex-wrap:wrap;gap:6px 14px">
							{#each data.departments as d (d.id)}
								<label style="font-size:12px;display:flex;gap:4px;align-items:center">
									<input type="checkbox" name="applicable_department" value={d.id} checked={Array.isArray(editing?.applicable_departments) && editing.applicable_departments.includes(d.id)} /> {d.department_name}
								</label>
							{/each}
						</div>
					</fieldset>
					<label class="checkbox-field"><input type="checkbox" name="is_active" checked={editing ? editing.is_active : true} /> Active</label>
				</div>
				<div class="inline-form">
					<button class="primary-button" type="submit"><Plus size={14} /> {editing ? 'Save holiday' : 'Add holiday'}</button>
					{#if editing}<a class="secondary-button" href={actionBase}>Cancel edit</a>{/if}
				</div>
			</form>
		</section>

		<section class="panel">
			<header class="panel-header"><div><h2>Import holidays (CSV)</h2><p>Columns: holiday_name, holiday_date (YYYY-MM-DD), holiday_type (optional).</p></div></header>
			<form method="POST" action={`${actionBase}?/importHolidays`} enctype="multipart/form-data" class="form-stack">
				<div class="fields-grid">
					<label class="form-field"><span>Scope (college)</span>
						<select name="college_id">
							<option value="">{data.isAdmin ? 'University-wide (all colleges)' : 'My college'}</option>
							{#each data.colleges as c (c.id)}<option value={c.id}>{c.college_name}</option>{/each}
						</select>
					</label>
					<label class="form-field"><span>CSV file</span><input type="file" name="holiday_file" accept=".csv,text/csv" required /></label>
				</div>
				<button class="secondary-button" type="submit"><Upload size={14} /> Import holidays</button>
			</form>
		</section>

		<section class="panel">
			<header class="panel-header"><div><h2>Weekly off rules</h2><p>Recurring weekly offs by college / department. Counted as leave only if settings say so.</p></div></header>
			<form method="POST" action={`${actionBase}?/weeklyOff`} class="form-stack">
				<div class="fields-grid">
					<label class="form-field"><span>Weekday *</span>
						<select name="weekday" required>
							{#each weekdayNames as name, i (name)}<option value={i}>{name}</option>{/each}
						</select>
					</label>
					<label class="form-field"><span>College</span>
						<select name="college_id">
							<option value="" selected={data.isAdmin}>{data.isAdmin ? 'University-wide' : 'My college'}</option>
							{#each data.colleges as c (c.id)}<option value={c.id} selected={!data.isAdmin && data.ownCollegeId === c.id}>{c.college_name}</option>{/each}
						</select>
					</label>
					<label class="form-field"><span>Department (optional)</span>
						<select name="department_id">
							<option value="">All departments</option>
							{#each data.departments as d (d.id)}<option value={d.id}>{d.department_name}</option>{/each}
						</select>
					</label>
					<label class="form-field"><span>Effective from</span><input type="date" name="effective_from" /></label>
					<label class="form-field"><span>Effective to</span><input type="date" name="effective_to" /></label>
					<label class="checkbox-field"><input type="checkbox" name="is_weekly_off" checked /> Weekly off</label>
				</div>
				<button class="primary-button" type="submit"><Plus size={14} /> Add weekly-off rule</button>
			</form>
			{#if data.weeklyOffRules.length}
				<div class="table-wrap"><table class="manager-table"><thead><tr><th>Weekday</th><th>Scope</th><th>Is weekly off</th><th>Effective</th><th>Action</th></tr></thead><tbody>
					{#each data.weeklyOffRules as r (r.id)}
						<tr>
							<td>{weekdayNames[r.weekday] ?? r.weekday}</td>
							<td>{collegeName(r.college_id)}{r.department_id ? ` · ${data.departments.find((d: any) => d.id === r.department_id)?.department_name ?? 'Dept'}` : ' · All departments'}</td>
							<td>{r.is_weekly_off ? 'Yes' : 'No'}</td>
							<td>{r.effective_from ?? '—'} to {r.effective_to ?? '—'}</td>
							<td>
								<form method="POST" action={`${actionBase}?/weeklyOff`} onsubmit={(e) => { if (!confirm('Delete this weekly-off rule?')) e.preventDefault(); }}>
									<input type="hidden" name="intent" value="delete" /><input type="hidden" name="id" value={r.id} />
									<button class="danger-button" type="submit"><Trash2 size={13} /> Delete</button>
								</form>
							</td>
						</tr>
					{/each}
				</tbody></table></div>
			{/if}
		</section>
	</div>

	<section class="panel" style="align-self:start">
		<header class="panel-header"><div><h2>Holiday list</h2><p>{data.holidays.length} holiday(s) in scope.</p></div></header>
		{#if data.holidays.length}
			<div class="table-wrap"><table class="manager-table"><thead><tr><th>Date</th><th>Holiday</th><th>Type</th><th>Scope</th><th>Status</th><th>Actions</th></tr></thead><tbody>
				{#each data.holidays as h (h.id)}
					<tr>
						<td>{h.holiday_date}</td>
						<td><strong>{h.holiday_name}</strong></td>
						<td style="text-transform:capitalize">{h.holiday_type}</td>
						<td>{collegeName(h.college_id)}<small class="cell-subtitle">{deptNames(h.applicable_departments)}</small></td>
						<td><span class="status-pill {h.is_active ? 'active' : 'inactive'}">{h.is_active ? 'Active' : 'Inactive'}</span></td>
						<td>
							<div class="inline-form">
								<a class="secondary-button" href={`${actionBase}?edit=${h.id}`}><Pencil size={13} /> Edit</a>
								<form method="POST" action={`${actionBase}?/holiday`}>
									<input type="hidden" name="intent" value="toggle" /><input type="hidden" name="id" value={h.id} />
									<button class="secondary-button" type="submit">{#if h.is_active}<ToggleLeft size={13} /> Disable{:else}<ToggleRight size={13} /> Enable{/if}</button>
								</form>
								<form method="POST" action={`${actionBase}?/holiday`} onsubmit={(e) => { if (!confirm('Delete this holiday?')) e.preventDefault(); }}>
									<input type="hidden" name="intent" value="delete" /><input type="hidden" name="id" value={h.id} />
									<button class="danger-button" type="submit"><Trash2 size={13} /></button>
								</form>
							</div>
						</td>
					</tr>
				{/each}
			</tbody></table></div>
		{:else}
			<div class="empty-state"><strong>No holidays configured</strong>Add holidays or import a CSV list.</div>
		{/if}
	</section>
</div>
