<script lang="ts">
	import { Pencil, Save } from '@lucide/svelte';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
	const s = $derived(data.effective as any);
	const collegeName = (id: string | null) => (id ? data.colleges.find((c: any) => c.id === id)?.college_name ?? 'College' : 'University-wide (default)');
</script>

<svelte:head><title>Leave settings | SVIT CAMPUS360</title><meta name="description" content="University and per-college leave settings — numbering, counting rules, sessions and uploads." /></svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">UNIVERSITY ADMIN · SETTINGS</p>
		<h1>Leave settings</h1>
		<p>University defaults with optional per-college overrides. College settings always win for that college's faculty.</p>
	</div>
</section>

{#if (form as any)?.error}<div class="alert error-banner" role="alert">{(form as any).error}</div>{/if}
{#if (form as any)?.success}<div class="success error-banner" role="status">Settings saved.</div>{/if}

<section class="panel no-print" style="margin-bottom:16px">
	<form class="filter-toolbar" method="GET" action="/admin/leave/settings" style="border:0">
		<label class="filter-field"><span>Editing scope:</span>
			<select name="college" value={data.selectedCollegeId ?? ''} onchange={(e) => e.currentTarget.form?.requestSubmit()}>
				<option value="">University-wide (default)</option>
				{#each data.colleges as c (c.id)}<option value={c.id}>{c.college_name}</option>{/each}
			</select>
		</label>
	</form>
</section>

<div class="content-grid">
	<section class="panel" style="align-self:start">
		<header class="panel-header"><div><h2>{collegeName(data.selectedCollegeId)}</h2><p>Numbering tokens: {'{YYYY}'} {'{MM}'} {'{COLLEGE}'} {'{SEQ5}'}</p></div></header>
		<form method="POST" action="?/settings" class="form-stack">
			<input type="hidden" name="college_id" value={data.selectedCollegeId ?? ''} />
			<div class="fields-grid">
				<label class="form-field span-two"><span>Numbering format</span><input name="numbering_format" value={s.numbering_format ?? 'LV-{YYYY}-{SEQ5}'} /></label>
				<label class="form-field"><span>Leave year type</span>
					<select name="leave_year_type">
						{#each [['calendar', 'Calendar (Jan–Dec)'], ['financial', 'Financial (Apr–Mar)'], ['academic', 'Academic']] as [v, l] (v)}<option value={v} selected={(s.leave_year_type ?? 'calendar') === v}>{l}</option>{/each}
					</select>
				</label>
				<label class="form-field"><span>Leave year start month (1–12)</span><input type="number" name="leave_year_start_month" min="1" max="12" step="1" value={s.leave_year_start_month ?? 1} /></label>
				<label class="form-field"><span>First half name</span><input name="first_half_name" value={s.first_half_name ?? 'First Half'} /></label>
				<label class="form-field"><span>Second half name</span><input name="second_half_name" value={s.second_half_name ?? 'Second Half'} /></label>
				<label class="form-field"><span>Max upload size (bytes)</span><input type="number" name="max_file_size_bytes" step="1024" min="1024" value={s.max_file_size_bytes ?? 10485760} /></label>
				<label class="checkbox-field"><input type="checkbox" name="allow_half_day" checked={s.allow_half_day !== false} /> Allow half-day leave</label>
				<label class="checkbox-field"><input type="checkbox" name="count_holidays_as_leave" checked={s.count_holidays_as_leave ?? false} /> Count holidays as leave</label>
				<label class="checkbox-field"><input type="checkbox" name="count_weekly_off_as_leave" checked={s.count_weekly_off_as_leave ?? false} /> Count weekly offs as leave</label>
				<label class="checkbox-field"><input type="checkbox" name="allow_overlap_pending" checked={s.allow_overlap_pending ?? false} /> Allow overlap with pending leave</label>
				<label class="checkbox-field"><input type="checkbox" name="pending_reservation_enabled" checked={s.pending_reservation_enabled !== false} /> Reserve balance for pending leave</label>
				<label class="checkbox-field"><input type="checkbox" name="cancellation_requires_approval" checked={s.cancellation_requires_approval !== false} /> Approved-leave cancellation needs approval</label>
			</div>
			<button class="primary-button" type="submit"><Save size={14} /> Save settings</button>
		</form>
	</section>

	<section class="panel" style="align-self:start">
		<header class="panel-header"><div><h2>Saved scopes</h2><p>University defaults plus college overrides.</p></div></header>
		{#if data.rows.length}
			<div class="table-wrap"><table class="manager-table"><thead><tr><th>Scope</th><th>Numbering</th><th>Year</th><th>Sessions</th><th>Action</th></tr></thead><tbody>
				{#each data.rows as r (r.id)}
					<tr>
						<td><strong>{collegeName(r.college_id)}</strong></td>
						<td>{r.numbering_format}</td>
						<td>{r.leave_year_type} (from month {r.leave_year_start_month})</td>
						<td>{r.first_half_name} / {r.second_half_name}<small class="cell-subtitle">holidays counted: {r.count_holidays_as_leave ? 'yes' : 'no'} · weekly off: {r.count_weekly_off_as_leave ? 'yes' : 'no'}</small></td>
						<td><a class="secondary-button" href={`/admin/leave/settings?college=${r.college_id ?? ''}`}><Pencil size={13} /> Edit</a></td>
					</tr>
				{/each}
			</tbody></table></div>
		{:else}
			<div class="empty-state"><strong>No settings rows</strong>Defaults apply until you save settings here.</div>
		{/if}
	</section>
</div>
