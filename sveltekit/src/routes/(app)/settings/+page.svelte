<script lang="ts">
	import { Bell, Building2, CalendarDays, Pencil, Settings as SettingsIcon, ShieldCheck } from '@lucide/svelte';
	import { page } from '$app/state';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let successMessage = $derived(page.url.searchParams.get('success'));
	let editingSetting = $state<string | null>(null);
</script>

<svelte:head>
	<title>Settings | SVIT CAMPUS360</title>
	<meta name="description" content="University and attendance settings." />
</svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">WORKSPACE SETTINGS</p>
		<h1>Settings</h1>
		<p>University profile, attendance rules and quick links for {data.university.name}.</p>
	</div>
</section>

{#if form?.error}<div class="alert error-banner" role="alert">{form.error}</div>{/if}
{#if successMessage === 'attendance-settings'}<div class="success error-banner" role="status">Attendance setting saved.</div>{/if}

<div class="college-detail-grid">
	<section class="panel">
		<header class="panel-header"><div><h2>University profile</h2><p>Identity, contact details and branding.</p></div><Building2 size={18} /></header>
		<div class="detail-fields">
			<div><small>Name</small><strong>{data.university.name}</strong></div>
			<div><small>Code</small><strong>{data.university.code}</strong></div>
			<div><small>Status</small><strong>{data.university.is_active ? 'Active' : 'Inactive'}</strong></div>
			<div><small>Official email</small><strong>{data.university.official_email ?? '—'}</strong></div>
			<div><small>City / State</small><strong>{data.university.city ?? '—'}{data.university.state ? `, ${data.university.state}` : ''}</strong></div>
			<div><small>Website</small><strong>{data.university.website ?? '—'}</strong></div>
		</div>
		<div class="detail-actions">
			<a class="secondary-button" href="/university"><Pencil size={14} /> Edit university profile</a>
			<span class="detail-security"><ShieldCheck size={14} /> Super Admin only</span>
		</div>
		<div class="panel-body" style="border-top:1px solid #edf0f5">
			<h3 style="font-size:12px;margin-bottom:8px">Quick links</h3>
			<div class="quick-links" style="grid-template-columns:1fr 1fr">
				<a class="quick-link" href="/admin/colleges"><span><Building2 size={15} /></span><strong>Colleges</strong></a>
				<a class="quick-link" href="/admin/academic-structure"><span><CalendarDays size={15} /></span><strong>Academic structure</strong></a>
				<a class="quick-link" href="/admin/users"><span><ShieldCheck size={15} /></span><strong>Users &amp; roles</strong></a>
				<a class="quick-link" href="/admin/attendance"><span><Bell size={15} /></span><strong>Attendance</strong></a>
			</div>
		</div>
	</section>

	<section class="panel">
		<header class="panel-header"><div><h2>Attendance settings</h2><p>Per-university or per-college rules used by attendance modules.</p></div><SettingsIcon size={18} /></header>
		{#if data.settings.length}
			<div style="display:grid">
				{#each data.settings as setting (setting.id)}
					<div class="notification-item" style="padding:12px 19px">
						<div style="flex:1;min-width:0">
							<strong>{setting.attendance_type} · {setting.attendance_mode}</strong>
							<p>
								Min {setting.minimum_attendance_percentage}%{setting.allow_late_submission ? ' · Late submission allowed' : ''}{setting.faculty_submission_deadline ? ` · Deadline ${setting.faculty_submission_deadline}` : ''}{setting.allow_multiple_sessions ? ' · Multiple sessions' : ''}{setting.require_location_verification ? ' · Location check' : ''} · {setting.is_active ? 'Active' : 'Inactive'}
							</p>
						</div>
						<button class="secondary-button" type="button" style="min-height:30px" onclick={() => (editingSetting = editingSetting === setting.id ? null : setting.id)}>{editingSetting === setting.id ? 'Close' : 'Edit'}</button>
					</div>
					{#if editingSetting === setting.id}
						<form method="POST" action="?/saveAttendanceSetting" class="form-stack" style="padding:0 19px 14px">
							<input type="hidden" name="id" value={setting.id} />
							<div class="fields-grid">
								<label class="form-field"><span>College</span>
									<select name="college_id" value={setting.college_id ?? ''}>
										<option value="">University-wide</option>
										{#each data.colleges as college (college.id)}<option value={college.id}>{college.college_name}</option>{/each}
									</select>
								</label>
								<label class="form-field"><span>Minimum attendance %</span><input type="number" name="minimum_attendance_percentage" min="0" max="100" step="0.5" value={setting.minimum_attendance_percentage} /></label>
								<label class="form-field"><span>Submission deadline</span><input type="time" name="faculty_submission_deadline" value={setting.faculty_submission_deadline ?? ''} /></label>
								<label class="form-field"><span>Late submission limit (days)</span><input type="number" name="late_submission_limit" min="0" value={setting.late_submission_limit ?? ''} /></label>
								<label class="checkbox-field"><input type="checkbox" name="allow_late_submission" checked={setting.allow_late_submission} /> Allow late submission</label>
								<label class="checkbox-field"><input type="checkbox" name="allow_multiple_sessions" checked={setting.allow_multiple_sessions} /> Allow multiple sessions</label>
								<label class="checkbox-field"><input type="checkbox" name="require_location_verification" checked={setting.require_location_verification} /> Require location verification</label>
								<label class="checkbox-field"><input type="checkbox" name="is_active" checked={setting.is_active} /> Active</label>
							</div>
							<input type="hidden" name="attendance_type" value={setting.attendance_type} />
							<input type="hidden" name="attendance_mode" value={setting.attendance_mode} />
							<button class="primary-button" type="submit" style="justify-self:start">Save setting</button>
						</form>
					{/if}
				{/each}
			</div>
		{:else}
			<div class="empty-state">No attendance settings yet. Create one below.</div>
		{/if}

		<form method="POST" action="?/saveAttendanceSetting" class="form-stack" style="padding:0 19px 19px;border-top:1px solid #edf0f5;padding-top:14px">
			<strong style="font-size:11px">New attendance setting</strong>
			<div class="fields-grid">
				<label class="form-field"><span>College</span>
					<select name="college_id"><option value="">University-wide</option>{#each data.colleges as college (college.id)}<option value={college.id}>{college.college_name}</option>{/each}</select>
				</label>
				<label class="form-field"><span>Type</span><select name="attendance_type"><option value="daily">Daily</option><option value="lecture">Lecture-wise</option></select></label>
				<label class="form-field"><span>Mode</span><select name="attendance_mode"><option value="manual">Manual</option><option value="qr">QR</option><option value="biometric">Biometric</option><option value="face">Face</option></select></label>
				<label class="form-field"><span>Minimum attendance %</span><input type="number" name="minimum_attendance_percentage" min="0" max="100" step="0.5" value="75" /></label>
				<label class="form-field"><span>Submission deadline</span><input type="time" name="faculty_submission_deadline" /></label>
				<label class="checkbox-field"><input type="checkbox" name="allow_late_submission" /> Allow late submission</label>
				<label class="checkbox-field"><input type="checkbox" name="allow_multiple_sessions" /> Allow multiple sessions</label>
				<label class="checkbox-field"><input type="checkbox" name="require_location_verification" /> Require location verification</label>
				<label class="checkbox-field"><input type="checkbox" name="is_active" checked /> Active</label>
			</div>
			<button class="primary-button" type="submit" style="justify-self:start">Create setting</button>
		</form>

		{#if data.statusesAvailable && data.statuses.length}
			<div class="panel-body" style="border-top:1px solid #edf0f5">
				<h3 style="font-size:12px;margin-bottom:8px">Attendance statuses</h3>
				<div class="chip-row" style="margin:0">
					{#each data.statuses as status (status.id)}<code>{status.status_code}: {status.status_name}</code>{/each}
				</div>
			</div>
		{/if}
	</section>
</div>
