<script lang="ts">
	let { data, form }: { data: any; form: any } = $props();
	const isAdmin = data.role === 'university_admin';
	const settingDefs: Array<{ key: string; label: string; hint: string; kind: 'text' | 'number' | 'json' }> = [
		{ key: 'timezone', label: 'Timezone', hint: 'IANA name, e.g. Asia/Kolkata', kind: 'text' },
		{ key: 'week_start_day', label: 'Week start day (0=Sun)', hint: '0–6', kind: 'number' },
		{ key: 'weekly_off_days', label: 'Weekly off days', hint: 'JSON array, e.g. [0,6]', kind: 'json' },
		{ key: 'default_working_days', label: 'Default working days', hint: 'JSON array', kind: 'json' },
		{ key: 'approval_workflow', label: 'Approval workflow', hint: '{"hod":"principal"} — creator role → approver role', kind: 'json' },
		{ key: 'personal_reminders_enabled', label: 'Personal reminders enabled', hint: 'true / false', kind: 'text' },
		{ key: 'external_providers', label: 'External providers configured?', hint: '{"email":false,"sms":false,"push":false} — set true only when a real provider is connected (Phase 16)', kind: 'json' },
		{ key: 'max_reminder_retries', label: 'Max reminder retries', hint: 'Failed deliveries stop after this many attempts', kind: 'number' },
		{ key: 'recurrence_max_occurrences', label: 'Recurrence max occurrences', hint: 'Expansion/scheduling cap', kind: 'number' },
		{ key: 'recurrence_window_days', label: 'Recurrence window (days)', hint: '', kind: 'number' },
		{ key: 'event_priorities', label: 'Event priorities', hint: 'JSON array of labels', kind: 'json' },
		{ key: 'reminder_channels', label: 'Reminder channels', hint: 'JSON array', kind: 'json' },
		{ key: 'calendar_formats', label: 'Calendar formats', hint: 'JSON array', kind: 'json' }
	];
	function settingText(key: string): string {
		const v = data.settings[key];
		return typeof v === 'string' ? v : JSON.stringify(v ?? '');
	}
</script>

{#if form?.error}<div class="alert error">{form.error}</div>{/if}
{#if data.successMessage}<div class="alert success">Done: {data.successMessage.replaceAll('-', ' ')}</div>{/if}

<header class="page-head">
	<div>
		<p class="eyebrow">Academic Calendar</p>
		<h1>Settings &amp; Categories</h1>
		<p class="muted">Dynamic configuration for categories, colours, approval workflow, channels and reminder behaviour.</p>
	</div>
</header>

<section class="panel">
	<header class="panel-header"><div><h2>Event categories</h2><p>University defaults are seeded automatically. College categories override university ones with the same code.</p></div></header>
	<div class="panel-body">
		<table class="data-table">
			<thead><tr><th>Colour</th><th>Name</th><th>Code</th><th>Type</th><th>Scope</th><th>Active</th><th></th></tr></thead>
			<tbody>
				{#each data.allCategories as c (c.id)}
					<tr>
						<td><span class="color-swatch" style="background:{c.color_code}"></span></td>
						<td>{c.category_name}</td><td class="code-text">{c.category_code}</td><td>{c.category_type}</td>
						<td>{c.college_id ? 'College' : 'University'}{#if c.is_system_default} · system{/if}</td>
						<td>{c.is_active ? 'Yes' : 'No'}</td>
						<td>
							<form method="POST" action="?/upsertCategory" class="inline-form">
								<input type="hidden" name="id" value={c.id} />
								<input type="hidden" name="category_name" value={c.category_name} />
								<input type="hidden" name="category_code" value={c.category_code} />
								<input type="hidden" name="category_type" value={c.category_type} />
								<input type="hidden" name="color_code" value={c.color_code} />
								<input type="hidden" name="is_active" value={c.is_active ? 'off' : 'on'} />
								<button class="button secondary small" type="submit">{c.is_active ? 'Deactivate' : 'Activate'}</button>
							</form>
						</td>
					</tr>
				{:else}
					<tr><td colspan="7" class="muted">No categories yet — apply migration 202612120026 to seed defaults.</td></tr>
				{/each}
			</tbody>
		</table>

		<form method="POST" action="?/upsertCategory" class="stack-form">
			<h3>Add category</h3>
			<div class="form-section-grid">
				<label class="form-field"><span>Name *</span><input name="category_name" required /></label>
				<label class="form-field"><span>Code *</span><input name="category_code" required placeholder="MY_CODE" /></label>
				<label class="form-field"><span>Type</span>
					<select name="category_type"><option>academic</option><option>administrative</option><option>general</option></select>
				</label>
				<label class="form-field"><span>Colour</span><input type="color" name="color_code" value="#2563eb" /></label>
				{#if isAdmin}
					<label class="form-field"><span>College (blank = university-wide)</span>
						<select name="college_id"><option value="">University-wide</option>
							{#each data.options.colleges as cl (cl.id)}<option value={cl.id}>{cl.college_name}</option>{/each}
						</select>
					</label>
				{/if}
				<label class="checkbox-field"><input type="checkbox" name="is_active" checked /> Active</label>
			</div>
			<button class="button primary" type="submit">Add category</button>
		</form>
	</div>
</section>

<section class="panel">
	<header class="panel-header"><div><h2>Calendar settings</h2><p>{isAdmin ? 'University-wide settings; college rows override them.' : 'Your college settings (university admin controls university defaults).'}</p></div></header>
	<div class="panel-body">
		{#each settingDefs as def (def.key)}
			<form method="POST" action="?/upsertSetting" class="setting-row">
				<input type="hidden" name="setting_key" value={def.key} />
				{#if isAdmin}
					<label class="form-field"><span>College override</span>
						<select name="college_id"><option value="">University default</option>
							{#each data.options.colleges as cl (cl.id)}<option value={cl.id}>{cl.college_name}</option>{/each}
						</select>
					</label>
				{:else}
					<input type="hidden" name="college_id" value={data.collegeId ?? ''} />
				{/if}
				<label class="form-field grow">
					<span>{def.label} <code>{def.key}</code></span>
					<input name="setting_value" value={settingText(def.key)} />
					<small class="form-hint">{def.hint}</small>
				</label>
				<button class="button secondary small" type="submit">Save</button>
			</form>
		{/each}
	</div>
</section>

<style>
	.stack-form { display: grid; gap: 10px; margin-top: 18px; }
	.setting-row { display: flex; gap: 10px; align-items: end; border-bottom: 1px solid #e5eaf2; padding: 10px 0; flex-wrap: wrap; }
	.setting-row .grow { flex: 1; min-width: 260px; }
	.color-swatch { display: inline-block; width: 18px; height: 18px; border-radius: 5px; border: 1px solid #cbd5e1; }
</style>
