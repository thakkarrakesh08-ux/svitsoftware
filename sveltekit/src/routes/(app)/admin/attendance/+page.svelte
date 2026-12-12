<script lang="ts">
	import { Check, Download, X } from '@lucide/svelte';
	import { page } from '$app/state';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let successMessage = $derived(page.url.searchParams.get('success'));
	let exportParams = $derived(
		new URLSearchParams({
			from: data.filters.from,
			to: data.filters.to,
			class_id: data.filters.class_id,
			report_type: data.filters.report_type
		})
	);

	function successText(value: string | null) {
		if (value === 'correction-approved') return 'Correction approved and applied.';
		if (value === 'correction-rejected') return 'Correction rejected.';
		return '';
	}

	function pct(part: number, total: number) {
		return total ? `${Math.round((part / total) * 100)}%` : '—';
	}
</script>

<svelte:head>
	<title>Attendance | SVIT CAMPUS360</title>
	<meta name="description" content="Attendance sessions, reports and correction reviews." />
</svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">ATTENDANCE</p>
		<h1>Attendance</h1>
		<p>Submitted lecture sessions, date-range reports and correction reviews for {data.university.name}. Daily marking happens in the faculty portal; this Super Admin view audits and reports it.</p>
	</div>
	<a class="secondary-button" href={`/admin/attendance/export.csv?${exportParams}`}><Download size={15} /> Export report CSV</a>
</section>

{#if form?.error}<div class="alert error-banner" role="alert">{form.error}</div>{/if}
{#if successMessage}<div class="success error-banner" role="status">{successText(successMessage)}</div>{/if}
{#if data.correctionsError}<div class="alert error-banner" role="status">Corrections could not be loaded: {data.correctionsError}</div>{/if}

<section class="college-count-grid" aria-label="Attendance counts">
	<div class="count-card"><span>Present</span><strong class="count-active">{data.statusCounts.present.toLocaleString()}</strong></div>
	<div class="count-card"><span>Absent</span><strong class="count-inactive">{data.statusCounts.absent.toLocaleString()}</strong></div>
	<div class="count-card"><span>Late / On leave</span><strong>{data.statusCounts.late.toLocaleString()} / {data.statusCounts.on_leave.toLocaleString()}</strong></div>
</section>
<p class="muted" style="font-size:11px;margin:-6px 0 14px">Counts cover the {data.sessions.length} most recent sessions shown below ({data.statusCounts.total} records, {pct(data.statusCounts.present + data.statusCounts.late, data.statusCounts.total)} present-or-late).</p>

<section class="panel" style="margin-bottom:16px">
	<header class="panel-header"><div><h2>Report</h2><p>Aggregates from the <code>attendance_report</code> database function for the selected range.</p></div></header>
	<form class="filter-toolbar" method="GET" action="/admin/attendance" style="border-bottom:0">
		<label class="filter-field">From<input type="date" name="from" value={data.filters.from} /></label>
		<label class="filter-field">To<input type="date" name="to" value={data.filters.to} /></label>
		<label class="filter-field">Class
			<select name="class_id" value={data.filters.class_id}>
				<option value="">All classes</option>
				{#each data.classes as klass (klass.id)}<option value={klass.id}>{klass.name} · Sem {klass.semester} · Div {klass.division}</option>{/each}
			</select>
		</label>
		<label class="filter-field">Report type
			<select name="report_type" value={data.filters.report_type}>
				<option value="all">All</option>
				<option value="student">By student</option>
				<option value="faculty">By faculty</option>
				<option value="subject">By subject</option>
				<option value="monthly">Monthly</option>
			</select>
		</label>
		<button class="secondary-button filter-submit" type="submit">Apply</button>
	</form>
	{#if data.reportRows.length}
		<div class="table-wrap"><table class="manager-table"><thead><tr><th>Type</th><th>Label</th><th>Lectures</th><th>Present</th><th>Absent</th><th>Late</th><th>On leave</th></tr></thead><tbody>
			{#each data.reportRows as row, i (String(row.entity_id ?? row.entity_label) + '-' + i)}
				<tr><td>{String(row.report_type ?? '—')}</td><td>{String(row.entity_label ?? '—')}</td><td>{String(row.lecture_count ?? 0)}</td><td>{String(row.present_count ?? 0)}</td><td>{String(row.absent_count ?? 0)}</td><td>{String(row.late_count ?? 0)}</td><td>{String(row.on_leave_count ?? 0)}</td></tr>
			{/each}
		</tbody></table></div>
	{:else}
		<div class="empty-state">No attendance records in this range yet.</div>
	{/if}
</section>

<div class="content-grid">
	<section class="panel">
		<header class="panel-header"><div><h2>Recent sessions</h2><p>Locked submissions from the faculty portal.</p></div></header>
		{#if data.sessions.length}
			<div class="table-wrap"><table class="manager-table"><thead><tr><th>Date</th><th>Class</th><th>Department</th><th>Lecture</th><th>Room</th></tr></thead><tbody>
				{#each data.sessions as session (session.id)}
					<tr><td>{session.attendance_date}</td><td>{session.class_label}</td><td>{session.department_name ?? '—'}</td><td>{session.lecture_number ? `L${session.lecture_number}` : '—'}{session.start_time ? ` · ${session.start_time}` : ''}</td><td>{session.room ?? '—'}</td></tr>
				{/each}
			</tbody></table></div>
		{:else}
			<div class="empty-state">No submitted sessions yet. Faculty submit attendance through the staff portal; sessions appear here automatically.</div>
		{/if}
	</section>

	<section class="panel">
		<header class="panel-header"><div><h2>Pending corrections</h2><p>Approve applies the requested status and writes an audit log.</p></div></header>
		{#if data.corrections.length}
			<div style="display:grid">
				{#each data.corrections as correction (String(correction.id))}
					<div class="notification-item" style="padding:12px 19px">
						<div style="flex:1;min-width:0">
							<strong>Requested: {String(correction.requested_status)}</strong>
							<p>{String(correction.reason ?? '')}</p>
							<time>{String(correction.created_at ?? '')}</time>
						</div>
					</div>
					<form method="POST" action="?/reviewCorrection" style="display:flex;gap:7px;padding:0 19px 13px;flex-wrap:wrap">
						<input type="hidden" name="id" value={String(correction.id)} />
						<input name="review_note" placeholder="Review note (required to reject)" style="flex:1;min-width:160px;min-height:36px;border:1px solid #dfe5ee;border-radius:8px;padding:0 10px" />
						<button class="secondary-button" type="submit" name="decision" value="approved"><Check size={14} /> Approve</button>
						<button class="danger-button" type="submit" name="decision" value="rejected"><X size={14} /> Reject</button>
					</form>
				{/each}
			</div>
		{:else}
			<div class="empty-state">No pending correction requests.</div>
		{/if}
	</section>
</div>
