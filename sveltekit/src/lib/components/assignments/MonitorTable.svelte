<script lang="ts">
	import { Bell, Eye, Flag, Search } from '@lucide/svelte';
	import {
		formatAssignmentDateTime,
		recipientStatusLabel,
		recipientStatusTone
	} from '../../shared/assignment-utils';

	type Props = {
		data: any;
		basePath: string;
		detailBase: string;
		showSuggestions?: boolean;
		form?: any;
	};
	let { data, basePath, detailBase, showSuggestions = false, form }: Props = $props();
	const stats = $derived(data.stats);
	const success = $derived(data.successMessage);
</script>

{#if data.form?.error}<div class="alert error-banner" role="alert">{data.form.error}</div>{/if}
{#if success}<div class="success error-banner" role="status">{success}</div>{/if}

<section class="stats-grid" aria-label="Assignment monitoring statistics">
	<div class="stat-card"><div class="stat-label">Total assignments</div><div class="stat-value">{stats.total}</div></div>
	<div class="stat-card"><div class="stat-label">Assigned faculty</div><div class="stat-value">{stats.total}</div></div>
	<div class="stat-card"><div class="stat-label">Acknowledged / In progress</div><div class="stat-value">{stats.acknowledged} / {stats.inProgress}</div></div>
	<div class="stat-card"><div class="stat-label">Submitted</div><div class="stat-value">{stats.submitted}</div></div>
	<div class="stat-card"><div class="stat-label">Late submitted</div><div class="stat-value">{stats.lateSubmitted}</div></div>
	<div class="stat-card"><div class="stat-label">Pending</div><div class="stat-value">{stats.pending}</div></div>
	<div class="stat-card"><div class="stat-label">Not submitted</div><div class="stat-value">{stats.notSubmitted}</div></div>
	<div class="stat-card"><div class="stat-label">Overdue</div><div class="stat-value" style="color:#b3261e">{stats.overdue}</div></div>
	<div class="stat-card"><div class="stat-label">Returned for revision</div><div class="stat-value">{stats.returned}</div></div>
	<div class="stat-card"><div class="stat-label">Approved</div><div class="stat-value">{stats.approved}</div></div>
	<div class="stat-card"><div class="stat-label">Completion %</div><div class="stat-value">{stats.completionPercentage}%</div><p class="muted" style="font-size:10px">Approved ÷ eligible recipients (excluding cancelled).</p></div>
</section>

{#if showSuggestions}
	<form method="POST" action="?/suggestions" class="panel form-section no-print" style="margin-bottom:16px">
		<div class="inline-form">
			<strong style="font-size:11px">Warning suggestions (Phase 10)</strong>
			<span class="muted" style="font-size:11px">Generates reviewable suggestions from verified overdue/late records only — it never issues a warning automatically.</span>
			<label class="form-field"><span>Minimum overdue/late count</span><input type="number" name="min_count" value="2" min="1" max="50" style="width:80px" /></label>
			<button class="secondary-button" type="submit">Generate suggestions</button>
		</div>
	</form>
{/if}

<section class="panel college-directory">
	<header class="panel-header"><div><h2>Faculty-wise assignment monitoring</h2><p>{data.rows.length} recipient record(s). Completion = approved ÷ eligible (excluding cancelled).</p></div></header>
	<form class="filter-toolbar" method="GET" action={basePath}>
		<label class="search-field"><Search size={15} /><input name="q" value={data.filters.q} placeholder="Search title, faculty, assignment number…" /></label>
		{#if data.departments?.length > 1}<label class="filter-field"><select name="departmentId" value={data.filters.departmentId}><option value="">All departments</option>{#each data.departments as d (d.id)}<option value={d.id}>{d.department_name}</option>{/each}</select></label>{/if}
		<label class="filter-field"><select name="status" value={data.filters.status}><option value="all">All statuses</option>{#each data.statuses as s (s.code)}<option value={s.code}>{s.name}</option>{/each}</select></label>
		<label class="filter-field"><select name="priorityId" value={data.filters.priorityId ?? ''}><option value="">All priorities</option>{#each data.priorities as p (p.id)}<option value={p.id}>{p.name}</option>{/each}</select></label>
		<label class="filter-field"><input type="date" name="from" value={data.filters.from} /></label>
		<label class="filter-field"><input type="date" name="to" value={data.filters.to} /></label>
		<button class="secondary-button filter-submit" type="submit">Apply filters</button>
	</form>

	{#if data.rows.length}
		<div class="table-wrap"><table class="manager-table"><thead><tr>
			<th>Faculty</th><th>Employee Code</th><th>Department</th><th>Assignment</th><th>Assigned</th><th>Due</th><th>Priority</th><th>Ack.</th><th>Progress</th><th>Submission</th><th>Submitted</th><th>Review</th><th>Overdue days</th><th>Action</th>
		</tr></thead><tbody>
			{#each data.rows as row (row.id)}
				<tr>
					<td><strong>{row.faculty_name}</strong></td>
					<td>{row.employee_code ?? '—'}</td>
					<td>{row.department_name ?? '—'}</td>
					<td style="white-space:normal;min-width:170px"><a class="text-link" style="margin:0" href={`${detailBase}/${row.assignment_id}`}>{row.title}</a><small class="cell-subtitle">{row.assignment_number}</small></td>
					<td>{formatAssignmentDateTime(row.assigned_at)}</td>
					<td>{formatAssignmentDateTime(row.due_at)}</td>
					<td>{row.priority_name}</td>
					<td>{row.acknowledged ? 'Yes' : 'No'}</td>
					<td><span class="progress-cell"><span class="progress-track"><span class="progress-bar" style="width:{row.progress_percentage}%"></span></span>{row.progress_percentage}%</span></td>
					<td><span class="status-pill {recipientStatusTone(row.effective_status)}">{recipientStatusLabel(row.effective_status)}</span></td>
					<td>{row.submission_at ? formatAssignmentDateTime(row.submission_at) : '—'}{#if row.submission_status === 'draft'}<small class="cell-subtitle">draft only</small>{/if}</td>
					<td>{row.review_status ? recipientStatusLabel(row.review_status) : '—'}</td>
					<td>{row.overdue_days}</td>
					<td>
						<div style="display:grid;gap:6px;min-width:190px">
							<a class="secondary-button" href={`${detailBase}/${row.assignment_id}#recipient-${row.id}`}><Eye size={13} /> View{row.submission_id ? ' / review' : ''}</a>
							{#if !['approved', 'rejected', 'cancelled'].includes(row.effective_status)}
								<form method="POST" action="?/remind" class="inline-form"><input type="hidden" name="recipient_id" value={row.id} /><button class="secondary-button" type="submit"><Bell size={13} /> Remind</button></form>
								<details class="mini-form">
									<summary>Extend / escalate</summary>
									<form method="POST" action="?/extendRecipient" class="mini-form">
										<input type="hidden" name="assignment_id" value={row.assignment_id} />
										<input type="hidden" name="recipient_id" value={row.id} />
										<input type="datetime-local" name="new_due_at" required />
										<input name="reason" required placeholder="Reason" />
										<button class="secondary-button" type="submit">Extend due date</button>
									</form>
									<form method="POST" action="?/escalate" class="mini-form">
										<input type="hidden" name="recipient_id" value={row.id} />
										<input name="reason" required placeholder="Escalation reason" />
										<button class="danger-button" type="submit"><Flag size={13} /> Escalate</button>
									</form>
								</details>
							{/if}
						</div>
					</td>
				</tr>
			{/each}
		</tbody></table></div>
	{:else}
		<div class="empty-state"><strong>No assignment records match</strong>Adjust the filters or create a new assignment.</div>
	{/if}
</section>
