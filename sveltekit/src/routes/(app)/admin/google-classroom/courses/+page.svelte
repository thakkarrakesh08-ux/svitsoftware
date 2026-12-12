<script lang="ts">
	import { page } from '$app/stores';
	import type { GCListCoursesResponse, GCCourseWithMapping } from '#lib/shared/google-classroom';

	let { data } = $props();

	let searchQuery = $state('');
	let selectedCourse = $state<GCCourseWithMapping | null>(null);
	let showMapModal = $state(false);
	let currentPage = $state(1);
	const pageSize = 20;

	const filteredCourses = $derived(
		data.courses.filter(course =>
			course.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
			course.courseState.toLowerCase().includes(searchQuery.toLowerCase())
		)
	);

	const paginatedCourses = $derived(
		filteredCourses.slice((currentPage - 1) * pageSize, currentPage * pageSize)
	);

	const totalPages = $derived(Math.ceil(filteredCourses.length / pageSize));

	const getStateBadge = (state: string) => {
		const badges: Record<string, string> = {
			ACTIVE: 'badge-success',
			ARCHIVED: 'badge-warning',
			PROVISIONED: 'badge-info',
			DECLINED: 'badge-error'
		};
		return badges[state] || 'badge-neutral';
	};

	function openMapModal(course: GCCourseWithMapping) {
		selectedCourse = course;
		showMapModal = true;
	}

	function closeMapModal() {
		showMapModal = false;
		selectedCourse = null;
	}
</script>

<div class="container mx-auto p-6">
	<div class="flex justify-between items-center mb-6">
		<div>
			<h1 class="text-3xl font-bold">Google Classroom Courses</h1>
			<p class="text-base-content/70">View and manage synced courses from Google Classroom</p>
		</div>
		<div class="flex gap-2">
			<button class="btn btn-primary" onclick={() => window.location.reload()}>
				<svg class="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
					<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
				</svg>
				Refresh
			</button>
			<a href="/admin/google-classroom/mappings" class="btn btn-outline">Manage Mappings</a>
		</div>
	</div>

	{#if data.syncResult}
		<div class="alert alert-info mb-6" role="alert">
			<svg class="w-5 h-5 shrink-0" fill="currentColor" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clip-rule="evenodd" /></svg>
			<span>Last sync: {data.syncResult.success ? 'Successful' : 'Failed'} - {data.syncResult.message}</span>
		</div>
	{/if}

	<div class="card bg-base-100 shadow-xl mb-6">
		<div class="card-body">
			<div class="flex justify-between items-center mb-4">
				<h2 class="card-title">Sync Courses</h2>
				<form method="POST" action="?/sync" class="flex gap-2">
					<select name="integration_id" class="select select-bordered" required>
						<option value="">Select Integration</option>
						{#each data.integrations as int}
							<option value={int.id} selected={int.id === data.selectedIntegrationId}>{int.connected_email} ({int.connection_scope})</option>
						{/each}
					</select>
					<button type="submit" class="btn btn-primary">Sync Now</button>
				</form>
			</div>
		</div>
	</div>

	<div class="card bg-base-100 shadow-xl">
		<div class="card-body">
			<div class="flex justify-between items-center mb-4">
				<div class="form-control w-64">
					<input
						type="text"
						placeholder="Search courses..."
						class="input input-bordered"
						bind:value={searchQuery}
					/>
				</div>
				<span class="text-base-content/60">{filteredCourses.length} courses found</span>
			</div>

			{#if paginatedCourses.length === 0}
				<div class="text-center py-12">
					<svg class="w-16 h-16 mx-auto text-base-content/30 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z" />
					</svg>
					<p class="text-base-content/70">No courses found</p>
				</div>
			{:else}
				<div class="overflow-x-auto">
					<table class="table table-zebra w-full">
						<thead>
							<tr>
								<th>Course Name</th>
								<th>Section</th>
								<th>State</th>
								<th>Term</th>
								<th>Students</th>
								<th>Teacher</th>
								<th>Mapped</th>
								<th>Actions</th>
							</tr>
						</thead>
						<tbody>
							{#each paginatedCourses as course}
								<tr>
									<td class="font-medium">{course.name}</td>
									<td>{course.section || '-'}</td>
									<td><span class="badge {getStateBadge(course.courseState)}">{course.courseState}</span></td>
									<td>{course.term || '-'}</td>
									<td>{course.studentCount || 0}</td>
									<td>{course.teacherName || 'Unknown'}</td>
									<td>
										{#if course.mapping}
											<span class="badge badge-success">Yes</span>
										{:else}
											<span class="badge badge-ghost">No</span>
										{/if}
									</td>
									<td>
										<div class="flex gap-1">
											<button
												class="btn btn-sm btn-ghost"
												onclick={() => openMapModal(course)}
											>
												<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
													<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
												</svg>
											</button>
											<a href="/admin/google-classroom/courses/{course.id}" class="btn btn-sm btn-ghost">
												<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
													<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
													<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
												</svg>
											</a>
										</div>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>

				{#if totalPages > 1}
					<div class="flex justify-center mt-4 gap-2">
						<button
							class="btn btn-sm btn-outline"
							disabled={currentPage === 1}
							onclick={() => currentPage--}
						>
							Previous
						</button>
						<span class="flex items-center px-3">
							Page {currentPage} of {totalPages}
						</span>
						<button
							class="btn btn-sm btn-outline"
							disabled={currentPage === totalPages}
							onclick={() => currentPage++}
						>
							Next
						</button>
					</div>
				{/if}
			{/if}
		</div>
	</div>

	{#if showMapModal && selectedCourse}
		<div class="modal modal-open fixed inset-0 z-50 flex items-center justify-center">
			<div class="modal-box w-11/12 max-w-2xl">
				<h3 class="font-bold text-lg mb-4">Map Course: {selectedCourse.name}</h3>
				<form method="POST" action="?/map">
					<input type="hidden" name="google_course_id" value={selectedCourse.id} />
					<input type="hidden" name="integration_id" value={data.selectedIntegrationId} />
					<div class="form-control mb-4">
						<label class="label"><span class="label-text">ERP Subject</span></label>
						<select name="erp_subject_id" class="select select-bordered w-full" required>
							<option value="">Select subject...</option>
							{#each data.subjects as subject}
								<option value={subject.id}>{subject.code} - {subject.name}</option>
							{/each}
						</select>
					</div>
					<div class="form-control mb-4">
						<label class="label"><span class="label-text">ERP Faculty</span></label>
						<select name="erp_faculty_id" class="select select-bordered w-full" required>
							<option value="">Select faculty...</option>
							{#each data.faculty as f}
								<option value={f.id}>{f.employee_id} - {f.first_name} {f.last_name}</option>
							{/each}
						</select>
					</div>
					<div class="form-control mb-4">
						<label class="label"><span class="label-text">Academic Year</span></label>
						<select name="academic_year_id" class="select select-bordered w-full" required>
							<option value="">Select academic year...</option>
							{#each data.academicYears as ay}
								<option value={ay.id}>{ay.name}</option>
							{/each}
						</select>
					</div>
					<div class="form-control mb-4">
						<label class="label"><span class="label-text">Semester</span></label>
						<select name="semester_id" class="select select-bordered w-full" required>
							<option value="">Select semester...</option>
							{#each data.semesters as sem}
								<option value={sem.id}>{sem.name}</option>
							{/each}
						</select>
					</div>
					<div class="form-control mb-4">
						<label class="label"><span class="label-text">Division</span></label>
						<select name="division_id" class="select select-bordered w-full" required>
							<option value="">Select division...</option>
							{#each data.divisions as div}
								<option value={div.id}>{div.name}</option>
							{/each}
						</select>
					</div>
					<div class="modal-action">
						<button type="button" class="btn" onclick={closeMapModal}>Cancel</button>
						<button type="submit" class="btn btn-primary">Create Mapping</button>
					</div>
				</form>
			</div>
			<form method="POST" action="?/close-modal" class="modal-backdrop" onsubmit={closeMapModal}>
				<button type="submit">Close</button>
			</form>
		</div>
	{/if}
</div>