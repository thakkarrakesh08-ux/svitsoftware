<script lang="ts">
	import { ChevronLeft, ChevronRight, Eye, Filter, Plus, Search } from '@lucide/svelte';
	import { page } from '$app/state';
	import { STUDENT_GENDERS, STUDENT_STATUSES, studentStatusClass, studentStatusLabel } from '#lib/students';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let successMessage = $derived(page.url.searchParams.get('success'));

	function successText(value: string | null) {
		switch (value) {
			case 'created': return 'Student added successfully.';
			case 'deleted': return 'Student deleted.';
			case 'status': return 'Student status updated.';
			case 'promoted': return 'Students promoted.';
			case 'transferred': return 'Students transferred.';
			default: return '';
		}
	}

	function queryHref(pageNumber: number) {
		const params = new URLSearchParams();
		for (const [key, value] of Object.entries(data.filters)) {
			if (key !== 'page' && value && value !== 'all') params.set(key, String(value));
		}
		params.set('page', String(pageNumber));
		return `/admin/students?${params}`;
	}
</script>

<svelte:head>
	<title>Students | SVIT CAMPUS360</title>
	<meta name="description" content="Student master records for this university." />
</svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">STUDENT MASTER</p>
		<h1>Students</h1>
		<p>Student records, placements and lifecycle status within {data.university.name}.</p>
	</div>
	<a class="primary-button" href="/admin/students/new"><Plus size={16} /> Add New Student</a>
</section>

{#if successMessage}
	<div class="success error-banner" role="status">{successText(successMessage)}</div>
{/if}

<section class="college-count-grid" aria-label="Student counts">
	<div class="count-card"><span>Total students</span><strong>{data.summary.total.toLocaleString()}</strong></div>
	<div class="count-card"><span>Active</span><strong class="count-active">{data.summary.active.toLocaleString()}</strong></div>
	<div class="count-card"><span>New admissions (month)</span><strong>{data.summary.new_admissions.toLocaleString()}</strong></div>
</section>

<section class="panel college-directory">
	<header class="panel-header">
		<div><h2>Student directory</h2><p>Search by name, code, enrollment, roll or mobile.</p></div>
	</header>

	<form class="filter-toolbar" method="GET" action="/admin/students">
		<label class="search-field"><Search size={16} /><input name="q" value={data.filters.q} placeholder="Search student…" aria-label="Search students" /></label>
		<label class="filter-field"><Filter size={15} />
			<select name="college_id" value={data.filters.college_id} aria-label="Filter by college">
				<option value="">All colleges</option>
				{#each data.options.colleges as option (option.id)}<option value={option.id}>{option.label}</option>{/each}
			</select>
		</label>
		<label class="filter-field">
			<select name="programme_id" value={data.filters.programme_id} aria-label="Filter by programme">
				<option value="">All programmes</option>
				{#each data.options.programmes as option (option.id)}<option value={option.id}>{option.label}</option>{/each}
			</select>
		</label>
		<label class="filter-field">
			<select name="branch_id" value={data.filters.branch_id} aria-label="Filter by branch">
				<option value="">All branches</option>
				{#each data.options.branches as option (option.id)}<option value={option.id}>{option.label}</option>{/each}
			</select>
		</label>
		<label class="filter-field">
			<select name="semester_id" value={data.filters.semester_id} aria-label="Filter by semester">
				<option value="">All semesters</option>
				{#each data.options.semesters as option (option.id)}<option value={option.id}>{option.label}</option>{/each}
			</select>
		</label>
		<label class="filter-field">
			<select name="status" value={data.filters.status} aria-label="Filter by status">
				<option value="all">All statuses</option>
				{#each STUDENT_STATUSES as status (status.value)}<option value={status.value}>{status.label}</option>{/each}
			</select>
		</label>
		<label class="filter-field">
			<select name="gender" value={data.filters.gender} aria-label="Filter by gender">
				<option value="all">All genders</option>
				{#each STUDENT_GENDERS as gender (gender.value)}<option value={gender.value}>{gender.label}</option>{/each}
			</select>
		</label>
		<button class="secondary-button filter-submit" type="submit">Apply filters</button>
	</form>

	{#if data.rows.length}
		<div class="table-wrap">
			<table class="manager-table">
				<thead><tr><th>Student</th><th>Code / Roll</th><th>College</th><th>Programme · Branch</th><th>Semester · Division</th><th>Status</th><th>Actions</th></tr></thead>
				<tbody>
					{#each data.rows as student (student.id)}
						<tr>
							<td><strong>{student.full_name}</strong><small class="cell-subtitle">{student.mobile_number ?? ''}</small></td>
							<td class="code-text">{student.student_code ?? '—'}<small class="cell-subtitle">Roll {student.roll_number}</small></td>
							<td>{student.college_name ?? '—'}</td>
							<td>{student.programme_name ?? '—'}<small class="cell-subtitle">{student.branch_name ?? ''}</small></td>
							<td>{student.semester_name ?? '—'}<small class="cell-subtitle">{student.division_name ?? ''}</small></td>
							<td><span class="status-pill" class:active={studentStatusClass(student.status) === 'active'} class:inactive={studentStatusClass(student.status) !== 'active'}>{studentStatusLabel(student.status)}</span></td>
							<td><div class="table-actions"><a class="icon-button" href={`/admin/students/${student.id}`} aria-label={`View ${student.full_name}`} title="View"><Eye size={15} /></a></div></td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<div class="empty-state"><strong>{data.summary.total ? 'No matching students' : 'No students registered'}</strong>{data.summary.total ? 'Adjust your search or filters.' : 'Add your first student to this university.'}</div>
	{/if}

	<footer class="pagination">
		<span>Showing {data.totalRows ? ((data.page - 1) * data.pageSize + 1) : 0}–{Math.min(data.page * data.pageSize, data.totalRows)} of {data.totalRows.toLocaleString()} matching students</span>
		<div>
			<a class:disabled={data.page <= 1} href={queryHref(Math.max(1, data.page - 1))}><ChevronLeft size={16} /> Previous</a>
			<span>Page {data.page} of {data.totalPages}</span>
			<a class:disabled={data.page >= data.totalPages} href={queryHref(Math.min(data.totalPages, data.page + 1))}>Next <ChevronRight size={16} /></a>
		</div>
	</footer>
</section>
