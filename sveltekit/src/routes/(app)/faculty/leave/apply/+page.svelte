<script lang="ts">
	import { ArrowLeft, Eye, Send } from '@lucide/svelte';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
	const vals = $derived(((form as any)?.values ?? {}) as Record<string, string>);
	const preview = $derived(((form as any)?.preview ?? null) as any);
	const settings = $derived(data.settings as any);
	const maxMb = $derived(Math.round(Number(settings?.max_file_size_bytes ?? 10485760) / (1024 * 1024)));
	function stepLabel(s: any): string {
		if (typeof s === 'string') return s;
		return `${s?.step_order ?? ''} ${String(s?.approver_role ?? s?.role ?? '').replace('_', ' ')}`.trim();
	}
</script>

<svelte:head><title>Apply for leave | SVIT CAMPUS360</title><meta name="description" content="Apply for leave with server-side calculation preview." /></svelte:head>

<a class="back-link" href="/faculty/leave"><ArrowLeft size={15} /> My leave dashboard</a>

<section class="page-heading">
	<div>
		<p class="eyebrow">NEW REQUEST</p>
		<h1>Apply for leave</h1>
		<p>Preview first — the server calculates counted units from your college policy, holidays and weekly-off rules before anything is submitted.</p>
	</div>
</section>

{#if (form as any)?.error}<div class="alert error-banner" role="alert">{(form as any).error}</div>{/if}
{#if !data.hasFacultyProfile}
	<div class="alert error-banner" role="alert">No faculty profile is linked to your account. Ask an administrator to complete your faculty profile before applying.</div>
{/if}

<div class="content-grid">
	<div style="display:grid;gap:16px;align-content:start">
		<section class="panel">
			<header class="panel-header"><div><h2>Leave details</h2><p>Emergency leave bypasses notice / past-date checks. Half days respect college session names.</p></div></header>
			<form method="POST" enctype="multipart/form-data" class="form-stack">
				<div class="fields-grid">
					<label class="form-field span-two"><span>Leave type *</span>
						<select name="leave_type_id" required value={vals.leave_type_id ?? ''}>
							<option value="">Select leave type</option>
							{#each data.types as t (t.id)}
								<option value={t.id}>{t.leave_code} — {t.leave_name}{t.is_paid ? ' (paid)' : ' (unpaid)'}{t.requires_document ? ' · document required' : ''}</option>
							{/each}
						</select>
					</label>
					<label class="form-field"><span>From date *</span><input type="date" name="from_date" required value={vals.from_date ?? ''} /></label>
					<label class="form-field"><span>To date *</span><input type="date" name="to_date" required value={vals.to_date ?? ''} /></label>
					<label class="form-field"><span>Start session</span>
						<select name="start_session" value={vals.start_session ?? 'full_day'}>
							<option value="full_day">Full day</option>
							{#if settings?.allow_half_day}
								<option value="first_half">{settings.first_half_name ?? 'First Half'}</option>
								<option value="second_half">{settings.second_half_name ?? 'Second Half'}</option>
							{/if}
						</select>
					</label>
					<label class="form-field"><span>End session</span>
						<select name="end_session" value={vals.end_session ?? 'full_day'}>
							<option value="full_day">Full day</option>
							{#if settings?.allow_half_day}
								<option value="first_half">{settings.first_half_name ?? 'First Half'}</option>
								<option value="second_half">{settings.second_half_name ?? 'Second Half'}</option>
							{/if}
						</select>
					</label>
					<label class="checkbox-field span-two"><input type="checkbox" name="is_emergency" checked={vals.is_emergency === 'on'} /> Emergency leave</label>
					<label class="form-field span-two"><span>Reason *</span><textarea name="reason" required rows="3" placeholder="Reason for leave (minimum 5 characters)">{vals.reason ?? ''}</textarea></label>
					<label class="form-field"><span>Contact during leave</span><input name="contact_during_leave" value={vals.contact_during_leave ?? ''} placeholder="Phone / email reachable during leave" /></label>
					<label class="form-field"><span>Emergency contact</span><input name="emergency_contact" value={vals.emergency_contact ?? ''} placeholder="Name and phone" /></label>
					<label class="form-field span-two"><span>Address during leave</span><textarea name="address_during_leave" rows="2">{vals.address_during_leave ?? ''}</textarea></label>
					<label class="form-field span-two"><span>Supporting documents (optional now — PDF, Office, image, text or ZIP, max {maxMb} MB each)</span>
						<input type="file" name="documents" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.txt,.zip" />
						<small>If this leave type requires a document by policy, upload it here or right after submitting from the application page.</small>
					</label>
				</div>
				<div class="inline-form">
					<button class="secondary-button" type="submit" formaction="?/preview"><Eye size={14} /> Preview calculation</button>
					<button class="primary-button" type="submit"><Send size={14} /> Submit application</button>
				</div>
			</form>
		</section>

		{#if preview}
			<section class="panel">
				<header class="panel-header"><div><h2>Calculation preview</h2><p>Authoritative server calculation — submit uses the same rules.</p></div></header>
				<div class="panel-body">
					<div class="summary-row"><span>Leave</span><strong>{preview.leave_code} — {preview.leave_name} {preview.is_paid ? '(paid)' : '(unpaid)'}</strong></div>
					<div class="summary-row"><span>Period</span><strong>{preview.from_date} to {preview.to_date} · {preview.total_calendar_days} calendar day(s)</strong></div>
					<div class="summary-row"><span>Counted leave units</span><strong>{preview.total_leave_units} day(s) ({preview.counted_days} counted day(s))</strong></div>
					<div class="summary-row"><span>Excluded</span><strong>{preview.holiday_days} holiday(s), {preview.weekly_off_days} weekly off(s) excluded per settings</strong></div>
					<div class="summary-row"><span>Policy</span><strong>{preview.has_policy ? preview.policy_name : 'No policy configured — Configuration Warning: application allowed, no balance debit'}</strong></div>
					{#if preview.balance}
						<div class="summary-row"><span>Balance</span><strong>Available {preview.balance.available_balance} · after this leave {preview.balance.projected_after}{preview.balance.negative_allowed ? ' (negative allowed)' : ''}</strong></div>
					{/if}
					<div class="summary-row"><span>Approval workflow</span><strong>{preview.requires_approval ? (preview.workflow_name ?? 'Configured workflow') : 'No approval needed — auto-approved on submit'} {#if preview.workflow_steps?.length}({preview.workflow_steps.map(stepLabel).join(' → ')}){/if}</strong></div>
					{#if preview.requires_document}<div class="alert" role="status">A supporting document is required for this leave type/period. Attach it in the form above (or upload after submitting).</div>{/if}
					{#each preview.warnings ?? [] as w (w)}<div class="alert" role="status">{w}</div>{/each}
					{#if preview.days?.length}
						<div class="table-wrap" style="margin-top:10px"><table class="manager-table"><thead><tr><th>Date</th><th>Session</th><th>Holiday</th><th>Weekly off</th><th>Units</th></tr></thead><tbody>
							{#each preview.days as d, i (i)}
								<tr><td>{d.leave_date}</td><td>{d.session_type}</td><td>{d.is_holiday ? 'Yes' : '—'}</td><td>{d.is_weekly_off ? 'Yes' : '—'}</td><td>{d.is_counted_as_leave ? d.leave_units : 0}</td></tr>
							{/each}
						</tbody></table></div>
					{/if}
				</div>
			</section>
		{/if}
	</div>

	<div style="display:grid;gap:16px;align-content:start">
		<section class="panel">
			<header class="panel-header"><div><h2>How counting works</h2><p>Your college settings decide the details.</p></div></header>
			<div class="panel-body">
				<div class="summary-row"><span>Holidays counted?</span><strong>{settings?.count_holidays_as_leave ? 'Yes' : 'No — excluded'}</strong></div>
				<div class="summary-row"><span>Weekly offs counted?</span><strong>{settings?.count_weekly_off_as_leave ? 'Yes' : 'No — excluded'}</strong></div>
				<div class="summary-row"><span>Half day allowed?</span><strong>{settings?.allow_half_day ? 'Yes' : 'No'}</strong></div>
				<div class="summary-row"><span>Pending leave reserved?</span><strong>{settings?.pending_reservation_enabled ? 'Yes — pending units reduce available balance' : 'No'}</strong></div>
			</div>
		</section>
		<section class="panel">
			<header class="panel-header"><div><h2>Upcoming holidays</h2><p>In your scope.</p></div></header>
			<div class="panel-body">
				{#if data.holidays.length}
					{#each data.holidays as h (h.id)}<div class="summary-row"><span>{h.holiday_date}</span><strong>{h.holiday_name}</strong></div>{/each}
				{:else}
					<p><small>No upcoming holidays configured.</small></p>
				{/if}
			</div>
		</section>
	</div>
</div>
