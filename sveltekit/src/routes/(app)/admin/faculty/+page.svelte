<script lang="ts">
	import { ChevronLeft, ChevronRight, Pencil, Plus, Search } from '@lucide/svelte';
	import { page } from '$app/state';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let successMessage = $derived(page.url.searchParams.get('success'));

	function successText(value: string | null) {
		switch (value) {
			case 'created': return 'Faculty member added.';
			case 'status': return 'Faculty status updated.';
			default: return '';
		}
	}

	function queryHref(pageNumber: number) {
		const params = new URLSearchParams();
		for (const [key, value] of Object.entries(data.filters)) {
			if (key !== 'page' && value && value !== 'all') params.set(key, String(value));
		}
		params.set('page', String(pageNumber));
		return `/admin/faculty?${params}`;
	}

	function exportHref() {
		const params = new URLSearchParams();
		for (const [key, value] of Object.entries(data.filters)) {
			if (key !== 'page' && value && value !== 'all') params.set(key, String(value));
		}
		return `/admin/faculty/export.csv?${params}`;
	}
</script>

<svelte:head>
	<title>Faculty | SVIT CAMPUS360</title>
	<meta name="description" content="Faculty master records for this university." />
</svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">FACULTY MASTER</p>
		<h1>Faculty</h1>
		<p>Teaching staff records, designations and employment status within {data.university.name}.</p>
	</div>
	<a class="primary-button" href="/admin/faculty/new"><Plus size={16} /> Add New Faculty</a>
</section>

{#if form?.error}<div class="alert error-banner" role="alert">{form.error}</div>{/if}
{#if successMessage}<div class="success error-banner" role="status">{successText(successMessage)}</div>{/if}

<section class="panel college-directory">
	<header class="panel-header">
		<div><h2>Faculty directory</h2><p>Search by name, employee code, email or mobile.</p></div>
	</header>

	<form class="filter-toolbar" method="GET" action="/admin/faculty">
		<label class="search-field"><Search size={16} /><input name="q" value={data.filters.q} placeholder="Search faculty…" aria-label="Search faculty" /></label>
		<label class="filter-field">
			<select name="college_id" value={data.filters.college_id} aria-label="Filter by college">
				<option value="">All colleges</option>
				{#each data.options.colleges as college (college.id)}<option value={college.id}>{college.college_name}</option>{/each}
			</select>
		</label>
		<label class="filter-field">
			<select name="designation_id" value={data.filters.designation_id} aria-label="Filter by designation">
				<option value="">All designations</option>
				{#each data.options.allDesignations as d (d.id)}<option value={d.id}>{d.name}{d.college_id ? ' (college)' : ''}</option>{/each}
			</select>
		</label>
		<label class="filter-field">
			<select name="employment_type_id" value={data.filters.employment_type_id} aria-label="Filter by employment type">
				<option value="">All employment types</option>
				{#each data.options.allEmploymentTypes as t (t.id)}<option value={t.id}>{t.name}{t.college_id ? ' (college)' : ''}</option>{/each}
			</select>
		</label>
		<label class="filter-field">
			<select name="status" value={data.filters.status} aria-label="Filter by status">
				<option value="all">All statuses</option>
				{#each data.statuses as status (status)}<option value={status}>{status}</option>{/each}
			</select>
		</label>
		<button class="secondary-button filter-submit" type="submit">Apply filters</button>
		<a class="secondary-button" href={exportHref()}>Export CSV</a>
	</form>

	{#if data.rows.length}
		<div class="table-wrap">
			<table class="manager-table faculty-master-table">
				<thead><tr><th>Faculty</th><th>Employee code</th><th>College</th><th>Department</th><th class="faculty-detail-column">Designation</th><th class="faculty-detail-column">Employment type</th><th>Status</th><th>Actions</th></tr></thead>
				<tbody>
					{#each data.rows as faculty (faculty.id)}
						<tr>
							<td>
								<strong>{String(faculty.full_name ?? faculty.first_name ?? '—')}</strong>
								<small class="cell-subtitle">{String(faculty.official_email ?? faculty.personal_email ?? faculty.mobile_number ?? '')}</small>
								<small class="cell-subtitle faculty-employment-summary">
									Designation: {faculty.designation_name ?? '—'} · Employment type: {faculty.employment_type_name ?? '—'}
								</small>
							</td>
							<td class="code-text">{String(faculty.employee_code ?? '—')}</td>
							<td>{faculty.college_name ?? '—'}</td>
							<td>{faculty.department_name ?? '—'}</td>
							<td class="faculty-detail-column">{faculty.designation_name ?? '—'}</td>
							<td class="faculty-detail-column">{faculty.employment_type_name ?? '—'}</td>
							<td><span class="status-pill" class:active={faculty.employment_status === 'Active'} class:inactive={faculty.employment_status !== 'Active'}>{String(faculty.employment_status)}</span></td>
							<td>
								<div class="table-actions">
									<a class="icon-button" href={`/admin/faculty/${faculty.id}/edit`} aria-label={`Edit ${String(faculty.full_name ?? 'faculty')}`} title="Edit"><Pencil size={15} /></a>
									<form method="POST" action="?/setStatus">
										<input type="hidden" name="id" value={faculty.id} />
										<select name="employment_status" aria-label="Set status" onchange={(e) => e.currentTarget.form?.requestSubmit()} style="min-height:31px;border-radius:7px;border:1px solid #e1e6ee;background:#f1f4f8;font-size:10px">
											{#each data.statuses as status (status)}<option value={status} selected={status === faculty.employment_status}>{status}</option>{/each}
										</select>
									</form>
								</div>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<div class="empty-state"><strong>{data.totalRows ? 'No matching faculty' : 'No faculty records yet'}</strong>{data.totalRows ? 'Adjust your search or filters.' : 'Add your first faculty member. Designations and employment types can be created below the form.'}</div>
	{/if}

	<footer class="pagination">
		<span>Showing {data.totalRows ? ((data.page - 1) * data.pageSize + 1) : 0}–{Math.min(data.page * data.pageSize, data.totalRows)} of {data.totalRows.toLocaleString()} matching faculty</span>
		<div>
			<a class:disabled={data.page <= 1} href={queryHref(Math.max(1, data.page - 1))}><ChevronLeft size={16} /> Previous</a>
			<span>Page {data.page} of {data.totalPages}</span>
			<a class:disabled={data.page >= data.totalPages} href={queryHref(Math.min(data.totalPages, data.page + 1))}>Next <ChevronRight size={16} /></a>
		</div>
	</footer>
</section>

<style>
	.faculty-employment-summary { display: none; }

	@media (max-width: 1200px) {
		.faculty-detail-column { display: none; }
		.faculty-employment-summary { display: block; }
	}
</style>
