<script lang="ts">
	import { ClipboardList, Pencil, Plus, Search, Trash2 } from '@lucide/svelte';
	import { page } from '$app/state';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let successMessage = $derived(page.url.searchParams.get('success'));
	let editing = $derived(data.editing);

	function successText(value: string | null) {
		switch (value) {
			case 'created': return 'Assignment created.';
			case 'updated': return 'Assignment updated.';
			case 'deleted': return 'Assignment deleted.';
			default: return '';
		}
	}

	function localInputValue(iso: string) {
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return '';
		const pad = (n: number) => String(n).padStart(2, '0');
		return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
	}
</script>

<svelte:head>
	<title>Assignments | SVIT CAMPUS360</title>
	<meta name="description" content="Class assignments issued by faculty." />
</svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">COURSEWORK</p>
		<h1>Assignments</h1>
		<p>Class assignments and due dates within {data.university.name}. Student submissions are handled in the student portal.</p>
	</div>
</section>

{#if form?.error}<div class="alert error-banner" role="alert">{form.error}</div>{/if}
{#if successMessage}<div class="success error-banner" role="status">{successText(successMessage)}</div>{/if}

<section class="panel" style="margin-bottom:16px">
	<header class="panel-header">
		<div><h2>Faculty work assignments (Phase 11)</h2><p>University-wide assignment management and faculty work monitoring — separate from class assignments below.</p></div>
		<div class="heading-actions">
			<a class="secondary-button" href="/admin/assignments/reports">Reports</a>
			<a class="secondary-button" href="/admin/assignments/settings">Settings</a>
			<a class="secondary-button" href="/admin/assignments/categories">Categories</a>
		</div>
	</header>
	{#if data.facultyWork}
		<div class="panel-body">
			<section class="stats-grid" style="margin-bottom:12px">
				<div class="stat-card"><div class="stat-label">Total recipients</div><div class="stat-value">{data.facultyWork.stats.total}</div></div>
				<div class="stat-card"><div class="stat-label">Submitted</div><div class="stat-value">{data.facultyWork.stats.submitted}</div></div>
				<div class="stat-card"><div class="stat-label">Pending</div><div class="stat-value">{data.facultyWork.stats.pending}</div></div>
				<div class="stat-card"><div class="stat-label">Overdue</div><div class="stat-value" style="color:#b3261e">{data.facultyWork.stats.overdue}</div></div>
				<div class="stat-card"><div class="stat-label">Late submitted</div><div class="stat-value">{data.facultyWork.stats.lateSubmitted}</div></div>
				<div class="stat-card"><div class="stat-label">Approved</div><div class="stat-value">{data.facultyWork.stats.approved}</div></div>
				<div class="stat-card"><div class="stat-label">Returned</div><div class="stat-value">{data.facultyWork.stats.returned}</div></div>
				<div class="stat-card"><div class="stat-label">Completion %</div><div class="stat-value">{data.facultyWork.stats.completionPercentage}%</div></div>
			</section>
			{#if data.facultyWork.recent.length}
				<div class="table-wrap"><table class="manager-table"><thead><tr><th>Assignment</th><th>Type</th><th>Due</th><th>Recipients</th><th>Overdue</th><th>Approved</th><th>Status</th></tr></thead><tbody>
					{#each data.facultyWork.recent as row (row.id)}
						<tr><td><a class="text-link" style="margin:0" href={`/admin/assignments/${row.id}`}><strong>{row.title}</strong></a><small class="cell-subtitle">{row.assignment_number} · {row.college?.college_name ?? 'University'}</small></td><td>{row.assignment_type}</td><td>{new Date(row.due_at).toLocaleDateString('en')}</td><td>{row.recipient_count}</td><td>{row.overdue_count}</td><td>{row.approved_count}</td><td>{row.status}</td></tr>
					{/each}
				</tbody></table></div>
			{:else}
				<p class="muted">No faculty-work assignments yet. Principals and HODs create them from their portals; University Admin monitors them here and in Reports.</p>
			{/if}
		</div>
	{:else}
		<div class="panel-body"><p class="muted">{data.facultyWorkError || 'Faculty work assignments are unavailable until migration 202612100022 is applied.'}</p></div>
	{/if}
</section>

{#snippet assignmentForm(action: string, values: Record<string, string>, submitLabel: string, idValue?: string)}
	<form method="POST" action={action} class="form-stack" style="padding:0 19px 19px">
		{#if idValue}<input type="hidden" name="id" value={idValue} />{/if}
		<div class="fields-grid">
			<label class="form-field"><span>Class <b>*</b></span>
				<select name="class_id" required value={values.class_id ?? ''}>
					<option value="">Select class…</option>
					{#each data.options.classes as klass (klass.id)}
						<option value={klass.id}>{klass.name} · Sem {klass.semester} · Div {klass.division} ({data.options.departmentNames.get(klass.department_id) ?? ''})</option>
					{/each}
				</select>
			</label>
			<label class="form-field"><span>Subject <b>*</b></span>
				<select name="subject_id" required value={values.subject_id ?? ''}>
					<option value="">Select subject…</option>
					{#each data.options.subjects as subject (subject.id)}
						<option value={subject.id}>{subject.subject_code ?? subject.code} · {subject.subject_name ?? subject.name}</option>
					{/each}
				</select>
			</label>
			<label class="form-field"><span>Issued by (faculty) <b>*</b></span>
				<select name="faculty_id" required value={values.faculty_id ?? ''}>
					<option value="">Select faculty…</option>
					{#each data.options.faculty as faculty (faculty.profile_id)}
						<option value={faculty.profile_id}>{faculty.full_name} ({faculty.employee_number})</option>
					{/each}
				</select>
			</label>
			<label class="form-field"><span>Due date &amp; time <b>*</b></span><input type="datetime-local" name="due_at" required value={values.due_at ?? ''} /></label>
			<label class="form-field span-two"><span>Title <b>*</b></span><input name="title" required maxlength="200" value={values.title ?? ''} placeholder="Assignment title" /></label>
			<label class="form-field span-two"><span>Description</span><textarea name="description" rows="3" value={values.description ?? ''}></textarea></label>
		</div>
		<div style="display:flex;gap:9px">
			<button class="primary-button" type="submit"><Plus size={15} /> {submitLabel}</button>
			{#if idValue}<a class="secondary-button" href="/admin/assignments">Cancel edit</a>{/if}
		</div>
	</form>
{/snippet}

<section class="panel" style="margin-bottom:16px">
	<header class="panel-header">
		<div><h2>{editing ? 'Edit assignment' : 'New assignment'}</h2><p>The database only accepts assignments for a class/subject the faculty member actually teaches, or created by a department manager.</p></div>
		<ClipboardList size={18} />
	</header>
	{#if editing}
		{@render assignmentForm('?/update', { class_id: editing.class_id, subject_id: editing.subject_id, faculty_id: editing.faculty_id, title: editing.title, description: editing.description, due_at: localInputValue(editing.due_at) }, 'Save changes', editing.id)}
	{:else}
		{@render assignmentForm('?/create', {}, 'Create assignment')}
	{/if}
	{#if !data.options.faculty.length}
		<p class="form-hint" style="padding:0 19px 14px">No faculty login records found yet. Faculty must exist as login profiles with an employee number before assignments can be issued to them.</p>
	{/if}
</section>

<section class="panel college-directory">
	<header class="panel-header"><div><h2>Assignment register</h2><p>{data.total} assignment(s).</p></div></header>
	<form class="filter-toolbar" method="GET" action="/admin/assignments">
		<label class="search-field"><Search size={16} /><input name="q" value={data.filters.q} placeholder="Search title…" /></label>
		<label class="filter-field">
			<select name="class_id" value={data.filters.class_id}>
				<option value="">All classes</option>
				{#each data.options.classes as klass (klass.id)}<option value={klass.id}>{klass.name} · Sem {klass.semester} · Div {klass.division}</option>{/each}
			</select>
		</label>
		<button class="secondary-button filter-submit" type="submit">Apply filters</button>
	</form>

	{#if data.rows.length}
		<div class="table-wrap"><table class="manager-table"><thead><tr><th>Title</th><th>Class</th><th>Subject</th><th>Issued by</th><th>Due</th><th>Actions</th></tr></thead><tbody>
			{#each data.rows as assignment (assignment.id)}
				<tr>
					<td style="white-space:normal;min-width:200px"><strong>{assignment.title}</strong>{#if assignment.description}<small class="cell-subtitle">{assignment.description}</small>{/if}</td>
					<td>{assignment.class_label}</td>
					<td>{assignment.subject_label}</td>
					<td>{assignment.faculty_name}</td>
					<td>{new Date(assignment.due_at).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' })}</td>
					<td>
						<div class="table-actions">
							<a class="icon-button" href={`/admin/assignments?edit=${assignment.id}`} title="Edit"><Pencil size={15} /></a>
							<form method="POST" action="?/remove" onsubmit={(e) => { if (!window.confirm('Delete this assignment?')) e.preventDefault(); }}>
								<input type="hidden" name="id" value={assignment.id} />
								<button class="icon-button" type="submit" title="Delete"><Trash2 size={15} /></button>
							</form>
						</div>
					</td>
				</tr>
			{/each}
		</tbody></table></div>
	{:else}
		<div class="empty-state"><strong>No assignments found</strong>Create the first assignment above.</div>
	{/if}
</section>
