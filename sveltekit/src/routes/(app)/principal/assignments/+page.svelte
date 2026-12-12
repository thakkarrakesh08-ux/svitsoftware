<script lang="ts">
	import { BarChart3, Clock, Plus, Settings2 } from '@lucide/svelte';
	import { recipientStatusLabel } from '../../../../lib/shared/assignment-utils';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
</script>

<svelte:head><title>College assignments | SVIT CAMPUS360</title><meta name="description" content="College-wide assignment monitoring by department, HOD and faculty." /></svelte:head>

<section class="page-heading">
	<div><p class="eyebrow">PRINCIPAL</p><h1>College assignments</h1><p>Department, HOD and faculty completion across your college only. Overdue is calculated server-side from due dates.</p></div>
	<div class="heading-actions">
		<a class="secondary-button" href="/principal/assignments/monitor"><BarChart3 size={15} /> Monitor</a>
		<a class="secondary-button" href="/principal/assignments/settings"><Settings2 size={15} /> Settings</a>
		<a class="primary-button" href="/principal/assignments/new"><Plus size={15} /> New assignment</a>
	</div>
</section>

<section class="stats-grid">
	<div class="stat-card"><div class="stat-label">Total recipient assignments</div><div class="stat-value">{data.stats.total}</div></div>
	<div class="stat-card"><div class="stat-label">Submitted</div><div class="stat-value">{data.stats.submitted}</div></div>
	<div class="stat-card"><div class="stat-label">Pending</div><div class="stat-value">{data.stats.pending}</div></div>
	<div class="stat-card"><div class="stat-label">Not submitted</div><div class="stat-value">{data.stats.notSubmitted}</div></div>
	<div class="stat-card"><div class="stat-label">Overdue</div><div class="stat-value" style="color:#b3261e">{data.stats.overdue}</div></div>
	<div class="stat-card"><div class="stat-label">Late submitted</div><div class="stat-value">{data.stats.lateSubmitted}</div></div>
	<div class="stat-card"><div class="stat-label">Approved</div><div class="stat-value">{data.stats.approved}</div></div>
	<div class="stat-card"><div class="stat-label">Returned for revision</div><div class="stat-value">{data.stats.returned}</div></div>
</section>

<div class="content-grid">
	<section class="panel">
		<header class="panel-header"><div><h2>Department-wise completion</h2><p>Comparison between departments in your college.</p></div></header>
		<div class="table-wrap"><table class="manager-table"><thead><tr><th>Department</th><th>Recipients</th><th>Approved</th><th>Pending</th><th>Overdue</th><th>Completion %</th></tr></thead><tbody>
			{#each data.deptReport as row (row.name)}<tr><td><strong>{row.name}</strong></td><td>{row.total}</td><td>{row.approved}</td><td>{row.pending}</td><td>{row.overdue}</td><td>{row.completion}%</td></tr>{:else}<tr><td colspan="6">No records yet.</td></tr>{/each}
		</tbody></table></div>
	</section>
	<section class="panel">
		<header class="panel-header"><div><h2>Faculty with most overdue work</h2><p><Clock size={14} /> Act on overdue rows from the monitor.</p></div></header>
		<div class="panel-body">
			{#each data.overdueByFaculty as row (row.name)}<div class="summary-row"><span>{row.name}</span><strong>{row.total} overdue</strong></div>{:else}<p class="muted">No overdue assignments.</p>{/each}
		</div>
	</section>
</div>

<section class="panel" style="margin-top:16px">
	<header class="panel-header"><div><h2>HOD-wise completion</h2><p>Workload and completion grouped by the HOD of each recipient's department (resolved server-side from active HOD role assignments).</p></div></header>
	<div class="table-wrap"><table class="manager-table"><thead><tr><th>HOD</th><th>Recipients</th><th>Approved</th><th>Pending</th><th>Overdue</th><th>Completion %</th></tr></thead><tbody>
		{#each data.hodReport as row (row.name)}<tr><td><strong>{row.name}</strong></td><td>{row.total}</td><td>{row.approved}</td><td>{row.pending}</td><td>{row.overdue}</td><td>{row.completion}%</td></tr>{:else}<tr><td colspan="6">No records yet.</td></tr>{/each}
	</tbody></table></div>
</section>

<section class="panel" style="margin-top:16px">
	<header class="panel-header"><div><h2>Recent recipient records</h2><p>Open an assignment to review escalations and submissions.</p></div></header>
	<div class="table-wrap"><table class="manager-table"><thead><tr><th>Assignment</th><th>Faculty</th><th>Status</th><th>Due</th><th>Action</th></tr></thead><tbody>
		{#each data.rows.slice(0, 50) as row (row.id)}<tr><td><a class="text-link" style="margin:0" href={`/principal/assignments/${row.assignment_id}`}>{row.title}</a></td><td>{row.faculty_name}</td><td><span class="status-pill">{recipientStatusLabel(row.effective_status)}</span></td><td>{new Date(row.due_at).toLocaleDateString('en')}</td><td><a class="secondary-button" href={`/principal/assignments/${row.assignment_id}`}>View</a></td></tr>{:else}<tr><td colspan="5">No assignments yet.</td></tr>{/each}
	</tbody></table></div>
</section>
