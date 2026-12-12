<script lang="ts">
	import { page } from '$app/state';
	import { GC_SYNC_TYPES, GC_SYNC_SCHEDULES, GCConnectionScope } from '#lib/shared/google-classroom';

	let { data, form } = $props();

	let activeTab = $state<'general' | 'sync' | 'scopes' | 'advanced'>('general');
	let settings = $state({ ...data.settings });
	let hasChanges = $state(false);

	function updateSetting(key: string, value: any) {
		settings = { ...settings, [key]: value };
		hasChanges = true;
	}

	async function saveSettings() {
		const response = await fetch(page.url.pathname, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ action: 'save', settings })
		});
		const result = await response.json();
		if (result.success) {
			hasChanges = false;
			data = { ...data, settings: result.settings };
		}
	}
</script>

<div class="container mx-auto p-6 max-w-4xl">
	<div class="mb-6">
		<a href="/admin/google-classroom" class="btn btn-ghost btn-sm mb-4">
			<svg class="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
				<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
			</svg>
			Back to Dashboard
		</a>
		<h1 class="text-3xl font-bold">Google Classroom Settings</h1>
		<p class="text-base-content/70 mt-2">Configure integration behavior and sync preferences</p>
	</div>

	<div class="tabs tabs-bordered mb-6">
		<button class="tab" class:tab-active={activeTab === 'general'} onclick={() => activeTab = 'general'}>General</button>
		<button class="tab" class:tab-active={activeTab === 'sync'} onclick={() => activeTab = 'sync'}>Sync Settings</button>
		<button class="tab" class:tab-active={activeTab === 'scopes'} onclick={() => activeTab = 'scopes'}>Scopes & Permissions</button>
		<button class="tab" class:tab-active={activeTab === 'advanced'} onclick={() => activeTab = 'advanced'}>Advanced</button>
	</div>

	{#if form?.error}
		<div class="alert alert-error mb-6" role="alert">
			<svg class="w-5 h-5 shrink-0" fill="currentColor" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clip-rule="evenodd" /></svg>
			<span>{form.error}</span>
		</div>
	{/if}

	{#if activeTab === 'general'}
		<div class="card bg-base-100 shadow-xl">
			<div class="card-body">
				<h2 class="card-title">General Settings</h2>
				<div class="space-y-6">
					<fieldset class="fieldset">
						<legend class="fieldset-legend">Default Sync Behavior</legend>
						<div class="grid gap-4 md:grid-cols-2">
							<div class="form-control">
								<label class="label"><span class="label-text">Default Sync Schedule</span></label>
								<select class="select select-bordered w-full" bind:value={settings.default_sync_schedule} onchange={e => updateSetting('default_sync_schedule', e.currentTarget.value)}>
									{#each GC_SYNC_SCHEDULES as schedule}
										<option value={schedule}>{schedule}</option>
									{/each}
								</select>
							</div>
							<div class="form-control">
								<label class="label"><span class="label-text">Default Sync Types</span></label>
								<div class="grid grid-cols-2 gap-2">
									{#each GC_SYNC_TYPES as type}
										<label class="label cursor-pointer justify-start gap-2">
											<input type="checkbox" class="checkbox checkbox-primary" checked={settings.default_sync_types?.includes(type)} onchange={e => {
												const types = settings.default_sync_types || [];
												if (e.currentTarget.checked) {
													updateSetting('default_sync_types', [...types, type]);
												} else {
													updateSetting('default_sync_types', types.filter((t: string) => t !== type));
												}
											}} />
											<span class="label-text text-sm">{type}</span>
										</label>
									{/each}
								</div>
							</div>
						</div>
					</fieldset>

					<fieldset class="fieldset">
						<legend class="fieldset-legend">Data Retention</legend>
						<div class="grid gap-4 md:grid-cols-2">
							<div class="form-control">
								<label class="label"><span class="label-text">Retain Sync Logs (days)</span></label>
								<input type="number" class="input input-bordered w-full max-w-xs" min="1" max="365" value={settings.sync_log_retention_days || 90} onchange={e => updateSetting('sync_log_retention_days', parseInt(e.currentTarget.value))} />
							</div>
							<div class="form-control">
								<label class="label"><span class="label-text">Retain Failed Sync Records (days)</span></label>
								<input type="number" class="input input-bordered w-full max-w-xs" min="1" max="365" value={settings.failed_sync_retention_days || 30} onchange={e => updateSetting('failed_sync_retention_days', parseInt(e.currentTarget.value))} />
							</div>
						</div>
					</fieldset>

					<fieldset class="fieldset">
						<legend class="fieldset-legend">Conflict Resolution</legend>
						<div class="form-control">
							<label class="label"><span class="label-text">Default Conflict Resolution Strategy</span></label>
							<select class="select select-bordered w-full max-w-xs" bind:value={settings.conflict_resolution} onchange={e => updateSetting('conflict_resolution', e.currentTarget.value)}>
								<option value="erp_wins">ERP Wins (Keep ERP data)</option>
								<option value="google_wins">Google Wins (Overwrite with Google data)</option>
								<option value="manual">Manual Review Required</option>
								<option value="merge">Merge (Combine both)</option>
							</select>
						</div>
					</fieldset>
				</div>
			</div>
		</div>
	{/if}

	{#if activeTab === 'sync'}
		<div class="card bg-base-100 shadow-xl">
			<div class="card-body">
				<h2 class="card-title">Sync Configuration</h2>
				<div class="space-y-6">
					<fieldset class="fieldset">
						<legend class="fieldset-legend">Assignment Sync</legend>
						<div class="grid gap-4 md:grid-cols-2">
							<div class="form-control">
								<label class="label cursor-pointer justify-start gap-2">
									<input type="checkbox" class="checkbox checkbox-primary" checked={settings.sync_assignments_enabled !== false} onchange={e => updateSetting('sync_assignments_enabled', e.currentTarget.checked)} />
									<span class="label-text">Enable Assignment Sync</span>
								</label>
							</div>
							<div class="form-control">
								<label class="label cursor-pointer justify-start gap-2">
									<input type="checkbox" class="checkbox checkbox-primary" checked={settings.sync_assignment_materials !== false} onchange={e => updateSetting('sync_assignment_materials', e.currentTarget.checked)} />
									<span class="label-text">Sync Assignment Materials</span>
								</label>
							</div>
							<div class="form-control">
								<label class="label cursor-pointer justify-start gap-2">
									<input type="checkbox" class="checkbox checkbox-primary" checked={settings.sync_assignment_due_dates !== false} onchange={e => updateSetting('sync_assignment_due_dates', e.currentTarget.checked)} />
									<span class="label-text">Sync Due Dates</span>
								</label>
							</div>
							<div class="form-control">
								<label class="label cursor-pointer justify-start gap-2">
									<input type="checkbox" class="checkbox checkbox-primary" checked={settings.sync_assignment_max_points !== false} onchange={e => updateSetting('sync_assignment_max_points', e.currentTarget.checked)} />
									<span class="label-text">Sync Max Points</span>
								</label>
							</div>
						</div>
					</fieldset>

					<fieldset class="fieldset">
						<legend class="fieldset-legend">Submission Sync</legend>
						<div class="grid gap-4 md:grid-cols-2">
							<div class="form-control">
								<label class="label cursor-pointer justify-start gap-2">
									<input type="checkbox" class="checkbox checkbox-primary" checked={settings.sync_submissions_enabled !== false} onchange={e => updateSetting('sync_submissions_enabled', e.currentTarget.checked)} />
									<span class="label-text">Enable Submission Sync</span>
								</label>
							</div>
							<div class="form-control">
								<label class="label cursor-pointer justify-start gap-2">
									<input type="checkbox" class="checkbox checkbox-primary" checked={settings.sync_submission_grades !== false} onchange={e => updateSetting('sync_submission_grades', e.currentTarget.checked)} />
									<span class="label-text">Sync Grades</span>
								</label>
							</div>
							<div class="form-control">
								<label class="label cursor-pointer justify-start gap-2">
									<input type="checkbox" class="checkbox checkbox-primary" checked={settings.sync_late_submissions !== false} onchange={e => updateSetting('sync_late_submissions', e.currentTarget.checked)} />
									<span class="label-text">Include Late Submissions</span>
								</label>
							</div>
							<div class="form-control">
								<label class="label cursor-pointer justify-start gap-2">
									<input type="checkbox" class="checkbox checkbox-primary" checked={settings.sync_draft_grades === true} onchange={e => updateSetting('sync_draft_grades', e.currentTarget.checked)} />
									<span class="label-text">Sync Draft Grades</span>
								</label>
							</div>
						</div>
					</fieldset>

					<fieldset class="fieldset">
						<legend class="fieldset-legend">Announcement & Material Sync</legend>
						<div class="grid gap-4 md:grid-cols-2">
							<div class="form-control">
								<label class="label cursor-pointer justify-start gap-2">
									<input type="checkbox" class="checkbox checkbox-primary" checked={settings.sync_announcements_enabled !== false} onchange={e => updateSetting('sync_announcements_enabled', e.currentTarget.checked)} />
									<span class="label-text">Enable Announcement Sync</span>
								</label>
							</div>
							<div class="form-control">
								<label class="label cursor-pointer justify-start gap-2">
									<input type="checkbox" class="checkbox checkbox-primary" checked={settings.sync_materials_enabled !== false} onchange={e => updateSetting('sync_materials_enabled', e.currentTarget.checked)} />
									<span class="label-text">Enable Material Sync</span>
								</label>
							</div>
							<div class="form-control">
								<label class="label cursor-pointer justify-start gap-2">
									<input type="checkbox" class="checkbox checkbox-primary" checked={settings.sync_announcement_attachments !== false} onchange={e => updateSetting('sync_announcement_attachments', e.currentTarget.checked)} />
									<span class="label-text">Sync Announcement Attachments</span>
								</label>
							</div>
						</div>
					</fieldset>

					<fieldset class="fieldset">
						<legend class="fieldset-legend">Student Roster Sync</legend>
						<div class="grid gap-4 md:grid-cols-2">
							<div class="form-control">
								<label class="label cursor-pointer justify-start gap-2">
									<input type="checkbox" class="checkbox checkbox-primary" checked={settings.sync_student_roster !== false} onchange={e => updateSetting('sync_student_roster', e.currentTarget.checked)} />
									<span class="label-text">Sync Student Roster</span>
								</label>
							</div>
							<div class="form-control">
								<label class="label cursor-pointer justify-start gap-2">
									<input type="checkbox" class="checkbox checkbox-primary" checked={settings.auto_enroll_students === true} onchange={e => updateSetting('auto_enroll_students', e.currentTarget.checked)} />
									<span class="label-text">Auto-enroll New Students</span>
								</label>
							</div>
							<div class="form-control">
								<label class="label cursor-pointer justify-start gap-2">
									<input type="checkbox" class="checkbox checkbox-primary" checked={settings.sync_teacher_roster !== false} onchange={e => updateSetting('sync_teacher_roster', e.currentTarget.checked)} />
									<span class="label-text">Sync Teacher Roster</span>
								</label>
							</div>
						</div>
					</fieldset>
				</div>
			</div>
		</div>
	{/if}

	{#if activeTab === 'scopes'}
		<div class="card bg-base-100 shadow-xl">
			<div class="card-body">
				<h2 class="card-title">OAuth Scopes & Permissions</h2>
				<p class="text-base-content/70 mb-6">Configure which Google Classroom permissions are requested. Changes require re-authorization.</p>

				<div class="space-y-4">
					{#each data.currentScopes as scope}
						<div class="card bg-base-200 p-4 flex items-center justify-between">
							<div>
								<h4 class="font-semibold">{scope.name}</h4>
								<p class="text-sm text-base-content/70">{scope.description}</p>
							</div>
							<div class="flex items-center gap-4">
								<label class="label cursor-pointer justify-start gap-2">
									<input type="checkbox" class="checkbox checkbox-primary" checked={scope.enabled} disabled />
									<span class="label-text">Enabled</span>
								</label>
								<span class="badge {scope.required ? 'badge-error' : 'badge-info'}">{scope.required ? 'Required' : 'Optional'}</span>
							</div>
						</div>
					{/each}
				</div>

				<div class="alert alert-warning mt-6">
					<svg class="w-5 h-5 shrink-0" fill="currentColor" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clip-rule="evenodd" /></svg>
					<span>Changing scopes requires disconnecting and reconnecting the Google account.</span>
				</div>

				<div class="card-actions justify-end">
					<button class="btn btn-primary" disabled>Update Scopes (Requires Re-auth)</button>
				</div>
			</div>
		</div>
	{/if}

	{#if activeTab === 'advanced'}
		<div class="card bg-base-100 shadow-xl">
			<div class="card-body">
				<h2 class="card-title">Advanced Settings</h2>
				<div class="space-y-6">
					<fieldset class="fieldset">
						<legend class="fieldset-legend">API Rate Limiting</legend>
						<div class="grid gap-4 md:grid-cols-2">
							<div class="form-control">
								<label class="label"><span class="label-text">Max Requests per Minute</span></label>
								<input type="number" class="input input-bordered w-full max-w-xs" min="10" max="1000" value={settings.api_rate_limit || 600} onchange={e => updateSetting('api_rate_limit', parseInt(e.currentTarget.value))} />
							</div>
							<div class="form-control">
								<label class="label"><span class="label-text">Batch Size for Bulk Operations</span></label>
								<input type="number" class="input input-bordered w-full max-w-xs" min="10" max="500" value={settings.batch_size || 100} onchange={e => updateSetting('batch_size', parseInt(e.currentTarget.value))} />
							</div>
						</div>
					</fieldset>

					<fieldset class="fieldset">
						<legend class="fieldset-legend">Error Handling</legend>
						<div class="grid gap-4 md:grid-cols-2">
							<div class="form-control">
								<label class="label cursor-pointer justify-start gap-2">
									<input type="checkbox" class="checkbox checkbox-primary" checked={settings.retry_on_failure !== false} onchange={e => updateSetting('retry_on_failure', e.currentTarget.checked)} />
									<span class="label-text">Auto-retry Failed Syncs</span>
								</label>
							</div>
							<div class="form-control">
								<label class="label"><span class="label-text">Max Retry Attempts</span></label>
								<input type="number" class="input input-bordered w-full max-w-xs" min="1" max="10" value={settings.max_retry_attempts || 3} onchange={e => updateSetting('max_retry_attempts', parseInt(e.currentTarget.value))} />
							</div>
							<div class="form-control">
								<label class="label"><span class="label-text">Retry Delay (minutes)</span></label>
								<input type="number" class="input input-bordered w-full max-w-xs" min="1" max="60" value={settings.retry_delay_minutes || 5} onchange={e => updateSetting('retry_delay_minutes', parseInt(e.currentTarget.value))} />
							</div>
							<div class="form-control">
								<label class="label cursor-pointer justify-start gap-2">
									<input type="checkbox" class="checkbox checkbox-primary" checked={settings.alert_on_sync_failure === true} onchange={e => updateSetting('alert_on_sync_failure', e.currentTarget.checked)} />
									<span class="label-text">Alert on Sync Failure</span>
								</label>
							</div>
						</div>
					</fieldset>

					<fieldset class="fieldset">
						<legend class="fieldset-legend">Webhook Configuration</legend>
						<div class="form-control">
							<label class="label cursor-pointer justify-start gap-2">
								<input type="checkbox" class="checkbox checkbox-primary" checked={settings.enable_webhooks === true} onchange={e => updateSetting('enable_webhooks', e.currentTarget.checked)} />
								<span class="label-text">Enable Push Notifications (Webhooks)</span>
							</label>
						</div>
						<div class="form-control">
							<label class="label"><span class="label-text">Webhook URL</span></label>
							<input type="url" class="input input-bordered w-full max-w-md" value={settings.webhook_url || ''} onchange={e => updateSetting('webhook_url', e.currentTarget.value)} placeholder="https://your-domain.com/api/google-classroom/webhook" />
							<label class="label-text-alt">Leave empty to use default endpoint</label>
						</div>
					</fieldset>

					<div class="divider">Danger Zone</div>
					<fieldset class="fieldset">
						<legend class="fieldset-legend">Reset Integration</legend>
						<p class="text-base-content/70 mb-4">These actions cannot be undone.</p>
						<div class="flex gap-2">
							<button class="btn btn-error" onclick={() => confirm('Clear all sync logs?') && fetch(page.url.pathname, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'clear_logs' }) })}>Clear Sync Logs</button>
							<button class="btn btn-error" onclick={() => confirm('Reset all mappings? This will remove all course mappings.') && fetch(page.url.pathname, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'reset_mappings' }) })}>Reset Mappings</button>
						</div>
					</fieldset>
				</div>
			</div>
		</div>
	{/if}

	<div class="card-actions justify-end mt-6">
		<button class="btn btn-ghost" onclick={() => { settings = { ...data.settings }; hasChanges = false; }}>Reset</button>
		<button class="btn btn-primary" onclick={saveSettings} disabled={!hasChanges}>Save Settings</button>
	</div>
</div>