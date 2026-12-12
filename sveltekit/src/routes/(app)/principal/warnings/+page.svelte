<script lang="ts">
	import { page } from '$app/state';
	import type { PageData } from './$types';
	import { Users, Clock, FileText, CheckCheck, AlertTriangle, Building, LayoutList } from '@lucide/svelte';
	import { warningStatusLabel } from '../../../../lib/shared/warnings-utils';

	let { data }: { data: PageData } = $props();
	const { stats, deptReport, hodReport, repeated } = data;
</script>

<svelte:head>
	<title>College warnings | SVIT CAMPUS360</title>
</svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">WARNING MANAGEMENT — COLLEGE</p>
		<h1>College warnings</h1>
		<p>Monitor all warnings issued within {data.collegeId ? 'your college' : 'the university'}.</p>
	</div>
</section>

<div class="stats-grid">
	<div class="stat-card"><div class="stat-top"><div class="stat-icon"><Users size={16} /></div><div style="text-align:right"><p class="stat-caption">Total warnings</p><p class="stat-value">{stats.total}</p></div></div></div>
	<div class="stat-card"><div class="stat-top"><div class="stat-icon"><Clock size={16} /></div><div style="text-align:right"><p class="stat-caption">Student warnings</p><p class="stat-value">{stats.student}</p></div></div></div>
	<div class="stat-card"><div class="stat-top"><div class="stat-icon"><Users size={16} /></div><div style="text-align:right"><p class="stat-caption">Faculty warnings</p><p class="stat-value">{stats.faculty}</p></div></div></div>
	<div class="stat-card"><div class="stat-top"><div class="stat-icon red"><Clock size={16} /></div><div style="text-align:right"><p class="stat-caption">Overdue responses</p><p class="stat-value" style="color:#c14955">{stats.overdue}</p></div></div></div>
	<div class="stat-card"><div class="stat-top"><div class="stat-icon"><FileText size={16} /></div><div style="text-align:right"><p class="stat-caption">Pending replies</p><p class="stat-value" style="color:#b7791f">{stats.pendingReply}</p></div></div></div>
	<div class="stat-card"><div class="stat-top"><div class="stat-icon"><CheckCheck size={16} /></div><div style="text-align:right"><p class="stat-caption">Resolved</p><p class="stat-value" style="color:#166c59">{stats.resolved}</p></div></div></div>
	<div class="stat-card"><div class="stat-top"><div class="stat-icon red"><AlertTriangle size={16} /></div><div style="text-align:right"><p class="stat-caption">Escalated</p><p class="stat-value" style="color:#c14955">{stats.escalated}</p></div></div></div>
</div>

<form class="manager-filters" method="GET">
	<label><input type="text" name="academicYear" value={data.filters.academicYear} placeholder="Academic year (e.g. 2026)" style="min-width:120px" /></label>
	<label><select name="status" value={data.filters.status}><option value="all">All statuses</option>{#each data.statuses as s (s)}<option value={s}>{warningStatusLabel(s)}</option>{/each}</select></label>
	<label><select name="recipientType" value={data.filters.recipientType}>{#each data.recipientTypes as t (t.value)}<option value={t.value}>{t.label}</option>{/each}</select></label>
	<label><select name="category" value={data.filters.category}><option value="">All categories</option>{#each data.categories as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
	<label><select name="severity" value={data.filters.severity}><option value="">All severities</option>{#each data.severities as s (s.id)}<option value={s.id}>{s.name}</option>{/each}</select></label>
	<label><select name="departmentId" value={data.filters.departmentId}><option value="">All departments</option>{#each data.departments as d (d.id)}<option value={d.id}>{d.department_name}</option>{/each}</select></label>
	<label><input type="date" name="from" value={data.filters.from} /></label>
	<label><input type="date" name="to" value={data.filters.to} /></label>
	<button class="secondary-button filter-submit" type="submit">Apply</button>
	<a class="secondary-button filter-submit" href="/principal/warnings">Reset</a>
</form>

<section class="panel college-directory" style="margin-top:16px">
	<div class="panel-header"><div><h2 style="font-size:13px;margin:0">Department-wise report</h2><p style="margin:0;font-size:10px">Warning counts by department with resolution percentage.</p></div></div>
	<div class="panel-body">
		<table class="manager-table"><thead><tr><th>Department</th><th>Total</th><th>Student</th><th>Faculty</th><th>Resolved</th><th>Resolution %</th></tr></thead><tbody>
			{#each deptReport as d (d.department)}
				<tr>
					<td>{d.department}</td>
					<td>{d.total}</td>
					<td>{d.student}</td>
					<td>{d.faculty}</td>
					<td>{d.resolved}</td>
					<td style="font-size:10px;color:#748198">{d.total ? Math.round((d.resolved / d.total) * 100) : 0}%</td>
				</tr>
			{/each}
		</tbody></table>
	</div>
</section>

<section class="panel college-directory" style="margin-top:16px">
	<div class="panel-header"><div><h2 style="font-size:13px;margin:0">HOD-wise report</h2><p style="margin:0;font-size:10px">Warnings issued by each Head of Department.</p></div></div>
	<div class="panel-body">
		<table class="manager-table"><thead><tr><th>HOD / Issuer</th><th>Total</th><th>Resolved</th><th>Resolution %</th></tr></thead><tbody>
			{#each hodReport as d (d.name)}
				<tr>
					<td>{d.name}</td>
					<td>{d.total}</td>
					<td>{d.resolved}</td>
					<td style="font-size:10px;color:#748198">{d.total ? Math.round((d.resolved / d.total) * 100) : 0}%</td>
				</tr>
			{/each}
		</tbody></table>
	</div>
</section>

{#if repeated.length}
	<section class="panel college-directory" style="margin-top:16px">
		<div class="panel-header"><div><h2 style="font-size:13px;margin:0">Repeated warning recipients</h2><p style="margin:0;font-size:10px">Recipients with two or more warnings in the selected scope.</p></div></div>
		<div class="panel-body">
			<table class="manager-table"><thead><tr><th>Recipient</th><th>Type</th><th>Warnings</th></tr></thead><tbody>
				{#each repeated as r (r.name)}
					<tr>
						<td>{r.name}</td>
						<td style="font-size:10px">{r.type === 'student' ? 'Student' : 'Faculty'}</td>
						<td>{r.count}</td>
					</tr>
				{/each}
			</tbody></table>
		</div>
	</section>
{/if}

<section class="panel college-directory" style="margin-top:16px">
	<div class="panel-header"><div><h2 style="font-size:13px;margin:0">Recent warnings</h2><p style="margin:0;font-size:10px">Most recent warnings in the selected scope.</p></div></div>
	<div class="panel-body">
		<table class="manager-table"><thead><tr><th>Warning number</th><th>Recipient</th><th>Category</th><th>Severity</th><th>Status</th><th>Issued</th><th>Due</th></tr></thead><tbody>
			{#each data.rows.slice(0, 12) as w (w.id)}
				<tr>
					<td><strong style="font-size:11px">{w.warning_number ?? '—'}</strong><br /><small class="cell-subtitle">{w.subject_name}</small></td>
					<td style="font-size:10px">{w.subject_type === 'student' ? 'Student' : 'Faculty'}</td>
					<td style="white-space:normal">{w.category}</td>
					<td>{w.severity}</td>
					<td><span class="status-pill">{warningStatusLabel(w.status)}</span></td>
					<td>{data.formatWarningDate(w.issued_at)}</td>
					<td>{w.respond_by ? data.formatWarningDate(w.respond_by) : '—'}</td>
				</tr>
			{/each}
		</tbody></table>
	</div>
</section>