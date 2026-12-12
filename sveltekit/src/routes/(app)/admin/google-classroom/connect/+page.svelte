<script lang="ts">
	import { GCConnectionScope } from '#lib/shared/google-classroom';

	let { data, form } = $props();

	let selectedScope = $state<GCConnectionScope>('university');
	let selectedCollege = $state<string>('');

	const scopeOptions = [
		{ value: 'university', label: 'University-wide', description: 'Access all colleges and departments across the university' },
		{ value: 'college', label: 'College-specific', description: 'Limit access to a specific college' },
		{ value: 'department', label: 'Department-specific', description: 'Limit access to a specific department' },
		{ value: 'personal', label: 'Personal (Faculty only)', description: 'For individual faculty members to connect their own account' }
	];

	const scopeDescriptions: Record<GCConnectionScope, string[]> = {
		university: [
			'Read all courses across all colleges',
			'Sync all students and faculty',
			'Manage course mappings university-wide',
			'View all assignments and submissions'
		],
		college: [
			'Read courses within selected college',
			'Sync students and faculty in college',
			'Manage course mappings for college',
			'View assignments and submissions in college'
		],
		department: [
			'Read courses within selected department',
			'Sync students and faculty in department',
			'Manage course mappings for department',
			'View assignments and submissions in department'
		],
		personal: [
			'Read only your own courses',
			'Sync your students only',
			'Manage your own course mappings',
			'View your assignments and submissions'
		]
	};
</script>

<div class="container mx-auto p-6 max-w-4xl">
	<div class="mb-6">
		<a href="/admin/google-classroom" class="btn btn-ghost btn-sm mb-4">
			<svg class="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
				<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
			</svg>
			Back to Dashboard
		</a>
		<h1 class="text-3xl font-bold">Connect Google Classroom</h1>
		<p class="text-base-content/70 mt-2">Authorize SVIT CAMPUS360 to access your Google Classroom data</p>
	</div>

	{#if form?.error}
		<div class="alert alert-error mb-6" role="alert">
			<svg class="w-5 h-5 shrink-0" fill="currentColor" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clip-rule="evenodd" /></svg>
			<span>{form.error}</span>
		</div>
	{/if}

	<div class="card bg-base-100 shadow-xl mb-6">
		<div class="card-body">
			<h2 class="card-title">Step 1: Select Connection Scope</h2>
			<p class="text-base-content/70 mb-4">Choose the level of access for this integration. This determines which courses and data can be synced.</p>

			<div class="grid gap-4 md:grid-cols-2">
				{#each scopeOptions as option}
					<label class="cursor-pointer">
						<input
							type="radio"
							name="connection_scope"
							value={option.value}
							bind:group={selectedScope}
							class="radio radio-primary"
						/>
						<div class="card bg-base-200 p-4 border-2 {selectedScope === option.value ? 'border-primary' : 'border-base-300'}">
							<div class="font-semibold">{option.label}</div>
							<div class="text-sm text-base-content/70 mt-1">{option.description}</div>
							<ul class="mt-3 space-y-1 text-sm text-base-content/60">
								{#each scopeDescriptions[option.value] as desc}
									<li class="flex items-center gap-2">
										<svg class="w-4 h-4 text-success" fill="currentColor" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd" /></svg>
										{desc}
									</li>
								{/each}
							</ul>
						</div>
					</label>
				{/each}
			</div>

			{#if selectedScope === 'college'}
				<div class="form-control mt-6">
					<label class="label">
						<span class="label-text">Select College</span>
					</label>
					<select bind:value={selectedCollege} class="select select-bordered w-full max-w-xs">
						<option value="">Choose a college...</option>
						{#each data.colleges as college}
							<option value={college.id}>{college.name}</option>
						{/each}
					</select>
				</div>
			{/if}
		</div>
	</div>

	<div class="card bg-base-100 shadow-xl mb-6">
		<div class="card-body">
			<h2 class="card-title">Step 2: Review Permissions</h2>
			<p class="text-base-content/70 mb-4">SVIT CAMPUS360 will request the following permissions from Google:</p>
			<ul class="space-y-2 text-sm">
				<li class="flex items-center gap-2"><svg class="w-5 h-5 text-info" fill="currentColor" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd" /></svg> View your Google Classroom courses</li>
				<li class="flex items-center gap-2"><svg class="w-5 h-5 text-info" fill="currentColor" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd" /></svg> View course rosters (students and teachers)</li>
				<li class="flex items-center gap-2"><svg class="w-5 h-5 text-info" fill="currentColor" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd" /></svg> View coursework and assignments</li>
				<li class="flex items-center gap-2"><svg class="w-5 h-5 text-info" fill="currentColor" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd" /></svg> View student submissions and grades</li>
				<li class="flex items-center gap-2"><svg class="w-5 h-5 text-info" fill="currentColor" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd" /></svg> View course announcements and materials</li>
			</ul>
			<div class="alert alert-info mt-4">
				<svg class="w-5 h-5 shrink-0" fill="currentColor" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clip-rule="evenodd" /></svg>
				<span>Tokens are encrypted with AES-256-GCM and stored server-side only. No tokens are ever exposed to the frontend.</span>
			</div>
		</div>
	</div>

	<div class="card bg-base-100 shadow-xl">
		<div class="card-body">
			<h2 class="card-title">Step 3: Authorize</h2>
			<p class="text-base-content/70 mb-4">Click the button below to be redirected to Google's OAuth consent screen.</p>
			<form method="POST" action="?/connect">
				<input type="hidden" name="connection_scope" value={selectedScope} />
				{#if selectedScope === 'college' && selectedCollege}
					<input type="hidden" name="college_id" value={selectedCollege} />
				{/if}
				<button type="submit" class="btn btn-primary btn-lg w-full md:w-auto">
					<svg class="w-5 h-5 mr-2" fill="currentColor" viewBox="0 0 24 24">
						<path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
						<path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
						<path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
						<path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
					</svg>
					Continue with Google
				</button>
			</form>
		</div>
	</div>
</div>