<script lang="ts">
	import { BarChart3, Bell, Clock, History, Plus, Search, Settings2, Star } from '@lucide/svelte';
	import { recipientStatusLabel } from '../../../../lib/shared/assignment-utils';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const success = $derived(data.successMessage);
</script>

<svelte:head><title>Assignments | SVIT CAMPUS360</title><meta name="description" content="Department assignments with independent per-faculty tracking, monitoring and review." /></svelte:head>

<section class="page-heading">
	<div><p class="eyebrow">FACULTY WORK MONITORING</p><h1>Assignments</h1><p>Department assignments with independent per-faculty tracking, monitoring and review.</p></div>
	<div class="heading-actions">
		<a class="secondary-button" href="/hod/assignments/monitor"><BarChart3 size={15} /> Monitor</a>
		<a class="secondary-button" href="/hod/assignments/review"><Star size={15} /> Review queue</a>
		<a class="secondary-button" href="/hod/assignments/overdue"><Clock size={15} /> Overdue</a>
		<a class="secondary-button" href="/hod/assignments/history"><History size={15} /> History</a>
		<a class="secondary-button" href="/hod/assignments/settings"><Settings2 size={15} /> Settings</a>
		<a class="primary-button" href="/hod/assignments/new"><Plus size={15} /> New assignment</a>
	</div>
</section>

{#if form?.error}<div class="alert error-banner" role="alert">{form.error}</div>{/if}
{#if success}<div class="success error-banner" role="status">{success}</div>{/if}

<section class="stats-grid" aria-label="Assignment statistics">
	<div class="stat-card"><div class="stat-label">Total recipients</div><div class="stat-value">{data.stats.total}</div></div>
	<div class="stat-card"><div class="stat-label">Submitted</div><div class="stat-value">{data.stats.submitted}</div></div>
	<div class="stat-card"><div class="stat-label">Pending</div><div class="stat-value">{data.stats.pending}</div></div>
	<div class="stat-card"><div class="stat-label">Overdue</div><div class="stat-value" style="color:#b3261e">{data.stats.overdue}</div></div>
	<div class="stat-card"><div class="stat-label">Late submitted</div><div class="stat-value">{data.stats.lateSubmitted}</div></div>
	<div class="stat-card"><div class="stat-label">Returned for revision</div><div class="stat-value">{data.stats.returned}</div></div>
	<div class="stat-card"><div class="stat-label">Approved</div><div class="stat-value">{data.stats.approved}</div></div>
	<div class="stat-card"><div class="stat-label">Completion %</div><div class="stat-value">{data.stats.completionPercentage}%</div><p class="muted" style="font-size:10px">Approved ÷ eligible recipients (excluding cancelled).</p></div>
</section>

<section class="panel college-directory">
	<header class="panel-header"><div><h2>Assignments</h2><p>{data.total} assignment(s). Each faculty recipient is tracked independently inside the assignment.</p></div></header>
	<form class="filter-toolbar" method="GET" action="/hod/assignments">
		<label class="search-field"><Search size={15} /><input name="q" value={data.filters.q} placeholder="Search title or assignment number…" /></label>
		<label class="filter-field"><select name="status" value={data.filters.status}><option value="all">All lifecycle states</option><option value="draft">Draft</option><option value="published">Published</option><option value="cancelled">Cancelled</option></select></label>
		<label class="filter-field"><select name="categoryId" value={data.filters.categoryId ?? ''}><option value="">All categories</option>{#each data.categories as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
		<label class="filter-field"><select name="priorityId" value={data.filters.priorityId ?? ''}><option value="">All priorities</option>{#each data.priorities as p (p.id)}<option value={p.id}>{p.name}</option>{/each}</select></label>
		<button class="secondary-button filter-submit" type="submit">Apply filters</button>
		<a class="secondary-button filter-submit" href="/api/assignments/export.csv?report=register">Export CSV</a>
		<a class="secondary-button filter-submit" href="/api/assignments/export.xls?report=register">Export Excel</a>
		<a class="secondary-button filter-submit" href="/api/assignments/export.pdf?report=register">Export PDF</a>
	</form>
	{#if data.rows.length}
		<div class="table-wrap"><table class="manager-table"><thead><tr><th>Assignment</th><th>Category</th><th>Type</th><th>Priority</th><th>Due</th><th>Recipients</th><th>Submitted</th><th>Overdue</th><th>Approved</th><th>Status</th><th>Action</th></tr></thead><tbody>
			{#each data.rows as row (row.id)}
				<tr>
					<td style="white-space:normal;min-width:200px"><a class="text-link" style="margin:0" href="/hod/assignments/{row.id}"><strong>{row.title}</strong></a><small class="cell-subtitle">{row.assignment_number}</small></td>
					<td>{row.category?.name ?? '—'}</td><td>{row.assignment_type}</td><td>{row.priority?.name ?? '—'}</td>
					<td>{new Date(row.due_at).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' })}</td>
					<td>{row.recipient_count}</td><td>{row.submitted_count}</td><td>{row.overdue_count}</td><td>{row.approved_count}</td>
					<td><span class="status-pill {row.status === 'published' ? 'active' : row.status === 'cancelled' ? 'danger' : 'inactive'}">{recipientStatusLabel(row.status)}</span></td>
					<td><div class="table-actions"><a class="secondary-button" href="/hod/assignments/{row.id}">View</a>{#if row.status === 'draft'}<a class="secondary-button" href="/hod/assignments/{row.id}/edit">Edit draft</a>{/if}</div></td>
				</tr>
			{/each}
		</tbody></table></div>
	{:else}
		<div class="empty-state"><strong>No assignments found</strong>Create your first assignment to start monitoring faculty work.</div>
	{/if}
	{#if data.total > data.pageSize}
		<div class="pagination"><span>Page {data.page}</span><div>{#if data.page > 1}<a href="/hod/assignments?page={data.page - 1}">Previous</a>{/if}{#if data.page * data.pageSize < data.total}<a href="/hod/assignments?page={data.page + 1}">Next</a>{/if}</div></div>
	{/if}
</section>
