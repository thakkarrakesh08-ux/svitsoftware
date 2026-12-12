<script lang="ts">
	import { Inbox, Search } from '@lucide/svelte';
	import LeaveTable from '../../../../../lib/components/leave/LeaveTable.svelte';
	import { leaveStatusLabel } from '../../../../../lib/shared/leave-utils';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
</script>

<svelte:head><title>Pending leave approvals | SVIT CAMPUS360</title><meta name="description" content="HOD approval queue for department leave applications." /></svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">HOD · APPROVALS</p>
		<h1>Pending approvals</h1>
		<p>Applications waiting in your department. Current-step approvers see the decision form on the application page; others can still review conflicts and timetable impact.</p>
	</div>
</section>

{#if data.successMessage}<div class="success error-banner" role="status">{data.successMessage}</div>{/if}

<section class="panel college-directory">
	<form class="filter-toolbar" method="GET" action="/hod/leave/pending">
		<label class="search-field"><Search size={15} /><input name="q" value={data.filters.q} placeholder="Search application no. or reason…" /></label>
		<label class="filter-field"><select name="status" value={data.filters.status}>
			<option value="all">All statuses</option>
			{#each ['pending', 'clarification_requested', 'approved', 'rejected', 'cancelled', 'cancellation_requested'] as s (s)}<option value={s}>{leaveStatusLabel(s)}</option>{/each}
		</select></label>
		<label class="filter-field"><select name="leave_type" value={data.filters.leaveTypeId ?? ''}><option value="">All leave types</option>{#each data.types as t (t.id)}<option value={t.id}>{t.leave_code} — {t.leave_name}</option>{/each}</select></label>
		<label class="filter-field"><input type="date" name="from" value={data.filters.from} /></label>
		<label class="filter-field"><input type="date" name="to" value={data.filters.to} /></label>
		<label class="checkbox-field"><input type="checkbox" name="emergency" value="1" checked={data.filters.emergency} /> Emergency</label>
		<button class="secondary-button filter-submit" type="submit">Apply</button>
	</form>
	<LeaveTable rows={data.rows} basePath="/hod/leave" emptyTitle="Nothing pending" emptyText="No applications match these filters in your department." />
</section>

{#if data.cancellations.length}
	<section class="panel" style="margin-top:16px">
		<header class="panel-header"><div><h2><Inbox size={16} /> Cancellation requests</h2><p>Approved leave cancellation requests awaiting a decision.</p></div></header>
		<LeaveTable rows={data.cancellations} basePath="/hod/leave" emptyTitle="No cancellation requests" emptyText="" />
	</section>
{/if}
