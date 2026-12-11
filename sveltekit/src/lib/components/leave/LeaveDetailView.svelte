<script lang="ts">
	import { ArrowLeft, CheckCircle2, MessageSquareWarning } from '@lucide/svelte';
	import { leaveStatusLabel, leaveStatusTone } from '../../shared/leave-utils';

	type Props = {
		data: any;
		basePath: string;
		backLabel: string;
		form?: any;
		firstHalfLabel?: string;
		secondHalfLabel?: string;
	};
	let { data, basePath, backLabel, form, firstHalfLabel = 'First Half', secondHalfLabel = 'Second Half' }: Props = $props();
	const app = $derived(data.application);

	function sessionLabel(s: string): string {
		if (s === 'first_half') return firstHalfLabel;
		if (s === 'second_half') return secondHalfLabel;
		return 'Full day';
	}
	function fmtDateTime(v: string | null): string {
		return v ? new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
	}
</script>

<a class="back-link" href={basePath}><ArrowLeft size={15} /> {backLabel}</a>

<section class="page-heading">
	<div>
		<p class="eyebrow">LEAVE {app.leave_application_number}</p>
		<h1>{app.faculty_name} — {app.leave_type_name}</h1>
		<p>{app.from_date} to {app.to_date} · {app.total_leave_days} leave day(s) · submitted {fmtDateTime(app.submitted_at)}</p>
	</div>
	<span class="status-pill {leaveStatusTone(app.status)}">{leaveStatusLabel(app.status)}</span>
</section>

{#if form?.error}<div class="alert error-banner" role="alert">{form.error}</div>{/if}
{#if data.successMessage}<div class="success error-banner" role="status">{data.successMessage}</div>{/if}

<div class="content-grid">
	<div style="display:grid;gap:16px">
		<section class="panel">
			<header class="panel-header"><div><h2>Application details</h2><p>{app.college_name ?? ''} · {app.department_name ?? ''}</p></div></header>
			<div class="panel-body">
				<div class="summary-row"><span>Leave type</span><strong>{app.leave_code} — {app.leave_type_name}</strong></div>
				<div class="summary-row"><span>Dates & sessions</span><strong>{app.from_date} ({sessionLabel(app.start_session)}) to {app.to_date} ({sessionLabel(app.end_session)})</strong></div>
				<div class="summary-row"><span>Calendar / counted days</span><strong>{app.total_calendar_days} calendar day(s) · {app.total_leave_days} leave unit(s){app.is_emergency ? ' · Emergency leave' : ''}</strong></div>
				<div class="summary-row"><span>Reason</span><strong style="white-space:pre-wrap;text-align:left">{app.reason}</strong></div>
				<div class="summary-row"><span>Contact during leave</span><strong>{app.contact_during_leave || '—'}</strong></div>
				<div class="summary-row"><span>Address during leave</span><strong>{app.address_during_leave || '—'}</strong></div>
				<div class="summary-row"><span>Emergency contact</span><strong>{app.emergency_contact || '—'}</strong></div>
				<div class="summary-row"><span>Supporting document</span><strong>{app.requires_document ? 'Required by policy for this leave — see documents below' : 'Not required by policy'}</strong></div>
				{#if app.cancellation_reason}<div class="summary-row"><span>Cancellation reason</span><strong>{app.cancellation_reason}</strong></div>{/if}
			</div>
		</section>

		{#if data.account}
			<section class="panel">
				<header class="panel-header"><div><h2>Leave balance snapshot</h2><p>Ledger-based balance for this leave type and period.</p></div></header>
				<div class="panel-body">
					<div class="summary-row"><span>Closing balance</span><strong>{data.account.closing_balance}</strong></div>
					<div class="summary-row"><span>Pending reserved</span><strong>{data.account.pending}</strong></div>
					<div class="summary-row"><span>Available balance</span><strong>{Number(data.account.closing_balance) - Number(data.account.pending)}</strong></div>
					<div class="summary-row"><span>Period</span><strong>{data.account.period_start} to {data.account.period_end}</strong></div>
				</div>
			</section>
		{/if}

		<section class="panel">
			<header class="panel-header"><div><h2>Day-wise calculation</h2><p>Server-side policy calculation (holidays / weekly offs per settings).</p></div></header>
			{#if data.days.length}
				<div class="table-wrap"><table class="manager-table"><thead><tr><th>Date</th><th>Session</th><th>Holiday</th><th>Weekly off</th><th>Counted</th><th>Units</th><th>Reason</th></tr></thead><tbody>
					{#each data.days as day (day.id)}
						<tr>
							<td>{day.leave_date}</td><td>{sessionLabel(day.session_type)}</td>
							<td>{day.is_holiday ? 'Yes' : '—'}</td><td>{day.is_weekly_off ? 'Yes' : '—'}</td>
							<td>{day.is_counted_as_leave ? 'Yes' : 'No'}</td><td>{day.leave_units}</td><td>{day.calculation_reason}</td>
						</tr>
					{/each}
				</tbody></table></div>
			{:else}
				<div class="empty-state"><strong>No day rows</strong>Calculation rows will appear here.</div>
			{/if}
		</section>

		<section class="panel">
			<header class="panel-header"><div><h2>Approval workflow</h2><p>Steps run in configured order. Rejection stops the workflow; remarks are mandatory for reject / clarification.</p></div></header>
			{#if data.steps.length}
				<div class="table-wrap"><table class="manager-table"><thead><tr><th>Step</th><th>Approver role</th><th>Status</th><th>Acted by</th><th>Remarks</th><th>Action at</th></tr></thead><tbody>
					{#each data.steps as step (step.id)}
						<tr>
							<td>{step.step_order}</td><td style="text-transform:capitalize">{step.approver_role.replace('_', ' ')}</td>
							<td><span class="status-pill {step.approval_status === 'Approved' ? 'active' : step.approval_status === 'Rejected' ? 'danger' : step.approval_status === 'Pending' ? 'pending' : 'inactive'}">{step.approval_status}</span></td>
							<td>{step.acted_by_name ?? '—'}{#if step.delegated_from_name}<small class="cell-subtitle">via delegation from {step.delegated_from_name}</small>{/if}</td>
							<td>{step.remarks ?? '—'}</td><td>{fmtDateTime(step.action_at)}</td>
						</tr>
					{/each}
				</tbody></table></div>
			{:else}
				<div class="empty-state"><strong>No approval steps</strong>This leave type does not require approval.</div>
			{/if}

			{#if data.canAct && data.currentStep}
				<form method="POST" action="?/approve" class="form-stack" style="padding:0 19px 19px">
					<input type="hidden" name="application_id" value={app.id} />
					<div class="fields-grid">
						<label class="form-field span-two"><span>Decision (current step: {data.currentStep.approver_role.replace('_', ' ')})</span>
							<select name="decision" required>
								<option value="approved">Approve</option>
								<option value="rejected">Reject — remarks mandatory</option>
								<option value="clarification">Return for clarification — remarks mandatory</option>
							</select>
						</label>
						<label class="form-field span-two"><span>Remarks</span><textarea name="remarks" rows="3" placeholder="Required for rejection / clarification; recorded on approval too"></textarea></label>
					</div>
					<div class="inline-form">
						<button class="primary-button" type="submit" name="decision" value="approved"><CheckCircle2 size={14} /> Submit decision</button>
					</div>
					<small>Before approving, review balance, conflicts and timetable impact below. Staffing conflicts are warnings — they never auto-reject leave.</small>
				</form>
			{/if}

			{#if app.status === 'cancellation_requested' && !data.isApplicant}
				<form method="POST" action="?/decideCancellation" class="form-stack" style="padding:0 19px 19px">
					<input type="hidden" name="application_id" value={app.id} />
					<div class="fields-grid">
						<label class="form-field span-two"><span>Cancellation decision</span>
							<select name="decision" required>
								<option value="approve">Approve cancellation (balance credited back)</option>
								<option value="reject">Reject cancellation (leave stays approved)</option>
							</select>
						</label>
						<label class="form-field span-two"><span>Remarks (mandatory when rejecting)</span><textarea name="remarks" rows="2"></textarea></label>
					</div>
					<button class="secondary-button" type="submit"><MessageSquareWarning size={14} /> Decide cancellation</button>
				</form>
			{/if}
		</section>

		{#if data.conflictsApproved.length || data.conflictsTentative.length}
			<section class="panel">
				<header class="panel-header"><div><h2>Department staffing during this leave</h2><p>Warnings for decision-makers only — never an automatic rejection.</p></div></header>
				<div class="panel-body" style="display:grid;gap:10px">
					{#each data.conflictsApproved as c (c.id)}
						<div class="summary-row"><span>Approved leave overlap</span><strong>{c.faculty_name} · {c.leave_application_number} · {c.from_date} to {c.to_date} ({c.total_leave_days} day(s))</strong></div>
					{/each}
					{#each data.conflictsTentative as c (c.id)}
						<div class="summary-row"><span>Tentative (pending) overlap</span><strong>{c.faculty_name} · {c.leave_application_number} · {c.from_date} to {c.to_date} ({c.total_leave_days} day(s))</strong></div>
					{/each}
				</div>
			</section>
		{/if}

		<section class="panel">
			<header class="panel-header"><div><h2>Timetable lectures affected</h2><p>Published-timetable lectures of this faculty on counted leave days. Proxy allocation is a separate later phase — nothing is auto-allocated here.</p></div></header>
			{#if data.impactError}
				<div class="alert error-banner" role="alert">{data.impactError}</div>
			{/if}
			{#if data.impact.length}
				<div class="table-wrap"><table class="manager-table"><thead><tr><th>Date</th><th>Time</th><th>Subject</th><th>Room</th><th>Session</th><th>Version</th></tr></thead><tbody>
					{#each data.impact as lecture, i (i)}
						<tr>
							<td>{lecture.lecture_date}</td><td>{lecture.start_time} – {lecture.end_time}</td>
							<td>{lecture.subject_label}</td><td>{lecture.room_label}</td><td>{lecture.session_type}</td>
							<td>{lecture.is_published_version ? 'Published' : 'Not published'}</td>
						</tr>
					{/each}
				</tbody></table></div>
				<p style="padding:0 19px 14px"><small>{data.impact.length} lecture(s) need proxy planning in the proxy phase.</small></p>
			{:else if !data.impactError}
				<div class="empty-state"><strong>No lectures affected</strong>No published-timetable lectures overlap the counted leave days.</div>
			{/if}
		</section>

		<section class="panel">
			<header class="panel-header"><div><h2>Supporting documents</h2><p>Private storage — links are signed and expire. Only authorized viewers can open them.</p></div></header>
			{#if data.documents.length}
				<div class="table-wrap"><table class="manager-table"><thead><tr><th>File</th><th>Size</th><th>Uploaded</th><th>Action</th></tr></thead><tbody>
					{#each data.documents as doc (doc.id)}
						<tr>
							<td>{doc.original_file_name}</td><td>{Math.max(1, Math.round(doc.file_size / 1024))} KB</td><td>{fmtDateTime(doc.created_at)}</td>
							<td>{#if doc.signed_url}<a class="secondary-button" href={doc.signed_url} target="_blank" rel="noreferrer">View</a>{:else}—{/if}</td>
						</tr>
					{/each}
				</tbody></table></div>
			{:else}
				<div class="empty-state"><strong>No documents</strong>{app.requires_document ? 'A supporting document is required for this leave.' : 'No supporting documents were uploaded.'}</div>
			{/if}
		</section>

		<section class="panel">
			<header class="panel-header"><div><h2>Audit history</h2><p>Append-only event log for this application.</p></div></header>
			{#if data.events.length}
				<div class="table-wrap"><table class="manager-table"><thead><tr><th>Event</th><th>Status change</th><th>Remarks</th><th>When</th></tr></thead><tbody>
					{#each data.events as ev (ev.id)}
						<tr><td><strong>{ev.event_type}</strong></td><td>{ev.old_status ?? '—'} → {ev.new_status ?? '—'}</td><td>{ev.remarks ?? '—'}</td><td>{fmtDateTime(ev.created_at)}</td></tr>
					{/each}
				</tbody></table></div>
			{:else}
				<div class="empty-state"><strong>No events</strong></div>
			{/if}
		</section>
	</div>
</div>
