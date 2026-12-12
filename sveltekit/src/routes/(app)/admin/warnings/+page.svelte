<script lang="ts">
	import { AlertTriangle, CheckCheck, Plus, Search, Trash2 } from '@lucide/svelte';
	import { page } from '$app/state';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let successMessage = $derived(page.url.searchParams.get('success'));
	let selectedSubject = $state('');

	function successText(value: string | null) {
		switch (value) {
			case 'issued': return 'Warning issued.';
			case 'updated': return 'Warning updated.';
			case 'deleted': return 'Warning deleted.';
			default: return '';
		}
	}

	function onSubjectChange(event: Event) {
		const select = event.currentTarget as HTMLSelectElement;
		const option = select.selectedOptions[0];
		selectedSubject = option?.dataset.name ?? '';
	}
</script>

<svelte:head>
	<title>Warnings | SVIT CAMPUS360</title>
	<meta name="description" content="Issue and track warnings for students and staff." />
</svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">DISCIPLINE</p>
		<h1>Warnings</h1>
		<p>Issue warnings to students, faculty or users and track acknowledgement and resolution.</p>
	</div>
</section>

{#if form?.error}<div class="alert error-banner" role="alert">{form.error}</div>{/if}
{#if successMessage}<div class="success error-banner" role="status">{successText(successMessage)}</div>{/if}

<section class="panel" style="margin-bottom:16px">
	<header class="panel-header">
		<div><h2>Issue a warning</h2><p>Pick the person, then describe the issue. They can respond before the respond-by date.</p></div>
		<AlertTriangle size={18} />
	</header>
	<form method="POST" action="?/create" class="form-stack" style="padding:0 19px 19px">
		<div class="fields-grid">
			<label class="form-field"><span>Subject (student / faculty / user)</span>
				<select name="subject_id" required onchange={onSubjectChange}>
					<option value="">Select person…</option>
					{#each data.subjects as subject (subject.type + ':' + subject.id)}
						<option value={`${subject.type}:${subject.id}`} data-name={subject.label.split(' (')[0]}>{subject.type}: {subject.label}</option>
					{/each}
				</select>
			</label>
			<input type="hidden" name="subject_name" value={selectedSubject} />
			<label class="form-field"><span>Subject name (shown on the warning)</span><input name="subject_name_display" value={selectedSubject} readonly placeholder="Auto-filled from selection" /></label>
			<label class="form-field"><span>College</span>
				<select name="college_id"><option value="">University-wide</option>{#each data.colleges as college (college.id)}<option value={college.id}>{college.college_name}</option>{/each}</select>
			</label>
			<label class="form-field"><span>Category</span><input name="category" placeholder="Attendance / Discipline / Performance" value="general" /></label>
			<label class="form-field"><span>Severity</span>
				<select name="severity"><option value="low">Low</option><option value="medium" selected>Medium</option><option value="high">High</option><option value="critical">Critical</option></select>
			</label>
			<label class="form-field"><span>Respond by</span><input type="date" name="respond_by" /></label>
			<label class="form-field span-two"><span>Title <b>*</b></span><input name="title" required maxlength="200" placeholder="e.g. Repeated absence without intimation" /></label>
			<label class="form-field span-two"><span>Reason <b>*</b></span><textarea name="reason" required rows="3" placeholder="What happened and what is expected next?"></textarea></label>
		</div>
		<button class="primary-button" type="submit" style="justify-self:start"><Plus size={15} /> Issue warning</button>
	</form>
	<p class="form-hint" style="padding:0 19px 14px">Pick a person from the list — the subject name on the warning is taken from that selection.</p>
</section>

<section class="panel college-directory">
	<header class="panel-header"><div><h2>Warning register</h2><p>{data.total} warning(s) in this university.</p></div></header>
	<form class="filter-toolbar" method="GET" action="/admin/warnings">
		<label class="search-field"><Search size={16} /><input name="q" value={data.filters.q} placeholder="Search subject, title or reason" /></label>
		<label class="filter-field">
			<select name="status" value={data.filters.status}>
				<option value="all">All statuses</option>
				{#each data.statuses as status (status)}<option value={status}>{status}</option>{/each}
			</select>
		</label>
		<button class="secondary-button filter-submit" type="submit">Apply filters</button>
	</form>

	{#if data.rows.length}
		<div class="table-wrap"><table class="manager-table"><thead><tr><th>Subject</th><th>Warning</th><th>Severity</th><th>Status</th><th>Issued</th><th>Actions</th></tr></thead><tbody>
			{#each data.rows as warning (warning.id)}
				<tr>
					<td><strong>{warning.subject_name}</strong><small class="cell-subtitle">{warning.subject_type} · {warning.category}</small></td>
					<td style="white-space:normal;min-width:240px"><strong>{warning.title}</strong><small class="cell-subtitle">{warning.reason}</small>{#if warning.resolution_note}<small class="cell-subtitle">Resolution: {warning.resolution_note}</small>{/if}</td>
					<td><span class="status-pill" class:active={warning.severity === 'low'} class:inactive={warning.severity === 'high' || warning.severity === 'critical'}>{warning.severity}</span></td>
					<td><span class="status-pill" class:active={warning.status === 'resolved'} class:inactive={warning.status === 'issued'}>{warning.status}</span>{#if warning.respond_by}<small class="cell-subtitle">Respond by {warning.respond_by}</small>{/if}</td>
					<td>{new Date(warning.issued_at).toLocaleDateString('en', { dateStyle: 'medium' })}</td>
					<td>
						<div class="table-actions" style="flex-wrap:wrap">
							{#if warning.status === 'issued'}
								<form method="POST" action="?/setStatus"><input type="hidden" name="id" value={warning.id} /><input type="hidden" name="status" value="acknowledged" /><button class="secondary-button" type="submit" style="min-height:30px"><CheckCheck size={13} /> Acknowledge</button></form>
							{/if}
							{#if warning.status !== 'resolved'}
								<form method="POST" action="?/setStatus" style="display:flex;gap:5px"><input type="hidden" name="id" value={warning.id} /><input type="hidden" name="status" value="resolved" /><input name="resolution_note" placeholder="Resolution note" style="min-height:30px;border:1px solid #dfe5ee;border-radius:7px;padding:0 8px;width:130px" /><button class="secondary-button" type="submit" style="min-height:30px">Resolve</button></form>
							{/if}
							<form method="POST" action="?/remove" onsubmit={(e) => { if (!window.confirm('Delete this warning?')) e.preventDefault(); }}><input type="hidden" name="id" value={warning.id} /><button class="icon-button" type="submit" title="Delete warning"><Trash2 size={15} /></button></form>
						</div>
					</td>
				</tr>
			{/each}
		</tbody></table></div>
	{:else}
		<div class="empty-state"><strong>No warnings found</strong>Issue the first warning above, or adjust the filters.</div>
	{/if}
</section>
