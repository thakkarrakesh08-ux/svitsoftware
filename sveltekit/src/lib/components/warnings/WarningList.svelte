<script lang="ts">
	import { AlertTriangle, FileText, ChevronDown, Users, Clock, CheckCheck } from '@lucide/svelte';
	import { page } from '$app/state';
	import type { PageData } from '../../../routes/(app)/hod/warnings/$types';
	import { warningStatusLabel, formatWarningDate, isOverdue } from '../../shared/warnings-utils';

	let { data, issueHref = '/hod/warnings/new', title = 'Warnings' }: { data: PageData; issueHref?: string; title?: string } = $props();

	let successMessage = $derived(page.url.searchParams.get('success'));

	const severityById = new Map((data.severities ?? []).map((s) => [s.id, s]));

	function statusPillTone(status: string) {
		switch (status) {
			case 'resolved': return 'active';
			case 'cancelled': case 'archived': case 'expired': return 'inactive';
			case 'escalated': return 'danger';
			case 'issued': case 'viewed': return 'pending';
			default: return 'info';
		}
	}
	function overdue(respondBy: string | null, status: string) {
		if (!respondBy) return false;
		if (['resolved', 'cancelled', 'archived', 'expired'].includes(status)) return false;
		return new Date(`${respondBy}T23:59:59Z`).getTime() < Date.now();
	}
	function pageUrl(pageNumber: number) {
		const params = new URLSearchParams(Object.fromEntries(page.url.searchParams));
		params.set('page', String(pageNumber));
		return `?${params.toString()}`;
	}
</script>

<svelte:head>
	<title>{title} | SVIT CAMPUS360</title>
</svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">WARNING MANAGEMENT</p>
		<h1>{title}</h1>
		<p>Track and act on warnings within {data.university?.name}.</p>
	</div>
	<div class="heading-actions">
		<a class="primary-button" href={issueHref}><AlertTriangle size={15} style="margin-right:6px" /> Issue warning</a>
		<a class="secondary-button" href="/hod/warnings/settings"><FileText size={14} style="margin-right:6px" /> Warning settings</a>
	</div>
</section>

{#if successMessage}
	<div class="success success-banner" role="status">{successMessage}</div>
{/if}

<section class="panel college-directory" style="overflow:visible">
	<div class="stats-grid">
		<div class="stat-card"><div class="stat-top"><div class="stat-icon"><Users size={16} /></div><div style="text-align:right"><p class="stat-caption">Total warnings</p><p class="stat-value">{data.total}</p></div></div></div>
		<div class="stat-card"><div class="stat-top"><div class="stat-icon"><Clock size={16} /></div><div style="text-align:right"><p class="stat-caption">Pending acknowledgement</p><p class="stat-value" style="color:#b7791f">{data.rows.filter((r) => ['issued', 'viewed'].includes(r.status)).length}</p></div></div></div>
		<div class="stat-card"><div class="stat-top"><div class="stat-icon red"><FileText size={16} /></div><div style="text-align:right"><p class="stat-caption">Pending replies</p><p class="stat-value" style="color:#c14955">{data.rows.filter((r) => r.status === 'replied').length}</p></div></div></div>
		<div class="stat-card"><div class="stat-top"><div class="stat-icon"><CheckCheck size={16} /></div><div style="text-align:right"><p class="stat-caption">Resolved</p><p class="stat-value" style="color:#166c59">{data.rows.filter((r) => r.status === 'resolved').length}</p></div></div></div>
	</div>

	<form class="filter-toolbar" method="GET">
		<label class="search-field"><input name="q" value={data.filters.q} placeholder="Search warning number, recipient, title or reason" /></label>
		<label class="filter-field"><select name="status" value={data.filters.status}>
			<option value="all">All statuses</option>
			{#each data.statuses as status (status)}<option value={status}>{warningStatusLabel(status)}</option>{/each}
		</select></label>
		<label class="filter-field"><select name="recipientType" value={data.filters.recipientType}>
			{#each data.recipientTypes as type (type.value)}<option value={type.value}>{type.label}</option>{/each}
		</select></label>
		<label class="filter-field"><select name="category" value={data.filters.category}>
			<option value="">All categories</option>
			{#each data.categories as category (category.id)}<option value={category.id}>{category.name}</option>{/each}
		</select></label>
		<label class="filter-field"><select name="severity" value={data.filters.severity}>
			<option value="">All severities</option>
			{#each data.severities as severity (severity.id)}<option value={severity.id}>{severity.name}</option>{/each}
		</select></label>
		<label class="filter-field"><select name="departmentId" value={data.filters.departmentId}>
			<option value="">All departments</option>
			{#each data.departments as department (department.id)}<option value={department.id}>{department.department_name}</option>{/each}
		</select></label>
		<label class="filter-field"><input type="date" name="from" value={data.filters.from} placeholder="From" /></label>
		<label class="filter-field"><input type="date" name="to" value={data.filters.to} placeholder="To" /></label>
		<button class="secondary-button filter-submit" type="submit">Apply</button>
		<a class="secondary-button filter-submit" href="/hod/warnings">Reset</a>
	</form>

	{#if data.rows.length}
		<div class="table-wrap"><table class="manager-table"><thead><tr><th>Warning number</th><th>Recipient</th><th>Category</th><th class="table-status">Severity</th><th class="table-status">Status</th><th>Issued</th><th>Due</th><th class="actions-column" style="width:120px">Actions</th></tr></thead><tbody>
			{#each data.rows as warning (warning.id)}
				<tr>
					<td><strong style="font-size:11px">{warning.warning_number ?? '—'}</strong><br /><small class="cell-subtitle">{warning.subject_name}</small></td>
					<td>{warning.subject_type === 'student' ? 'Student' : 'Faculty'}</td>
					<td style="white-space:normal">{warning.category}</td>
					<td>
						<span class="status-pill" style="color:{severityById.get(warning.severity_id ?? '')?.color ?? '#748198'};background:{severityById.get(warning.severity_id ?? '')?.color ? severityById.get(warning.severity_id ?? '').color + '1a' : '#f0f2f6'}">{warning.severity}</span>
					</td>
					<td><span class="status-pill" class:active={statusPillTone(warning.status)==='active'} class:inactive={statusPillTone(warning.status)==='inactive'}>{warningStatusLabel(warning.status)}</span>{#if overdue(warning.respond_by, warning.status)}<br /><small class="cell-subtitle" style="color:#c14955">Overdue</small>{/if}</td>
					<td>{formatWarningDate(warning.issued_at)}</td>
					<td>{warning.respond_by ? formatWarningDate(warning.respond_by) : '—'}</td>
					<td class="actions-column">
						<a class="icon-button" href={`/hod/warnings/${warning.id}`} title="View warning"><FileText size={13} /></a>
						{#if ['issued', 'viewed', 'acknowledged', 'replied'].includes(warning.status)}
							<a class="icon-button" href={`/hod/warnings/${warning.id}/edit`} title="Edit details"><ChevronDown size={13} /></a>
						{/if}
					</td>
				</tr>
			{/each}
		</tbody></table></div>
		<div class="pagination">
			<div>
				<strong>{Math.min(data.page * data.pageSize, data.total) || 0}</strong> - <strong>{Math.min((data.page - 1) * data.pageSize + data.rows.length, data.total)}</strong> of <strong>{data.total}</strong>
			</div>
			<div>
				{#if data.page > 1}<a href={pageUrl(data.page - 1)}>Previous</a>{/if}
				{#if data.page < data.totalPages}<a href={pageUrl(data.page + 1)}>Next</a>{/if}
			</div>
		</div>
	{:else}
		<div class="empty-state"><strong>No warnings found</strong>Issue the first warning, or adjust the filters.</div>
	{/if}
</section>

<style>
	.table-status { width: 120px; }
</style>