<script lang="ts">
	import { CalendarPlus, History, LayoutGrid, Wallet } from '@lucide/svelte';
	import LeaveTable from '../../../../lib/components/leave/LeaveTable.svelte';
	import { summarizeLeaveStats } from '../../../../lib/shared/leave-utils';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
	const stats = $derived(summarizeLeaveStats(data.rows, new Date().toISOString().slice(0, 10)));
</script>

<svelte:head><title>My leave | SVIT CAMPUS360</title><meta name="description" content="Your leave applications, balances and quick actions." /></svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">MY LEAVE</p>
		<h1>Leave dashboard</h1>
		<p>Your own applications and balances{data.person ? ` for ${data.person.full_name}` : ''}. Approved leave is official absence; pending leave is tentative until decided.</p>
	</div>
	<div class="heading-actions">
		<a class="primary-button" href="/faculty/leave/apply"><CalendarPlus size={14} /> Apply for leave</a>
		<a class="secondary-button" href="/faculty/leave/balance"><Wallet size={14} /> My balance</a>
		<a class="secondary-button" href="/faculty/leave/calendar"><LayoutGrid size={14} /> Calendar</a>
		<a class="secondary-button" href="/faculty/leave/history"><History size={14} /> History</a>
	</div>
</section>

{#if data.successMessage}<div class="success error-banner" role="status">{data.successMessage}</div>{/if}
{#if !data.hasFacultyProfile}
	<div class="alert error-banner" role="alert">No faculty profile is linked to your account yet. You can view this page, but you cannot apply for leave until an administrator links your faculty profile.</div>
{/if}

<section class="stats-grid">
	<div class="stat-card"><div class="stat-label">Total applications</div><div class="stat-value">{stats.total}</div></div>
	<div class="stat-card"><div class="stat-label">Pending</div><div class="stat-value">{stats.pending}</div></div>
	<div class="stat-card"><div class="stat-label">Clarification</div><div class="stat-value">{stats.clarification}</div></div>
	<div class="stat-card"><div class="stat-label">Approved</div><div class="stat-value">{stats.approved}</div></div>
	<div class="stat-card"><div class="stat-label">On leave today</div><div class="stat-value">{stats.onLeaveToday}</div></div>
	<div class="stat-card"><div class="stat-label">Upcoming approved</div><div class="stat-value">{stats.upcoming}</div></div>
	<div class="stat-card"><div class="stat-label">Cancellation requested</div><div class="stat-value">{stats.cancellationRequested}</div></div>
	<div class="stat-card"><div class="stat-label">Rejected / cancelled</div><div class="stat-value">{stats.rejected} / {stats.cancelled}</div></div>
</section>

{#if data.accounts.length}
	<section class="panel" style="margin-bottom:16px">
		<header class="panel-header"><div><h2>Balance snapshot</h2><p>Current-period accounts. See <a class="text-link" href="/faculty/leave/balance">full balance &amp; ledger</a>.</p></div></header>
		<div class="table-wrap"><table class="manager-table"><thead><tr><th>Leave type</th><th>Period</th><th>Closing</th><th>Pending reserved</th><th>Available</th></tr></thead><tbody>
			{#each data.accounts as a (a.id)}
				<tr><td><strong>{a.leave_code}</strong> — {a.leave_name}</td><td>{a.period_start} to {a.period_end}</td><td>{a.closing_balance}</td><td>{a.pending}</td><td><strong>{a.available_balance}</strong></td></tr>
			{/each}
		</tbody></table></div>
	</section>
{/if}

<section class="panel">
	<header class="panel-header"><div><h2>Recent applications</h2><p>Your latest leave requests across all types.</p></div></header>
	<LeaveTable rows={data.rows} basePath="/faculty/leave" showFaculty={false} emptyTitle="No applications yet" emptyText="Apply for leave to see your requests here." />
</section>
