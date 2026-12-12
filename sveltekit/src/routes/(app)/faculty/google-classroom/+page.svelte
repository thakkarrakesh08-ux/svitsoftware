<script lang="ts">
	import { page } from '$app/stores';

	let { data } = $props();
</script>

<div class="container mx-auto p-6">
	<div class="flex justify-between items-center mb-6">
		<h1 class="text-3xl font-bold">My Google Classroom</h1>
		{#if !data.isConnected}
			<a href="/faculty/google-classroom/connect" class="btn btn-primary">
				<svg class="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
					<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4" />
				</svg>
				Connect Account
			</a>
		{/if}
	</div>

	{#if !data.isConnected}
		<div class="card bg-base-100 shadow-xl">
			<div class="card-body text-center py-12">
				<svg class="w-16 h-16 mx-auto text-base-content/30 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
					<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
				</svg>
				<h2 class="card-title text-2xl">Google Classroom Not Connected</h2>
				<p class="text-base-content/70 mb-6">Connect your Google account to access your Classroom courses, assignments, and student submissions directly from SVIT CAMPUS360.</p>
				<div class="card-actions justify-center">
					<a href="/faculty/google-classroom/connect" class="btn btn-primary btn-lg">Connect Google Account</a>
				</div>
				<div class="mt-6 p-4 bg-base-200 rounded-lg text-left">
					<h4 class="font-semibold mb-2">What you'll get:</h4>
					<ul class="space-y-1 text-sm text-base-content/70">
						<li>• View all your Google Classroom courses</li>
						<li>• Sync assignments and due dates</li>
						<li>• Track student submissions and grades</li>
						<li>• Post announcements to Classroom</li>
						<li>• Share materials with students</li>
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
							<div class="stat-value text-primary">{data.summary?.my_courses || 0}</div>
							<div class="stat-desc">My Courses</div>
						</div>
						<div class="stat">
							<div class="stat-value text-info">{data.summary?.my_assignments || 0}</div>
							<div class="stat-desc">Assignments</div>
						</div>
						<div class="stat">
							<div class="stat-value text-warning">{data.summary?.pending_to_grade || 0}</div>
							<div class="stat-desc">Pending to Grade</div>
						</div>
						<div class="stat">
							<div class="stat-value text-success">{data.summary?.my_students || 0}</div>
							<div class="stat-desc">Students</div>
						</div>
					</div>
				</div>
			</div>

			<div class="card bg-base-100 shadow-xl">
				<div class="card-body">
					<h2 class="card-title">Recent Sync Status</h2>
					<div class="grid gap-4 md:grid-cols-3">
						<div class="flex items-center gap-3 p-4 bg-base-200 rounded-lg">
							<div class="w-2 h-2 rounded-full bg-success"></div>
							<div>
								<div class="font-medium">Last Successful Sync</div>
								<div class="text-sm text-base-content/60">{data.summary?.last_sync ? new Date(data.summary.last_sync).toLocaleString() : 'Never'}</div>
							</div>
						</div>
						<div class="flex items-center gap-3 p-4 bg-base-200 rounded-lg">
							<div class="w-2 h-2 rounded-full {data.summary?.sync_status === 'success' ? 'bg-success' : data.summary?.sync_status === 'running' ? 'bg-warning' : 'bg-error'}"></div>
							<div>
								<div class="font-medium">Current Status</div>
								<div class="text-sm text-base-content/60 capitalize">{data.summary?.sync_status || 'idle'}</div>
							</div>
						</div>
						<div class="flex items-center gap-3 p-4 bg-base-200 rounded-lg">
							<div class="w-2 h-2 rounded-full bg-info"></div>
							<div>
								<div class="font-medium">Next Scheduled Sync</div>
								<div class="text-sm text-base-content/60">{data.summary?.next_sync ? new Date(data.summary.next_sync).toLocaleString() : 'Not scheduled'}</div>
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
						<div class="flex gap-2">
							<button class="btn btn-sm btn-outline" onclick={() => window.location.reload()}>
								<svg class="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
									<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
								</svg>
								Refresh
							</button>
							<a href="/faculty/google-classroom/courses" class="btn btn-sm btn-primary">View All</a>
						</div>
					</div>

					{#if data.myCourses.length === 0}
						<div class="text-center py-8">
							<svg class="w-12 h-12 mx-auto text-base-content/30 mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z" />
							</svg>
							<p class="text-base-content/70">No courses found. Sync to fetch your Google Classroom courses.</p>
						</div>
					{:else}
						<div class="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
							{#each data.myCourses.slice(0, 6) as course}
								<div class="card bg-base-200 p-4">
									<h4 class="font-semibold text-lg">{course.name}</h4>
									<p class="text-sm text-base-content/60">{course.section || 'No section'}</p>
									<div class="flex gap-2 mt-2">
										<span class="badge badge-outline">{course.studentCount || 0} students</span>
										<span class="badge badge-outline">{course.assignmentCount || 0} assignments</span>
									</div>
									<div class="mt-3 flex gap-2">
										<a href="/faculty/google-classroom/courses/{course.id}" class="btn btn-sm btn-primary flex-1">View</a>
										<a href="/faculty/google-classroom/assignments?course_id={course.id}" class="btn btn-sm btn-outline flex-1">Assignments</a>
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
						<h2 class="card-title">Assignments Needing Attention</h2>
						<a href="/faculty/google-classroom/assignments" class="btn btn-sm btn-primary">View All</a>
					</div>

					{#if data.pendingAssignments.length === 0}
						<div class="text-center py-8">
							<svg class="w-12 h-12 mx-auto text-base-content/30 mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
							</svg>
							<p class="text-base-content/70">No pending assignments to grade</p>
						</div>
					{:else}
						<div class="space-y-3">
							{#each data.pendingAssignments.slice(0, 5) as assignment}
								<div class="flex items-center justify-between p-3 bg-base-200 rounded-lg">
									<div>
										<h4 class="font-medium">{assignment.title}</h4>
										<p class="text-sm text-base-content/60">{assignment.courseName} • Due: {assignment.dueDate ? new Date(assignment.dueDate).toLocaleDateString() : 'No due date'}</p>
									</div>
									<div class="flex items-center gap-3">
										<span class="badge badge-warning">{assignment.pendingCount} pending</span>
										<a href="/faculty/google-classroom/assignments/{assignment.id}/submissions" class="btn btn-sm btn-primary">Grade</a>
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