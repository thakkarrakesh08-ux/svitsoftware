<script lang="ts">
	import { History, Inbox, LayoutGrid, Users } from '@lucide/svelte';
	import LeaveTable from '../../../../lib/components/leave/LeaveTable.svelte';
	import { summarizeLeaveStats } from '../../../../lib/shared/leave-utils';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
	const stats = $derived(summarizeLeaveStats(data.rows, new Date().toISOString().slice(0, 10)));
	const pending = $derived(data.rows.filter((r: any) => r.status === 'pending').slice(0, 10));
</script>

<svelte:head><title>Department leave | SVIT CAMPUS360</title><meta name="description" content="Department leave dashboard for HOD approval queue and staffing overview." /></svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">HOD · DEPARTMENT LEAVE</p>
		<h1>Department leave</h1>
		<p>Leave applications from your department only. You are the first approval step where the workflow says HOD — staffing overlaps are warnings for your decision, never auto-rejections.</p>
	</div>
	<div class="heading-actions">
		<a class="primary-button" href="/hod/leave/pending"><Inbox size={14} /> Approval queue ({stats.pending})</a>
		<a class="secondary-button" href="/hod/leave/calendar"><LayoutGrid size={14} /> Calendar</a>
		<a class="secondary-button" href="/hod/leave/department-availability"><Users size={14} /> Availability</a>
		<a class="secondary-button" href="/hod/leave/history"><History size={14} /> History</a>
	</div>
</section>

{#if data.successMessage}<div class="success error-banner" role="status">{data.successMessage}</div>{/if}

<section class="stats-grid">
	<div class="stat-card"><div class="stat-label">Total (recent 100)</div><div class="stat-value">{stats.total}</div></div>
	<div class="stat-card"><div class="stat-label">Pending your queue</div><div class="stat-value">{stats.pending}</div></div>
	<div class="stat-card"><div class="stat-label">Clarification</div><div class="stat-value">{stats.clarification}</div></div>
	<div class="stat-card"><div class="stat-label">On leave today</div><div class="stat-value">{stats.onLeaveToday}</div></div>
	<div class="stat-card"><div class="stat-label">Upcoming approved</div><div class="stat-value">{stats.upcoming}</div></div>
	<div class="stat-card"><div class="stat-label">Emergency</div><div class="stat-value">{stats.emergency}</div></div>
	<div class="stat-card"><div class="stat-label">Cancellation requested</div><div class="stat-value">{stats.cancellationRequested}</div></div>
	<div class="stat-card"><div class="stat-label">Leave units (recent)</div><div class="stat-value">{stats.totalUnits}</div></div>
</section>

<section class="panel" style="margin-bottom:16px">
	<header class="panel-header"><div><h2>Pending approvals</h2><p>Open an application to approve, reject or return for clarification.</p></div><a class="secondary-button" href="/hod/leave/pending">Full queue</a></header>
	<LeaveTable rows={pending} basePath="/hod/leave" emptyTitle="Queue clear" emptyText="No pending applications in your department right now." />
</section>

<section class="panel">
	<header class="panel-header"><div><h2>Recent department applications</h2><p>Latest activity in your department.</p></div></header>
	<LeaveTable rows={data.rows} basePath="/hod/leave" emptyTitle="No applications yet" emptyText="Department applications will appear here." />
</section>
