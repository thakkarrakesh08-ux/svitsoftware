<script lang="ts">
	import { page } from '$app/stores';
	import type { GCCourseMapping } from '#lib/shared/google-classroom';

	let { data } = $props();

	let searchQuery = $state('');
	let showCreateModal = $state(false);
	let editingMapping = $state<GCCourseMapping | null>(null);
	let currentPage = $state(1);
	const pageSize = 20;

	const filteredMappings = $derived(
		data.mappings.filter(m =>
			m.subject_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
			m.faculty_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
			m.google_course_name?.toLowerCase().includes(searchQuery.toLowerCase())
		)
	);

	const paginatedMappings = $derived(
		filteredMappings.slice((currentPage - 1) * pageSize, currentPage * pageSize)
	);

	const totalPages = $derived(Math.ceil(filteredMappings.length / pageSize));

	const getStatusBadge = (status: string) => {
		const badges: Record<string, string> = {
			active: 'badge-success',
			inactive: 'badge-warning',
			archived: 'badge-neutral'
		};
		return badges[status] || 'badge-neutral';
	};

	function openCreateModal() {
		editingMapping = null;
		showCreateModal = true;
	}

	function openEditModal(mapping: GCCourseMapping) {
		editingMapping = mapping;
		showCreateModal = true;
	}

	function closeModal() {
		showCreateModal = false;
		editingMapping = null;
	}
</script>

<div class="container mx-auto p-6">
	<div class="flex justify-between items-center mb-6">
		<div>
			<h1 class="text-3xl font-bold">Course Mappings</h1>
			<p class="text-base-content/70">Manage mappings between Google Classroom courses and ERP subjects</p>
		</div>
		<button class="btn btn-primary" onclick={openCreateModal}>
			<svg class="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
				<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4" />
			</svg>
			Create Mapping
		</button>
	</div>

	<div class="card bg-base-100 shadow-xl mb-6">
		<div class="card-body">
			<div class="flex justify-between items-center mb-4">
				<h2 class="card-title">Sync Mappings</h2>
				<form method="POST" action="?/sync" class="flex gap-2">
					<select name="integration_id" class="select select-bordered" required>
						<option value="">Select Integration</option>
						{#each data.integrations as int}
							<option value={int.id} selected={int.id === data.selectedIntegrationId}>{int.connected_email} ({int.connection_scope})</option>
						{/each}
					</select>
					<button type="submit" class="btn btn-primary">Sync Mappings</button>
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
						placeholder="Search mappings..."
						class="input input-bordered"
						bind:value={searchQuery}
					/>
				</div>
				<span class="text-base-content/60">{filteredMappings.length} mappings found</span>
			</div>

			{#if paginatedMappings.length === 0}
				<div class="text-center py-12">
					<svg class="w-16 h-16 mx-auto text-base-content/30 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
					</svg>
					<p class="text-base-content/70">No mappings found</p>
					<p class="text-sm text-base-content/50 mt-1">Create a mapping to link Google Classroom courses with ERP subjects</p>
				</div>
			{:else}
				<div class="overflow-x-auto">
					<table class="table table-zebra w-full">
						<thead>
							<tr>
								<th>Google Course</th>
								<th>ERP Subject</th>
								<th>Faculty</th>
								<th>Academic Year</th>
								<th>Semester</th>
								<th>Division</th>
								<th>Sync Settings</th>
								<th>Status</th>
								<th>Actions</th>
							</tr>
						</thead>
						<tbody>
							{#each paginatedMappings as mapping}
								<tr>
									<td class="font-medium">{mapping.google_course_name}</td>
									<td>{mapping.subject_code} - {mapping.subject_name}</td>
									<td>{mapping.faculty_name}</td>
									<td>{mapping.academic_year_name}</td>
									<td>{mapping.semester_name}</td>
									<td>{mapping.division_name}</td>
									<td>
										<div class="flex gap-2 text-sm">
											<span class="badge {mapping.sync_assignments ? 'badge-success' : 'badge-ghost'}">Assignments</span>
											<span class="badge {mapping.sync_submissions ? 'badge-success' : 'badge-ghost'}">Submissions</span>
											<span class="badge {mapping.sync_grades ? 'badge-success' : 'badge-ghost'}">Grades</span>
											<span class="badge {mapping.sync_announcements ? 'badge-success' : 'badge-ghost'}">Announcements</span>
											<span class="badge {mapping.sync_materials ? 'badge-success' : 'badge-ghost'}">Materials</span>
										</div>
									</td>
									<td><span class="badge {getStatusBadge(mapping.mapping_status)}">{mapping.mapping_status}</span></td>
									<td>
										<div class="flex gap-1">
											<button
												class="btn btn-sm btn-ghost"
												onclick={() => openEditModal(mapping)}
											>
												<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
													<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
												</svg>
											</button>
											<form method="POST" action="?/delete" class="inline" onsubmit={e => confirm('Delete this mapping?') || e.preventDefault()}>
												<input type="hidden" name="mapping_id" value={mapping.id} />
												<button type="submit" class="btn btn-sm btn-ghost text-error">
													<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
														<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
													</svg>
												</button>
											</form>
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

	{#if showCreateModal}
		<div class="modal modal-open fixed inset-0 z-50 flex items-center justify-center">
			<div class="modal-box w-11/12 max-w-2xl">
				<h3 class="font-bold text-lg mb-4">{editingMapping ? 'Edit Mapping' : 'Create Mapping'}</h3>
				<form method="POST" action="?/{editingMapping ? 'update' : 'create'}">
					{#if editingMapping}
						<input type="hidden" name="mapping_id" value={editingMapping.id} />
					{:else}
						<input type="hidden" name="integration_id" value={data.selectedIntegrationId} />
					{/if}
					<div class="grid gap-4 md:grid-cols-2 mb-4">
						<div class="form-control">
							<label class="label"><span class="label-text">Google Course *</span></label>
							<select name="google_course_id" class="select select-bordered w-full" required disabled={editingMapping}>
								<option value="">Select course...</option>
								{#each data.availableCourses as course}
									<option value={course.id} selected={editingMapping?.google_course_id === course.id}>{course.name} ({course.section})</option>
								{/each}
							</select>
						</div>
						<div class="form-control">
							<label class="label"><span class="label-text">ERP Subject *</span></label>
							<select name="erp_subject_id" class="select select-bordered w-full" required disabled={editingMapping}>
								<option value="">Select subject...</option>
								{#each data.subjects as subject}
									<option value={subject.id} selected={editingMapping?.erp_subject_id === subject.id}>{subject.code} - {subject.name}</option>
								{/each}
							</select>
						</div>
						<div class="form-control">
							<label class="label"><span class="label-text">ERP Faculty *</span></label>
							<select name="erp_faculty_id" class="select select-bordered w-full" required>
								<option value="">Select faculty...</option>
								{#each data.faculty as f}
									<option value={f.id} selected={editingMapping?.erp_faculty_id === f.id}>{f.employee_id} - {f.first_name} {f.last_name}</option>
								{/each}
							</select>
						</div>
						<div class="form-control">
							<label class="label"><span class="label-text">Academic Year *</span></label>
							<select name="academic_year_id" class="select select-bordered w-full" required>
								<option value="">Select academic year...</option>
								{#each data.academicYears as ay}
									<option value={ay.id} selected={editingMapping?.academic_year_id === ay.id}>{ay.name}</option>
								{/each}
							</select>
						</div>
						<div class="form-control">
							<label class="label"><span class="label-text">Semester *</span></label>
							<select name="semester_id" class="select select-bordered w-full" required>
								<option value="">Select semester...</option>
								{#each data.semesters as sem}
									<option value={sem.id} selected={editingMapping?.semester_id === sem.id}>{sem.name}</option>
								{/each}
							</select>
						</div>
						<div class="form-control">
							<label class="label"><span class="label-text">Division *</span></label>
							<select name="division_id" class="select select-bordered w-full" required>
								<option value="">Select division...</option>
								{#each data.divisions as div}
									<option value={div.id} selected={editingMapping?.division_id === div.id}>{div.name}</option>
								{/each}
							</select>
						</div>
					</div>

					<fieldset class="fieldset mb-4">
						<legend class="fieldset-legend">Sync Options</legend>
						<div class="grid grid-cols-2 gap-4">
							<label class="label cursor-pointer justify-start gap-2">
								<input type="checkbox" name="sync_assignments" class="checkbox checkbox-primary" checked={editingMapping?.sync_assignments ?? true} />
								<span class="label-text">Sync Assignments</span>
							</label>
							<label class="label cursor-pointer justify-start gap-2">
								<input type="checkbox" name="sync_submissions" class="checkbox checkbox-primary" checked={editingMapping?.sync_submissions ?? true} />
								<span class="label-text">Sync Submissions</span>
							</label>
							<label class="label cursor-pointer justify-start gap-2">
								<input type="checkbox" name="sync_grades" class="checkbox checkbox-primary" checked={editingMapping?.sync_grades ?? true} />
								<span class="label-text">Sync Grades</span>
							</label>
							<label class="label cursor-pointer justify-start gap-2">
								<input type="checkbox" name="sync_announcements" class="checkbox checkbox-primary" checked={editingMapping?.sync_announcements ?? true} />
								<span class="label-text">Sync Announcements</span>
							</label>
							<label class="label cursor-pointer justify-start gap-2">
								<input type="checkbox" name="sync_materials" class="checkbox checkbox-primary" checked={editingMapping?.sync_materials ?? true} />
								<span class="label-text">Sync Materials</span>
							</label>
							<label class="label cursor-pointer justify-start gap-2">
								<input type="checkbox" name="auto_create_students" class="checkbox checkbox-primary" checked={editingMapping?.auto_create_students ?? false} />
								<span class="label-text">Auto-create Students</span>
							</label>
						</div>
					</fieldset>

					<div class="form-control mb-4">
						<label class="label"><span class="label-text">Grade Mapping</span></label>
						<select name="grade_mapping_mode" class="select select-bordered w-full max-w-xs">
							<option value="percentage" selected={editingMapping?.grade_mapping_mode === 'percentage'}>Percentage (0-100)</option>
							<option value="points" selected={editingMapping?.grade_mapping_mode === 'points'}>Points (0-max)</option>
							<option value="letter" selected={editingMapping?.grade_mapping_mode === 'letter'}>Letter Grades</option>
							<option value="pass_fail" selected={editingMapping?.grade_mapping_mode === 'pass_fail'}>Pass/Fail</option>
						</select>
					</div>

					<div class="modal-action">
						<button type="button" class="btn" onclick={closeModal}>Cancel</button>
						<button type="submit" class="btn btn-primary">{editingMapping ? 'Update' : 'Create'}</button>
					</div>
				</form>
			</div>
			<form method="POST" action="?/close-modal" class="modal-backdrop" onsubmit={closeModal}>
				<button type="submit">Close</button>
			</form>
		</div>
	{/if}
</div>