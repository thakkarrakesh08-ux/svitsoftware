<script lang="ts">
	import { page } from '$app/stores';
	import { GCConnectionScope } from '#lib/shared/google-classroom';

	let { data } = $props();

	const scopeLabels: Record<GCConnectionScope, string> = {
		university: 'University-wide',
		college: 'College-specific',
		department: 'Department-specific',
		personal: 'Personal (Faculty only)'
	};

	const getStatusBadge = (status: string) => {
		const badges: Record<string, string> = {
			connected: 'badge-success',
			disconnected: 'badge-neutral',
			error: 'badge-error',
			pending: 'badge-warning'
		};
		return badges[status] || 'badge-neutral';
	};
</script>

<div class="container mx-auto p-6">
	<div class="flex justify-between items-center mb-6">
		<h1 class="text-3xl font-bold">Google Classroom Integration</h1>
		<a href="/principal/google-classroom/connect" class="btn btn-primary">
			<svg class="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
				<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4" />
			</svg>
			Connect Account
		</a>
	</div>

	<div class="grid gap-6 mb-8">
		<div class="card bg-base-100 shadow-xl">
			<div class="card-body">
				<h2 class="card-title">Overview</h2>
				<div class="grid gap-4 md:grid-cols-4">
					<div class="stat">
						<div class="stat-value text-primary">{data.summary?.connected_accounts || 0}</div>
						<div class="stat-desc">Connected Accounts</div>
					</div>
					<div class="stat">
						<div class="stat-value text-info">{data.summary?.active_courses || 0}</div>
						<div class="stat-desc">Active Courses</div>
					</div>
					<div class="stat">
						<div class="stat-value text-success">{data.summary?.mapped_subjects || 0}</div>
						<div class="stat-desc">Mapped Subjects</div>
					</div>
					<div class="stat">
						<div class="stat-value text-warning">{data.summary?.total_students_synced || 0}</div>
						<div class="stat-desc">Students Synced</div>
					</div>
				</div>
			</div>
		</div>

		<div class="card bg-base-100 shadow-xl">
			<div class="card-body">
				<h2 class="card-title">Sync Status</h2>
				<div class="grid gap-4 md:grid-cols-4">
					<div class="stat">
						<div class="stat-value text-info">{data.summary?.total_assignments_synced || 0}</div>
						<div class="stat-desc">Assignments Synced</div>
					</div>
					<div class="stat">
						<div class="stat-value text-warning">{data.summary?.pending_submissions || 0}</div>
						<div class="stat-desc">Pending Submissions</div>
					</div>
					<div class="stat">
						<div class="stat-value text-success">{data.summary?.submitted_assignments || 0}</div>
						<div class="stat-desc">Submitted</div>
					</div>
					<div class="stat">
						<div class="stat-value text-error">{data.summary?.late_submissions || 0}</div>
						<div class="stat-desc">Late</div>
					</div>
				</div>
			</div>
		</div>
	</div>

	{#if data.integrations.length === 0}
		<div class="card bg-base-100 shadow-xl">
			<div class="card-body text-center py-12">
				<svg class="w-16 h-16 mx-auto text-base-content/30 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
					<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
				</svg>
				<h2 class="card-title text-2xl">No Google Classroom Integrations</h2>
				<p class="text-base-content/70">Connect your Google Workspace account to sync courses, assignments, and grades for your college.</p>
				<div class="card-actions justify-center mt-4">
					<a href="/principal/google-classroom/connect" class="btn btn-primary">Connect Google Account</a>
				</div>
			</div>
		</div>
	{:else}
		<div class="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
			{#each data.integrations as integration}
				<div class="card bg-base-100 shadow-xl">
					<div class="card-body">
						<div class="flex justify-between items-start mb-4">
							<div>
								<h3 class="font-bold text-lg">{integration.connected_email}</h3>
								<span class="badge badge-outline mt-1">{scopeLabels[integration.connection_scope]}</span>
							</div>
							<span class="badge {getStatusBadge(integration.connection_status)}">{integration.connection_status}</span>
						</div>

						<div class="space-y-2 text-sm text-base-content/70 mb-4">
							<div class="flex justify-between">
								<span>College:</span>
								<span class="font-medium">{integration.college_name || 'University-wide'}</span>
							</div>
							<div class="flex justify-between">
								<span>Courses Synced:</span>
								<span class="font-medium">{integration.total_courses_synced || 0}</span>
							</div>
							<div class="flex justify-between">
								<span>Students Synced:</span>
								<span class="font-medium">{integration.total_students_synced || 0}</span>
							</div>
							<div class="flex justify-between">
								<span>Last Sync:</span>
								<span class="font-medium">{integration.last_successful_sync ? new Date(integration.last_successful_sync).toLocaleDateString() : 'Never'}</span>
							</div>
						</div>

						<div class="card-actions justify-end">
							<a href="/principal/google-classroom/courses?integration_id={integration.id}" class="btn btn-sm btn-outline">View Courses</a>
							<a href="/principal/google-classroom/mappings?integration_id={integration.id}" class="btn btn-sm btn-outline">Mappings</a>
						</div>
					</div>
				</div>
			{/each}
		</div>
	{/if}
</div>