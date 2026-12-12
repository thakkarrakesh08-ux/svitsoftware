<script lang="ts">
	import {
		Building2,
		ChevronLeft,
		ChevronRight,
		Download,
		Eye,
		Filter,
		Plus,
		Power,
		Search,
		SlidersHorizontal
	} from '@lucide/svelte';
	import { page } from '$app/state';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let successMessage = $derived(page.url.searchParams.get('success'));
	let warningMessage = $derived(page.url.searchParams.get('warning'));
	let currentQuery = $derived({
		q: data.filters.q,
		status: data.filters.status,
		city: data.filters.city,
		sort: data.filters.sort,
		direction: data.filters.direction
	});

	function successText(value: string | null) {
		switch (value) {
			case 'created': return 'College added successfully.';
			case 'updated': return 'College details saved.';
			case 'activated': return 'College activated.';
			case 'deactivated': return 'College deactivated.';
			default: return '';
		}
	}

	function queryHref(pageNumber: number) {
		const params = new URLSearchParams();
		for (const [key, value] of Object.entries(currentQuery)) {
			if (value && value !== 'all') params.set(key, value);
		}
		params.set('page', String(pageNumber));
		return `/admin/colleges?${params}`;
	}
</script>

<svelte:head>
	<title>Colleges | SVIT CAMPUS360</title>
	<meta name="description" content="Manage colleges within the current university." />
</svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">INSTITUTION MANAGEMENT</p>
		<h1>Colleges</h1>
		<p>Manage college records, branding and status within {data.university.name}.</p>
	</div>
	<a class="primary-button" href="/admin/colleges/new"><Plus size={16} /> Add New College</a>
</section>

{#if form?.error}
	<div class="alert error-banner" role="alert">{form.error}</div>
{:else if successMessage}
	<div class="success error-banner" role="status">{successText(successMessage)}</div>
{/if}
{#if warningMessage === 'logo-cleanup'}
	<div class="alert error-banner" role="status">College saved, but an older private logo needs manual cleanup from Supabase Storage.</div>
{/if}

<section class="college-count-grid" aria-label="College counts">
	<div class="count-card"><span>Total colleges</span><strong>{data.counts.total.toLocaleString()}</strong></div>
	<div class="count-card"><span>Active</span><strong class="count-active">{data.counts.active.toLocaleString()}</strong></div>
	<div class="count-card"><span>Inactive</span><strong class="count-inactive">{data.counts.inactive.toLocaleString()}</strong></div>
</section>

<section class="panel college-directory">
	<header class="panel-header">
		<div><h2>College directory</h2><p>Search and filter colleges registered to this university.</p></div>
		<a class="secondary-button" href={`/admin/colleges/export.csv?${new URLSearchParams(currentQuery)}`}>
			<Download size={15} /> Export CSV
		</a>
	</header>

	<form class="filter-toolbar" method="GET" action="/admin/colleges">
		<label class="search-field">
			<Search size={16} />
			<input name="q" value={data.filters.q} placeholder="Search name or college code" aria-label="Search college name or code" />
		</label>
		<label class="filter-field">
			<Filter size={15} />
			<select name="status" value={data.filters.status} aria-label="Filter by status">
				<option value="all">All statuses</option>
				<option value="active">Active</option>
				<option value="inactive">Inactive</option>
			</select>
		</label>
		<label class="filter-field">
			<Building2 size={15} />
			<input name="city" value={data.filters.city} placeholder="Filter by city" aria-label="Filter by city" />
		</label>
		<label class="filter-field sort-field">
			<SlidersHorizontal size={15} />
			<select name="sort" value={data.filters.sort} aria-label="Sort colleges">
				<option value="name">Name</option>
				<option value="code">Code</option>
				<option value="created">Created date</option>
			</select>
			<select name="direction" value={data.filters.direction} aria-label="Sort direction">
				<option value="asc">Ascending</option>
				<option value="desc">Descending</option>
			</select>
		</label>
		<button class="secondary-button filter-submit" type="submit">Apply filters</button>
	</form>

	{#if data.colleges.length}
		<div class="table-wrap">
			<table class="manager-table">
				<thead>
					<tr>
						<th>College name</th><th>Code</th><th>City</th><th>Contact email</th>
						<th>Principal</th><th>Status</th><th>Created</th><th>Actions</th>
					</tr>
				</thead>
				<tbody>
					{#each data.colleges as college (college.id)}
						<tr>
							<td>
								<div class="college-name">
									{#if college.logoUrl}
										<img class="college-list-logo" src={college.logoUrl} alt="" />
									{:else}
										<span class="college-symbol" style={`color:${college.primary_theme_color}`}><Building2 size={16} /></span>
									{/if}
									<span><strong>{college.college_name}</strong><small>{college.short_name ?? college.college_code}</small></span>
								</div>
							</td>
							<td class="code-text">{college.college_code}</td>
							<td>{college.city ?? '—'}</td>
							<td>{college.official_email ?? '—'}</td>
							<td>{college.principalName ?? 'Not assigned'}</td>
							<td><span class:active={college.is_active} class:inactive={!college.is_active} class="status-pill">{college.is_active ? 'Active' : 'Inactive'}</span></td>
							<td>{new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(college.created_at))}</td>
							<td>
								<div class="table-actions">
									<a class="icon-button" href={`/admin/colleges/${college.id}`} aria-label={`View ${college.college_name}`} title="View"><Eye size={15} /></a>
									<a class="icon-button" href={`/admin/colleges/${college.id}/edit`} aria-label={`Edit ${college.college_name}`} title="Edit"><SlidersHorizontal size={15} /></a>
									<form method="POST" action="?/setActive" onsubmit={(event) => {
										if (college.is_active && !window.confirm(`Deactivate ${college.college_name}? Existing academic records will be retained.`)) event.preventDefault();
									}}>
										<input type="hidden" name="id" value={college.id} />
										<input type="hidden" name="next_active" value={String(!college.is_active)} />
										<input type="hidden" name="return_to" value="list" />
										<button class:deactivate={college.is_active} class="icon-button" type="submit" aria-label={`${college.is_active ? 'Deactivate' : 'Activate'} ${college.college_name}`} title={college.is_active ? 'Deactivate college' : 'Activate college'}><Power size={15} /></button>
									</form>
								</div>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<div class="empty-state"><strong>{data.counts.total ? 'No matching colleges' : 'No colleges registered'}</strong>{data.counts.total ? 'Adjust your search or filters to see colleges.' : 'Add your first college to this university.'}</div>
	{/if}

	<footer class="pagination">
		<span>Showing {data.totalRows ? ((data.currentPage - 1) * data.pageSize + 1).toLocaleString() : 0}–{Math.min(data.currentPage * data.pageSize, data.totalRows).toLocaleString()} of {data.totalRows.toLocaleString()} matching colleges</span>
		<div>
			<a class:disabled={data.currentPage <= 1} href={queryHref(Math.max(1, data.currentPage - 1))} aria-label="Previous page"><ChevronLeft size={16} /> Previous</a>
			<span>Page {data.currentPage} of {data.totalPages}</span>
			<a class:disabled={data.currentPage >= data.totalPages} href={queryHref(Math.min(data.totalPages, data.currentPage + 1))} aria-label="Next page">Next <ChevronRight size={16} /></a>
		</div>
	</footer>
</section>
