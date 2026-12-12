<script lang="ts">
	import { CalendarDays, FileBarChart, History, Inbox } from '@lucide/svelte';
	import LeaveAdjustmentsPanel from '../../../../lib/components/leave/LeaveAdjustmentsPanel.svelte';
	import LeaveTable from '../../../../lib/components/leave/LeaveTable.svelte';
	import { summarizeLeaveStats } from '../../../../lib/shared/leave-utils';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
	const stats = $derived(summarizeLeaveStats(data.rows, new Date().toISOString().slice(0, 10)));
	const pending = $derived(data.rows.filter((r: any) => r.status === 'pending').slice(0, 10));
</script>

<svelte:head><title>College leave | SVIT CAMPUS360</title><meta name="description" content="Principal leave dashboard for your college approvals, holidays and balance adjustments." /></svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">PRINCIPAL · COLLEGE LEAVE</p>
		<h1>College leave</h1>
		<p>Applications from your college only. You act as the Principal approval step where workflows require it; staffing overlaps are warnings only.</p>
	</div>
	<div class="heading-actions">
		<a class="secondary-button" href="/principal/leave/calendar"><CalendarDays size={14} /> Calendar</a>
		<a class="secondary-button" href="/principal/leave/holidays"><FileBarChart size={14} /> Holidays</a>
		<a class="secondary-button" href="/principal/leave/reports"><History size={14} /> Reports</a>
	</div>
</section>

{#if data.successMessage}<div class="success error-banner" role="status">{data.successMessage}</div>{/if}
{#if (form as any)?.error}<div class="alert error-banner" role="alert">{(form as any).error}</div>{/if}

<section class="stats-grid">
	<div class="stat-card"><div class="stat-label">Total (recent 100)</div><div class="stat-value">{stats.total}</div></div>
	<div class="stat-card"><div class="stat-label">Pending</div><div class="stat-value">{stats.pending}</div></div>
	<div class="stat-card"><div class="stat-label">Clarification</div><div class="stat-value">{stats.clarification}</div></div>
	<div class="stat-card"><div class="stat-label">On leave today</div><div class="stat-value">{stats.onLeaveToday}</div></div>
	<div class="stat-card"><div class="stat-label">Upcoming approved</div><div class="stat-value">{stats.upcoming}</div></div>
	<div class="stat-card"><div class="stat-label">Emergency</div><div class="stat-value">{stats.emergency}</div></div>
	<div class="stat-card"><div class="stat-label">Cancellation requested</div><div class="stat-value">{stats.cancellationRequested}</div></div>
	<div class="stat-card"><div class="stat-label">Pending adjustments</div><div class="stat-value">{data.adjustments.filter((a: any) => a.status === 'pending').length}</div></div>
</section>

<section class="panel" style="margin-bottom:16px">
	<header class="panel-header"><div><h2><Inbox size={16} /> Pending approvals</h2><p>Open an application to decide at your step.</p></div></header>
	<LeaveTable rows={pending} basePath="/principal/leave" emptyTitle="Queue clear" emptyText="No pending applications in your college right now." />
</section>

<LeaveAdjustmentsPanel people={data.people} types={data.types} adjustments={data.adjustments} currentUserId={data.currentUserId} actionBase="/principal/leave" {form} />

<section class="panel" style="margin-top:16px">
	<header class="panel-header"><div><h2>Recent college applications</h2><p>Latest activity in your college.</p></div></header>
	<LeaveTable rows={data.rows} basePath="/principal/leave" emptyTitle="No applications yet" emptyText="College applications will appear here." />
</section>
