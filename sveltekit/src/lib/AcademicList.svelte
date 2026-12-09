<script lang="ts">
	import {
		ArrowUpRight,
		CheckCircle2,
		Download,
		Pencil,
		Plus,
		Search,
		Upload,
		XCircle
	} from '@lucide/svelte';
	import type { AcademicListData } from '#lib/server/academic-management';

	let {
		data
	}: {
		data: AcademicListData & { success?: string | null };
	} = $props();

	function pageHref(page: number) {
		const params = new URLSearchParams();
		if (data.filters.q) params.set('q', data.filters.q);
		if (data.filters.status !== 'all') params.set('status', data.filters.status);
		if (data.filters.college_id) params.set('college_id', data.filters.college_id);
		params.set('page', String(page));
		return `${data.route}?${params.toString()}`;
	}

	const successLabel: Record<string, string> = {
		created: 'Record created successfully.',
		updated: 'Record updated successfully.',
		activated: 'Record activated.',
		deactivated: 'Record deactivated.',
		imported: 'Import completed successfully.'
	};
</script>

<section class="page-heading">
	<div>
		<p class="eyebrow">ACADEMIC STRUCTURE</p>
		<h1>{data.title}</h1>
		<p>{data.description}</p>
	</div>
	<div class="heading-actions">
		<a class="secondary-button" href="/admin/academic-structure/import?entity={data.entity}"><Upload size={15} /> Bulk import</a>
		<a class="primary-button" href="{data.route}/new"><Plus size={15} /> Add {data.singular.toLowerCase()}</a>
	</div>
</section>

{#if data.success && successLabel[data.success]}
	<div class="alert success-banner" role="status">{successLabel[data.success]}</div>
{/if}

<section class="stats-grid compact-stats">
	<article class="stat-card">
		<div class="stat-top"><span class="stat-icon"><CheckCircle2 size={18} /></span><span class="stat-caption">Total</span></div>
		<p class="stat-value">{data.counts.total.toLocaleString()}</p>
		<p class="stat-label">All records</p>
	</article>
	<article class="stat-card">
		<div class="stat-top"><span class="stat-icon green"><CheckCircle2 size={18} /></span><span class="stat-caption">Live</span></div>
		<p class="stat-value">{data.counts.active.toLocaleString()}</p>
		<p class="stat-label">Active</p>
	</article>
	<article class="stat-card">
		<div class="stat-top"><span class="stat-icon red"><XCircle size={18} /></span><span class="stat-caption">Hidden</span></div>
		<p class="stat-value">{data.counts.inactive.toLocaleString()}</p>
		<p class="stat-label">Inactive</p>
	</article>
</section>

<section class="panel">
	<header class="panel-header">
		<div><h2>Directory</h2><p>{data.totalRows.toLocaleString()} matching records</p></div>
		<div class="panel-tools">
			<a class="panel-action" href="/admin/academic-structure/export.csv?entity={data.entity}"><Download size={14} /> CSV</a>
			<a class="panel-action" href="/admin/academic-structure/export.xls?entity={data.entity}"><Download size={14} /> Excel</a>
			<a class="panel-action" href="/admin/academic-structure"><ArrowUpRight size={14} /> Structure view</a>
		</div>
	</header>

	<form class="manager-filters" method="GET" action={data.route}>
		<label class="filter-search">
			<Search size={16} />
			<input name="q" value={data.filters.q} placeholder="Search code or name" aria-label="Search records" />
		</label>
		<label>
			<span class="sr-only">Status</span>
			<select name="status" value={data.filters.status}>
				<option value="all">All statuses</option>
				<option value="active">Active only</option>
				<option value="inactive">Inactive only</option>
			</select>
		</label>
		<label>
			<span class="sr-only">College</span>
			<select name="college_id" value={data.filters.college_id}>
				<option value="">All colleges</option>
				{#each data.colleges as college (college.id)}
					<option value={college.id}>{college.label}</option>
				{/each}
			</select>
		</label>
		<button class="secondary-button" type="submit">Apply filters</button>
		{#if data.filters.q || data.filters.status !== 'all' || data.filters.college_id}
			<a class="text-link" href={data.route}>Reset</a>
		{/if}
	</form>

	{#if data.rows.length}
		<div class="table-wrap">
			<table class="manager-table">
				<thead>
					<tr>
						{#each data.columns as column (column)}<th>{column}</th>{/each}
						<th class="actions-column">Actions</th>
					</tr>
				</thead>
				<tbody>
					{#each data.rows as row (row.id)}
						<tr>
							{#each row.cells as cell, index (index)}
								<td>
									{#if index === 0}
										<strong>{cell}</strong>
										{#if row.subtitle}<small class="cell-subtitle">{row.subtitle}</small>{/if}
									{:else if cell === 'Active'}
										<span class="status-pill active">Active</span>
									{:else if cell === 'Inactive'}
										<span class="status-pill inactive">Inactive</span>
									{:else}
										{cell}
									{/if}
								</td>
							{/each}
							<td class="row-actions">
								<a class="icon-button" href={row.editHref} aria-label={`Edit ${row.title}`} title="Edit"><Pencil size={15} /></a>
								<form method="POST" action="?/toggle">
									<input type="hidden" name="id" value={row.id} />
									<input type="hidden" name="return_to" value="list" />
									<input type="hidden" name="next_active" value={String(!row.isActive)} />
									<button class="icon-button" type="submit" title={row.isActive ? 'Deactivate' : 'Activate'} aria-label={row.isActive ? `Deactivate ${row.title}` : `Activate ${row.title}`}>
										{#if row.isActive}<XCircle size={15} />{:else}<CheckCircle2 size={15} />{/if}
									</button>
								</form>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>

		{#if data.totalPages > 1}
			<nav class="pagination" aria-label="Pagination">
				{#if data.page > 1}<a class="secondary-button" href={pageHref(data.page - 1)}>Previous</a>{/if}
				<span>Page {data.page} of {data.totalPages}</span>
				{#if data.page < data.totalPages}<a class="secondary-button" href={pageHref(data.page + 1)}>Next</a>{/if}
			</nav>
		{/if}
	{:else}
		<div class="empty-state">
			<strong>No {data.title.toLowerCase()} found</strong>
			Adjust the filters or add a new {data.singular.toLowerCase()}.
		</div>
	{/if}
</section>
