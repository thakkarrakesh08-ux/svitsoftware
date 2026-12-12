<script lang="ts">
	import { CalendarDays, GitBranch, History, Plus, ScrollText, Settings, Tags } from '@lucide/svelte';
	import LeaveAdjustmentsPanel from '../../../../lib/components/leave/LeaveAdjustmentsPanel.svelte';
	import LeaveTable from '../../../../lib/components/leave/LeaveTable.svelte';
	import { summarizeLeaveStats } from '../../../../lib/shared/leave-utils';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
	const stats = $derived(summarizeLeaveStats(data.rows, new Date().toISOString().slice(0, 10)));
	const pending = $derived(data.rows.filter((r: any) => r.status === 'pending').slice(0, 10));
	function aggregate(key: string): Array<{ label: string; count: number; units: number }> {
		const map = new Map<string, { count: number; units: number }>();
		for (const r of data.rows) {
			const label = (r[key] as string) || 'Unspecified';
			const g = map.get(label) ?? { count: 0, units: 0 };
			g.count += 1;
			g.units += Number(r.total_leave_days ?? 0) || 0;
			map.set(label, g);
		}
		return Array.from(map.entries()).map(([label, g]) => ({ label, ...g })).sort((a, b) => b.count - a.count);
	}
	const byCollege = $derived(aggregate('college_name'));
	const byType = $derived(aggregate('leave_type_name'));
</script>

<svelte:head><title>Faculty leave management | SVIT CAMPUS360</title><meta name="description" content="University-wide faculty leave dashboard, balances, delegations and adjustment approvals." /></svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">UNIVERSITY ADMIN · FACULTY LEAVE</p>
		<h1>Faculty leave management</h1>
		<p>University-wide view across all colleges. Masters (types, policies, holidays, workflows, settings) are fully dynamic per college — nothing here assumes one entitlement policy.</p>
	</div>
	<div class="heading-actions">
		<a class="secondary-button" href="/admin/leave/types"><Tags size={14} /> Types</a>
		<a class="secondary-button" href="/admin/leave/policies"><ScrollText size={14} /> Policies</a>
		<a class="secondary-button" href="/admin/leave/holidays"><CalendarDays size={14} /> Holidays</a>
		<a class="secondary-button" href="/admin/leave/workflows"><GitBranch size={14} /> Workflows</a>
		<a class="secondary-button" href="/admin/leave/settings"><Settings size={14} /> Settings</a>
		<a class="secondary-button" href="/admin/leave/reports"><History size={14} /> Reports</a>
	</div>
</section>

{#if data.successMessage}<div class="success error-banner" role="status">{data.successMessage}</div>{/if}
{#if (form as any)?.error}<div class="alert error-banner" role="alert">{(form as any).error}</div>{/if}

<section class="stats-grid">
	<div class="stat-card"><div class="stat-label">Applications (loaded)</div><div class="stat-value">{stats.total}</div></div>
	<div class="stat-card"><div class="stat-label">Pending</div><div class="stat-value">{stats.pending}</div></div>
	<div class="stat-card"><div class="stat-label">Clarification</div><div class="stat-value">{stats.clarification}</div></div>
	<div class="stat-card"><div class="stat-label">Approved</div><div class="stat-value">{stats.approved}</div></div>
	<div class="stat-card"><div class="stat-label">On leave today</div><div class="stat-value">{stats.onLeaveToday}</div></div>
	<div class="stat-card"><div class="stat-label">Upcoming approved</div><div class="stat-value">{stats.upcoming}</div></div>
	<div class="stat-card"><div class="stat-label">Emergency</div><div class="stat-value">{stats.emergency}</div></div>
	<div class="stat-card"><div class="stat-label">Cancellation requested</div><div class="stat-value">{stats.cancellationRequested}</div></div>
</section>

<div class="content-grid" style="margin-bottom:16px">
	<section class="panel">
		<header class="panel-header"><div><h2>By college</h2><p>Recent loaded applications.</p></div></header>
		<div class="table-wrap"><table class="manager-table"><thead><tr><th>College</th><th>Applications</th><th>Leave units</th></tr></thead><tbody>
			{#each byCollege as g (g.label)}<tr><td>{g.label}</td><td>{g.count}</td><td>{g.units}</td></tr>{/each}
		</tbody></table></div>
	</section>
	<section class="panel">
		<header class="panel-header"><div><h2>By leave type</h2><p>Recent loaded applications.</p></div></header>
		<div class="table-wrap"><table class="manager-table"><thead><tr><th>Leave type</th><th>Applications</th><th>Leave units</th></tr></thead><tbody>
			{#each byType as g (g.label)}<tr><td>{g.label}</td><td>{g.count}</td><td>{g.units}</td></tr>{/each}
		</tbody></table></div>
	</section>
</div>

<section class="panel" style="margin-bottom:16px">
	<header class="panel-header"><div><h2>Pending applications</h2><p>Latest pending requests university-wide. Open one to review balance, conflicts and timetable impact.</p></div></header>
	<LeaveTable rows={pending} basePath="/admin/leave" emptyTitle="Nothing pending" emptyText="No pending applications right now." />
</section>

<LeaveAdjustmentsPanel people={data.people} types={data.types} adjustments={data.adjustments} currentUserId={data.currentUserId} actionBase="/admin/leave" {form} />

<section class="panel" style="margin-top:16px">
	<header class="panel-header"><div><h2>Approver delegations</h2><p>A delegated approver can act for the original approver within the valid dates; the original approver is recorded on every action.</p></div></header>
	<form method="POST" action="?/delegation" class="form-stack">
		<div class="fields-grid">
			<label class="form-field"><span>Original approver *</span>
				<select name="original_approver_id" required>
					<option value="">Select approver</option>
					{#each data.approvers as u (u.user_id)}<option value={u.user_id}>{u.full_name} ({u.role.replace('_', ' ')})</option>{/each}
				</select>
			</label>
			<label class="form-field"><span>Delegated to *</span>
				<select name="delegated_approver_id" required>
					<option value="">Select user</option>
					{#each data.allUsers as u (u.user_id)}<option value={u.user_id}>{u.full_name} ({u.role.replace('_', ' ')})</option>{/each}
				</select>
			</label>
			<label class="form-field"><span>College (optional)</span>
				<select name="college_id"><option value="">All colleges</option>{#each data.colleges as c (c.id)}<option value={c.id}>{c.college_name}</option>{/each}</select>
			</label>
			<label class="form-field"><span>Valid from *</span><input type="date" name="valid_from" required /></label>
			<label class="form-field"><span>Valid to *</span><input type="date" name="valid_to" required /></label>
			<label class="form-field"><span>Reason</span><input name="reason" placeholder="e.g. On leave / travel" /></label>
			<label class="checkbox-field"><input type="checkbox" name="is_active" checked /> Active</label>
		</div>
		<button class="primary-button" type="submit"><Plus size={14} /> Save delegation</button>
	</form>
	{#if data.delegations.length}
		<div class="table-wrap"><table class="manager-table"><thead><tr><th>Original approver</th><th>Delegated to</th><th>College</th><th>Valid</th><th>Reason</th><th>Status</th></tr></thead><tbody>
			{#each data.delegations as d (d.id)}
				<tr><td>{d.original_name}</td><td>{d.delegated_name}</td><td>{d.college_name ?? 'All'}</td><td>{d.valid_from} to {d.valid_to}</td><td>{d.reason || '—'}</td><td><span class="status-pill {d.is_active ? 'active' : 'inactive'}">{d.is_active ? 'Active' : 'Inactive'}</span></td></tr>
			{/each}
		</tbody></table></div>
	{:else}
		<div class="empty-state"><strong>No delegations</strong>Approver delegations will appear here.</div>
	{/if}
</section>

<section class="panel" style="margin-top:16px">
	<header class="panel-header"><div><h2>Recent applications</h2><p>Latest university-wide activity. Full register is in <a class="text-link" href="/admin/leave/reports">Reports</a>.</p></div><a class="secondary-button" href="/admin/leave/history">Audit history</a></header>
	<LeaveTable rows={data.rows.slice(0, 25)} basePath="/admin/leave" emptyTitle="No applications yet" emptyText="Faculty applications will appear here." />
</section>
