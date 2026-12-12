<script lang="ts">
	import { Search } from '@lucide/svelte';
	import { formatAssignmentDateTime, formatRemainingTime, recipientStatusLabel, recipientStatusTone } from '../../../../lib/shared/assignment-utils';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
	const successText: Record<string, string> = {
		acknowledged: 'Assignment acknowledged.',
		started: 'Work started.',
		progress_saved: 'Progress saved.',
		submitted: 'Work submitted successfully.',
		draft_saved: 'Draft submission saved.',
		comment_added: 'Comment added.'
	};
</script>

<svelte:head><title>My assignments | SVIT CAMPUS360</title><meta name="description" content="Assignments assigned to you, with acknowledgement, progress and submission tracking." /></svelte:head>

<section class="page-heading"><div><p class="eyebrow">MY WORK</p><h1>My assignments</h1><p>Only assignments assigned to you are shown here. Other faculty members' work is never visible.</p></div></section>

{#if data.successMessage}<div class="success error-banner" role="status">{successText[data.successMessage] ?? data.successMessage}</div>{/if}

<section class="stats-grid">
	<div class="stat-card"><div class="stat-label">Total assigned</div><div class="stat-value">{data.counts.total}</div></div>
	<div class="stat-card"><div class="stat-label">New</div><div class="stat-value">{data.counts.newAssignments}</div></div>
	<div class="stat-card"><div class="stat-label">Awaiting acknowledgement</div><div class="stat-value">{data.counts.awaitingAcknowledgement}</div></div>
	<div class="stat-card"><div class="stat-label">In progress</div><div class="stat-value">{data.stats.inProgress}</div></div>
	<div class="stat-card"><div class="stat-label">Pending submission</div><div class="stat-value">{data.stats.pending}</div></div>
	<div class="stat-card"><div class="stat-label">Submitted</div><div class="stat-value">{data.stats.submitted}</div></div>
	<div class="stat-card"><div class="stat-label">Late submitted</div><div class="stat-value">{data.stats.lateSubmitted}</div></div>
	<div class="stat-card"><div class="stat-label">Returned for revision</div><div class="stat-value">{data.stats.returned}</div></div>
	<div class="stat-card"><div class="stat-label">Approved</div><div class="stat-value">{data.stats.approved}</div></div>
	<div class="stat-card"><div class="stat-label">Overdue</div><div class="stat-value" style="color:#b3261e">{data.stats.overdue}</div></div>
</section>

<section class="panel college-directory">
	<form class="filter-toolbar" method="GET" action="/faculty/assignments">
		<label class="search-field"><Search size={15} /><input name="q" value={data.filters.q} placeholder="Search title or number…" /></label>
		<label class="filter-field"><select name="status" value={data.filters.status}><option value="all">All statuses</option>{#each data.statuses as s (s.code)}<option value={s.code}>{s.name}</option>{/each}</select></label>
		<label class="filter-field"><select name="categoryId" value={data.filters.categoryId ?? ''}><option value="">All categories</option>{#each data.categories as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
		<label class="filter-field"><select name="priorityId" value={data.filters.priorityId ?? ''}><option value="">All priorities</option>{#each data.priorities as p (p.id)}<option value={p.id}>{p.name}</option>{/each}</select></label>
		<label class="filter-field"><input type="date" name="from" value={data.filters.from} /></label>
		<label class="filter-field"><input type="date" name="to" value={data.filters.to} /></label>
		<button class="secondary-button filter-submit" type="submit">Apply</button>
	</form>
	{#if data.rows.length}
		<div class="table-wrap"><table class="manager-table"><thead><tr><th>Assignment</th><th>Priority</th><th>Due</th><th>Remaining</th><th>Progress</th><th>Status</th><th>Action</th></tr></thead><tbody>
			{#each data.rows as row (row.id)}
				<tr>
					<td style="white-space:normal;min-width:200px"><a class="text-link" style="margin:0" href={`/faculty/assignments/${row.assignment_id}`}><strong>{row.assignment?.title}</strong></a><small class="cell-subtitle">{row.assignment?.assignment_number} · {row.assignment?.category?.name ?? ''}</small></td>
					<td>{row.assignment?.priority?.name ?? '—'}</td>
					<td>{formatAssignmentDateTime(row.current_due_at)}</td>
					<td>{formatRemainingTime(row.current_due_at)}</td>
					<td><span class="progress-cell"><span class="progress-track"><span class="progress-bar" style="width:{row.progress_percentage}%"></span></span>{row.progress_percentage}%</span></td>
					<td><span class="status-pill {recipientStatusTone(row.effective_status)}">{recipientStatusLabel(row.effective_status)}</span></td>
					<td><a class="secondary-button" href={`/faculty/assignments/${row.assignment_id}`}>Open</a></td>
				</tr>
			{/each}
		</tbody></table></div>
	{:else}
		<div class="empty-state"><strong>No assignments assigned to you</strong>New assignments from your HOD or Principal will appear here.</div>
	{/if}
</section>
