<script lang="ts">
	import { ArrowLeft } from '@lucide/svelte';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
	const creditTypes = ['Opening Balance', 'Monthly Credit', 'Annual Credit', 'Leave Cancelled', 'Manual Credit', 'Carry Forward'];
</script>

<svelte:head><title>My leave balance | SVIT CAMPUS360</title><meta name="description" content="Leave balance accounts and immutable ledger transactions." /></svelte:head>

<a class="back-link" href="/faculty/leave"><ArrowLeft size={15} /> My leave dashboard</a>

<section class="page-heading">
	<div>
		<p class="eyebrow">MY BALANCE</p>
		<h1>Leave balance &amp; ledger</h1>
		<p>Balances are maintained in an append-only ledger. Closing balance is the source of truth; pending applications reserve units on top.</p>
	</div>
</section>

{#if !data.hasFacultyProfile}
	<div class="alert error-banner" role="alert">No faculty profile is linked to your account, so no balance can be shown yet.</div>
{/if}

<section class="panel" style="margin-bottom:16px">
	<header class="panel-header"><div><h2>Accounts</h2><p>One account per leave type and period (policy-driven).</p></div></header>
	{#if data.accounts.length}
		<div class="table-wrap"><table class="manager-table"><thead><tr><th>Leave type</th><th>Period</th><th>Opening</th><th>Credited</th><th>Used</th><th>Pending</th><th>Adjusted</th><th>Carry fwd</th><th>Closing</th><th>Available</th></tr></thead><tbody>
			{#each data.accounts as a (a.id)}
				<tr>
					<td><strong>{a.leave_code}</strong> — {a.leave_name}<small class="cell-subtitle">{a.policy_name ?? 'No policy'}</small></td>
					<td>{a.period_start} to {a.period_end}</td><td>{a.opening_balance}</td><td>{a.credited}</td><td>{a.used}</td><td>{a.pending}</td><td>{a.adjusted}</td><td>{a.carry_forward}</td><td><strong>{a.closing_balance}</strong></td><td><strong>{a.available_balance}</strong></td>
				</tr>
			{/each}
		</tbody></table></div>
	{:else}
		<div class="empty-state"><strong>No balance accounts yet</strong>Accounts appear when a policy credit or approved adjustment posts for your profile.</div>
	{/if}
</section>

<section class="panel">
	<header class="panel-header"><div><h2>Ledger transactions</h2><p>Immutable entries — approved leave debits exactly once; corrections are reversal entries, never edits.</p></div></header>
	{#if data.transactions.length}
		<div class="table-wrap"><table class="manager-table"><thead><tr><th>Date</th><th>Type</th><th>Leave type</th><th>Units</th><th>Remarks</th></tr></thead><tbody>
			{#each data.transactions as t (t.id)}
				<tr>
					<td>{t.transaction_date}</td><td>{t.transaction_type}</td><td>{t.leave_name}</td>
					<td style="color:{creditTypes.includes(t.transaction_type) ? '#17816a' : '#b3261e'};font-weight:700">{creditTypes.includes(t.transaction_type) ? '+' : '−'}{t.units}</td>
					<td>{t.remarks || '—'}</td>
				</tr>
			{/each}
		</tbody></table></div>
	{:else}
		<div class="empty-state"><strong>No transactions yet</strong>Credits and approved-leave debits will appear here.</div>
	{/if}
</section>
