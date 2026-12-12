<script lang="ts">
	import { eventTypeLabel, formatAssignmentDateTime, recipientStatusLabel } from '../../../../../lib/shared/assignment-utils';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
</script>

<svelte:head><title>Assignment history | SVIT CAMPUS360</title><meta name="description" content="Append-only assignment event history." /></svelte:head>

<section class="page-heading"><div><p class="eyebrow">ASSIGNMENTS</p><h1>Assignment history</h1><p>Append-only audit trail: creation, publication, acknowledgement, progress, submissions, reviews, reminders, extensions, escalations and cancellations.</p></div></section>

<section class="panel">
	<form class="filter-toolbar" method="GET">
		<label class="search-field"><input name="q" value={data.filters.q} placeholder="Search remarks…" /></label>
		<label class="filter-field"><select name="eventType" value={data.filters.eventType}>
			<option value="all">All events</option>
			{#each ['created','published','assigned','acknowledged','work_started','progress_updated','document_uploaded','submission_saved','submission_submitted','late_submission','review_completed','returned_for_revision','resubmitted','reminder_sent','escalated','due_date_extended','cancelled','reopened','overdue'] as t (t)}<option value={t}>{eventTypeLabel(t)}</option>{/each}
		</select></label>
		<button class="secondary-button filter-submit" type="submit">Filter</button>
	</form>
	{#if data.rows.length}
		<div class="table-wrap"><table class="manager-table"><thead><tr><th>When</th><th>Assignment</th><th>Event</th><th>Status change</th><th>Remarks</th></tr></thead><tbody>
			{#each data.rows as row (row.id)}
				<tr><td>{formatAssignmentDateTime(row.created_at)}</td><td>{row.assignment?.assignment_number ?? ''}<small class="cell-subtitle">{row.assignment?.title ?? ''}</small></td><td><strong>{eventTypeLabel(row.event_type)}</strong></td><td>{row.old_status ? recipientStatusLabel(row.old_status) : '—'} → {row.new_status ? recipientStatusLabel(row.new_status) : '—'}</td><td style="white-space:normal;min-width:180px">{row.remarks ?? '—'}</td></tr>
			{/each}
		</tbody></table></div>
	{:else}
		<div class="empty-state"><strong>No events found</strong></div>
	{/if}
</section>
