<script lang="ts">
	import { page } from '$app/state';
	import type { PageData } from './$types';
	import { FileText, CheckCheck, Clock, AlertTriangle } from '@lucide/svelte';
	import { warningStatusLabel, recipientStatusTone } from '../../../../lib/shared/warnings-utils';

	let { data }: { data: PageData } = $props();
	const { stats, rows } = data;
</script>

<svelte:head>
	<title>My warnings | SVIT CAMPUS360</title>
</svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">MY WARNINGS</p>
		<h1>Warnings issued to me</h1>
		<p>View warnings, acknowledge them and submit your explanation with supporting documents.</p>
	</div>
</section>

<div class="stats-grid">
	<div class="stat-card"><div class="stat-top"><div class="stat-icon"><FileText size={16} /></div><div style="text-align:right"><p class="stat-caption">Total warnings</p><p class="stat-value">{stats.total}</p></div></div></div>
	<div class="stat-card"><div class="stat-top"><div class="stat-icon"><AlertTriangle size={16} /></div><div style="text-align:right"><p class="stat-caption">New</p><p class="stat-value">{stats.new}</p></div></div></div>
	<div class="stat-card"><div class="stat-top"><div class="stat-icon"><Clock size={16} /></div><div style="text-align:right"><p class="stat-caption">Viewed</p><p class="stat-value">{stats.viewed}</p></div></div></div>
	<div class="stat-card"><div class="stat-top"><div class="stat-icon"><CheckCheck size={16} /></div><div style="text-align:right"><p class="stat-caption">Acknowledged</p><p class="stat-value">{stats.acknowledged}</p></div></div></div>
	<div class="stat-card"><div class="stat-top"><div class="stat-icon red"><Clock size={16} /></div><div style="text-align:right"><p class="stat-caption">Overdue</p><p class="stat-value" style="color:#c14955">{stats.overdue}</p></div></div></div>
	<div class="stat-card"><div class="stat-top"><div class="stat-icon green"><CheckCheck size={16} /></div><div style="text-align:right"><p class="stat-caption">Resolved</p><p class="stat-value" style="color:#166c59">{stats.resolved}</p></div></div></div>
</div>

<section class="panel college-directory" style="margin-top:16px">
	<div class="panel-body">
		{#if rows.length}
			<table class="manager-table"><thead><tr><th>Warning number</th><th>Category</th><th>Severity</th><th class="table-status">Your status</th><th>Issued by</th><th>Issued</th><th>Respond by</th><th>Actions</th></tr></thead><tbody>
				{#each rows as r (r.warning.id)}
					<tr>
						<td><strong style="font-size:11px">{r.warning.warning_number ?? '—'}</strong></td>
						<td style="white-space:normal">{r.warning.category}</td>
						<td>{r.warning.severity}</td>
						<td><span class="status-pill" class:active={recipientStatusTone(r.status)==='active'} class:inactive={recipientStatusTone(r.status)==='inactive'}>{r.status}</span></td>
						<td style="font-size:10px">{r.warning.issuer_name ?? '—'}</td>
						<td>{data.formatWarningDate(r.warning.issued_at)}</td>
						<td>{r.warning.respond_by ? data.formatWarningDate(r.warning.respond_by) : '—'}</td>
						<td class="actions-column">
							<a class="secondary-button" href={`/faculty/warnings/${r.warning.id}`} style="font-size:10px;padding:0 10px">{r.status === 'pending' ? 'View &amp; acknowledge' : 'View'}</a>
						</td>
					</tr>
				{/each}
			</tbody></table>
		{:else}
			<div class="empty-state"><strong>No warnings found</strong>No warnings have been issued to you.</div>
		{/if}
	</div>
</section>

<style>
	.actions-column { width: 150px; }
</style>