<script lang="ts">
	import { page } from '$app/stores';

	let { data } = $props();
</script>

<div class="container mx-auto p-6">
	<div class="flex justify-between items-center mb-6">
		<h1 class="text-3xl font-bold">My Google Classroom</h1>
	</div>

	{#if !data.isConnected}
		<div class="card bg-base-100 shadow-xl">
			<div class="card-body text-center py-12">
				<svg class="w-16 h-16 mx-auto text-base-content/30 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
					<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
				</svg>
				<h2 class="card-title text-2xl">Google Classroom Not Connected</h2>
				<p class="text-base-content/70 mb-6">Your courses will appear here once your faculty connects Google Classroom for your subjects.</p>
				<div class="mt-6 p-4 bg-base-200 rounded-lg text-left">
					<h4 class="font-semibold mb-2">What you'll see when connected:</h4>
					<ul class="space-y-1 text-sm text-base-content/70">
						<li>• All your enrolled courses</li>
						<li>• Upcoming assignments and due dates</li>
						<li>• Your submitted work and grades</li>
						<li>• Class announcements and materials</li>
					</ul>
				</div>
			</div>
		</div>
	{:else}
		<div class="grid gap-6 mb-8">
			<div class="card bg-base-100 shadow-xl">
				<div class="card-body">
					<h2 class="card-title">Quick Stats</h2>
					<div class="grid gap-4 md:grid-cols-4">
						<div class="stat">
							<div class="stat-value text-primary">{data.summary?.enrolled_courses || 0}</div>
							<div class="stat-desc">Enrolled Courses</div>
						</div>
						<div class="stat">
							<div class="stat-value text-info">{data.summary?.total_assignments || 0}</div>
							<div class="stat-desc">Total Assignments</div>
						</div>
						<div class="stat">
							<div class="stat-value text-warning">{data.summary?.pending_assignments || 0}</div>
							<div class="stat-desc">Pending</div>
						</div>
						<div class="stat">
							<div class="stat-value text-success">{data.summary?.completed_assignments || 0}</div>
							<div class="stat-desc">Completed</div>
						</div>
					</div>
				</div>
			</div>

			<div class="card bg-base-100 shadow-xl">
				<div class="card-body">
					<h2 class="card-title">Upcoming Deadlines</h2>
					<div class="grid gap-4 md:grid-cols-3">
						<div class="flex items-center gap-3 p-4 bg-base-200 rounded-lg">
							<div class="w-2 h-2 rounded-full bg-warning"></div>
							<div>
								<div class="font-medium">Due This Week</div>
								<div class="text-sm text-base-content/60">{data.summary?.due_this_week || 0} assignments</div>
							</div>
						</div>
						<div class="flex items-center gap-3 p-4 bg-base-200 rounded-lg">
							<div class="w-2 h-2 rounded-full bg-error"></div>
							<div>
								<div class="font-medium">Overdue</div>
								<div class="text-sm text-base-content/60">{data.summary?.overdue_assignments || 0} assignments</div>
							</div>
						</div>
						<div class="flex items-center gap-3 p-4 bg-base-200 rounded-lg">
							<div class="w-2 h-2 rounded-full bg-success"></div>
							<div>
								<div class="font-medium">Average Grade</div>
								<div class="text-sm text-base-content/60">{data.summary?.average_grade ? data.summary.average_grade.toFixed(1) + '%' : 'N/A'}</div>
							</div>
						</div>
					</div>
				</div>
			</div>
		</div>

		<div class="grid gap-6">
			<div class="card bg-base-100 shadow-xl">
				<div class="card-body">
					<div class="flex justify-between items-center mb-4">
						<h2 class="card-title">My Courses</h2>
						<a href="/student/google-classroom/courses" class="btn btn-sm btn-primary">View All</a>
					</div>

					{#if data.myCourses.length === 0}
						<div class="text-center py-8">
							<svg class="w-12 h-12 mx-auto text-base-content/30 mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z" />
							</svg>
							<p class="text-base-content/70">No enrolled courses found</p>
						</div>
					{:else}
						<div class="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
							{#each data.myCourses.slice(0, 6) as course}
								<div class="card bg-base-200 p-4">
									<h4 class="font-semibold text-lg">{course.name}</h4>
									<p class="text-sm text-base-content/60">{course.section || 'No section'}</p>
									<div class="flex gap-2 mt-2">
										<span class="badge badge-outline">{course.assignmentCount || 0} assignments</span>
										<span class="badge badge-outline">{course.announcementCount || 0} announcements</span>
									</div>
									<div class="mt-3 flex gap-2">
										<a href="/student/google-classroom/courses/{course.id}" class="btn btn-sm btn-primary flex-1">View Course</a>
										<a href="/student/google-classroom/assignments?course_id={course.id}" class="btn btn-sm btn-outline flex-1">Assignments</a>
									</div>
								</div>
							{/each}
						</div>
					{/if}
				</div>
			</div>

			<div class="card bg-base-100 shadow-xl">
				<div class="card-body">
					<div class="flex justify-between items-center mb-4">
						<h2 class="card-title">Upcoming Assignments</h2>
						<a href="/student/google-classroom/assignments" class="btn btn-sm btn-primary">View All</a>
					</div>

					{#if data.upcomingAssignments.length === 0}
						<div class="text-center py-8">
							<svg class="w-12 h-12 mx-auto text-base-content/30 mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
							</svg>
							<p class="text-base-content/70">No upcoming assignments</p>
						</div>
					{:else}
						<div class="space-y-3">
							{#each data.upcomingAssignments.slice(0, 5) as assignment}
								<div class="flex items-center justify-between p-3 bg-base-200 rounded-lg">
									<div>
										<h4 class="font-medium">{assignment.title}</h4>
										<p class="text-sm text-base-content/60">{assignment.courseName} • Due: {assignment.dueDate ? new Date(assignment.dueDate).toLocaleDateString() : 'No due date'}</p>
									</div>
									<div class="flex items-center gap-3">
										{#if assignment.isOverdue}
											<span class="badge badge-error">Overdue</span>
										{:else if assignment.isSubmitted}
											<span class="badge badge-success">Submitted</span>
										{:else}
											<span class="badge badge-warning">Pending</span>
										{/if}
										<a href="/student/google-classroom/assignments/{assignment.id}" class="btn btn-sm btn-primary">View</a>
									</div>
								</div>
							{/each}
						</div>
					{/if}
				</div>
			</div>
		</div>
	{/if}
</div>