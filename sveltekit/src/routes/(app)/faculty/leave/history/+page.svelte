<script lang="ts">
	import { ArrowLeft } from '@lucide/svelte';
	import LeaveTable from '../../../../../lib/components/leave/LeaveTable.svelte';
	import { leaveStatusLabel } from '../../../../../lib/shared/leave-utils';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
	function fmt(v: string): string {
		return new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
	}
</script>

<svelte:head><title>My leave history | SVIT CAMPUS360</title><meta name="description" content="Your leave applications and complete audit history." /></svelte:head>

<a class="back-link" href="/faculty/leave"><ArrowLeft size={15} /> My leave dashboard</a>

<section class="page-heading">
	<div>
		<p class="eyebrow">HISTORY</p>
		<h1>My leave history</h1>
		<p>All your applications plus the append-only audit trail behind every status change.</p>
	</div>
</section>

<section class="panel no-print" style="margin-bottom:16px">
	<form class="filter-toolbar" method="GET" action="/faculty/leave/history" style="border:0">
		<label class="filter-field"><select name="status" value={data.filters.status}>
			<option value="all">All end statuses</option>
			{#each ['pending', 'clarification_requested', 'approved', 'rejected', 'cancelled', 'cancellation_requested'] as s (s)}<option value={s}>{leaveStatusLabel(s)}</option>{/each}
		</select></label>
		<label class="filter-field"><input name="event_type" value={data.filters.eventType === 'all' ? '' : data.filters.eventType} placeholder="Event type filter (optional)" /></label>
		<button class="secondary-button filter-submit" type="submit">Apply</button>
	</form>
</section>

<section class="panel" style="margin-bottom:16px">
	<header class="panel-header"><div><h2>Applications</h2><p>Every application you submitted.</p></div></header>
	<LeaveTable rows={data.rows} basePath="/faculty/leave" showFaculty={false} emptyTitle="No applications yet" emptyText="Your submitted applications will appear here." />
</section>

<section class="panel">
	<header class="panel-header"><div><h2>Audit events</h2><p>Submitted, approved, clarified, cancelled and more — in order.</p></div></header>
	{#if data.events.length}
		<div class="table-wrap"><table class="manager-table"><thead><tr><th>When</th><th>Event</th><th>Status change</th><th>Remarks</th><th>By</th></tr></thead><tbody>
			{#each data.events as ev (ev.id)}
				<tr><td>{fmt(ev.created_at)}</td><td><strong>{ev.event_type}</strong><small class="cell-subtitle">{ev.application?.leave_application_number ?? ''}</small></td><td>{ev.old_status ?? '—'} → {ev.new_status ?? '—'}</td><td>{ev.remarks ?? '—'}</td><td>{ev.performed_by_name}</td></tr>
			{/each}
		</tbody></table></div>
	{:else}
		<div class="empty-state"><strong>No events</strong>Events for your applications will appear here.</div>
	{/if}
</section>
