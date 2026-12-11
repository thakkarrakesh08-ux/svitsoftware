<script lang="ts">
	import { ArrowLeft, Bell, FileText, Flag, History, MessageSquare, Star, XCircle } from '@lucide/svelte';
	import {
		eventTypeLabel,
		formatAssignmentDateTime,
		formatRemainingTime,
		recipientStatusLabel,
		recipientStatusTone
	} from '../../shared/assignment-utils';

	type Props = {
		data: any;
		backHref: string;
		backLabel: string;
		managerActions?: boolean;
		form?: any;
	};
	let { data, backHref, backLabel, managerActions = true, form }: Props = $props();
	const assignment = $derived(data.assignment);
	const success = $derived(data.successMessage);

	function submissionsFor(recipientId: string) {
		return (data.submissions ?? []).filter((s: any) => s.assignment_recipient_id === recipientId);
	}
	function documentsFor(submissionId: string) {
		return (data.documents ?? []).filter((d: any) => d.submission_id === submissionId);
	}
	function latestReview(recipientId: string) {
		return (data.reviews ?? []).find((r: any) => r.assignment_recipient_id === recipientId);
	}
	function latestSubmitted(recipientId: string) {
		return (data.submissions ?? []).find(
			(s: any) => s.assignment_recipient_id === recipientId && s.status !== 'draft'
		);
	}
</script>

<a class="back-link" href={backHref}><ArrowLeft size={15} /> {backLabel}</a>

<section class="page-heading">
	<div>
		<p class="eyebrow">ASSIGNMENT {assignment.assignment_number}</p>
		<h1>{assignment.title}</h1>
		<p>{assignment.description || 'No description provided.'}</p>
	</div>
	<div class="heading-actions">
		<span class="status-pill {assignment.status === 'published' ? 'active' : assignment.status === 'cancelled' ? 'danger' : 'inactive'}">{assignment.status}</span>
		{#if assignment.priority?.name}<span class="date-pill">{assignment.priority.name} priority</span>{/if}
	</div>
</section>

{#if form?.error}<div class="alert error-banner" role="alert">{form.error} <a class="text-link" href={`${backHref}/${assignment.id}`}>Reload assignment</a></div>{/if}
{#if success}<div class="success error-banner" role="status">{success}</div>{/if}

<div class="content-grid">
	<div style="display:grid;gap:16px">
		<section class="panel">
			<header class="panel-header"><div><h2>Assignment details</h2><p>{assignment.assignment_type} · {assignment.category?.name ?? 'Uncategorised'}</p></div><FileText size={18} /></header>
			<div class="panel-body">
				<div class="summary-row"><span>Instructions</span><strong style="white-space:pre-wrap;text-align:left">{assignment.instructions || '—'}</strong></div>
				<div class="summary-row"><span>College / Department</span><strong>{assignment.college?.college_name ?? 'University'} / {assignment.department?.department_name ?? 'All departments'}</strong></div>
				<div class="summary-row"><span>Start</span><strong>{formatAssignmentDateTime(assignment.start_at)}</strong></div>
				<div class="summary-row"><span>Due</span><strong>{formatAssignmentDateTime(assignment.due_at)} ({formatRemainingTime(assignment.due_at)})</strong></div>
				<div class="summary-row"><span>Submission requirements</span><strong>{[assignment.submission_text_required && 'text', (assignment.document_required || assignment.requires_document) && 'document', assignment.work_summary_required && 'work summary'].filter(Boolean).join(', ') || 'Flexible'} · {(assignment.allowed_file_types ?? []).join(', ')}</strong></div>
				<div class="summary-row"><span>Late submission</span><strong>{assignment.allow_late_submission ? 'Allowed (marked late)' : 'Blocked unless authorized exception'}</strong></div>
				<div class="summary-row"><span>Review</span><strong>{assignment.hod_review_required ? 'HOD review' : 'No HOD review'}{assignment.principal_review_required ? ' + Principal approval' : ''}{assignment.marks_enabled ? ' · marks enabled' : ''}</strong></div>
				{#if assignment.cancel_reason}<div class="summary-row"><span>Cancellation reason</span><strong>{assignment.cancel_reason}</strong></div>{/if}
			</div>
		</section>

		{#if managerActions && assignment.status === 'published'}
			<section class="panel">
				<header class="panel-header"><div><h2>Manager actions</h2><p>Changes are recorded in the append-only event history and recipients are notified.</p></div></header>
				<div class="panel-body" style="display:grid;gap:16px">
					<form method="POST" action="?/extendAssignment" class="mini-form">
						<input type="hidden" name="assignment_id" value={assignment.id} />
						<strong style="font-size:11px">Extend due date for all open recipients</strong>
						<div class="inline-form">
							<input type="datetime-local" name="new_due_at" required />
							<input name="reason" required placeholder="Reason (required)" style="flex:1;min-width:180px" />
							<button class="secondary-button" type="submit">Extend</button>
						</div>
					</form>
					<form method="POST" action="?/instructions" class="mini-form">
						<input type="hidden" name="assignment_id" value={assignment.id} />
						<strong style="font-size:11px">Update instructions after publication</strong>
						<div class="inline-form">
							<textarea name="instructions" rows="2" style="flex:1;min-width:220px" placeholder="Revised instructions">{assignment.instructions}</textarea>
							<input name="reason" required placeholder="Reason for change" />
							<button class="secondary-button" type="submit">Update &amp; notify</button>
						</div>
					</form>
					<form method="POST" action="?/cancel" class="mini-form" onsubmit={(e) => { if (!window.confirm('Cancel this assignment for every recipient? History is preserved.')) e.preventDefault(); }}>
						<input type="hidden" name="assignment_id" value={assignment.id} />
						<strong style="font-size:11px">Cancel assignment</strong>
						<div class="inline-form">
							<input name="reason" required placeholder="Cancellation reason (required)" style="flex:1;min-width:200px" />
							<button class="danger-button" type="submit"><XCircle size={14} /> Cancel assignment</button>
						</div>
					</form>
				</div>
			</section>
		{/if}

		<section class="panel">
			<header class="panel-header"><div><h2>Recipients &amp; submissions</h2><p>Each faculty member is tracked independently.</p></div></header>
			{#if data.recipients?.length}
				<div class="table-wrap"><table class="manager-table"><thead><tr><th>Faculty</th><th>Status</th><th>Progress</th><th>Due</th><th>Latest submission</th><th>Review</th>{#if managerActions}<th>Actions</th>{/if}</tr></thead><tbody>
					{#each data.recipients as recipient (recipient.id)}
						{@const latest = latestSubmitted(recipient.id)}
						{@const review = latestReview(recipient.id)}
						<tr id={`recipient-${recipient.id}`}>
							<td><strong>{recipient.faculty_name}</strong><small class="cell-subtitle">{recipient.recipient_role}</small></td>
							<td><span class="status-pill {recipientStatusTone(recipient.effective_status)}">{recipientStatusLabel(recipient.effective_status)}</span>{#if recipient.is_overdue}<small class="cell-subtitle">overdue</small>{/if}</td>
							<td><span class="progress-cell"><span class="progress-track"><span class="progress-bar" style="width:{recipient.progress_percentage}%"></span></span>{recipient.progress_percentage}%</span></td>
							<td>{formatAssignmentDateTime(recipient.current_due_at)}{#if recipient.revision_due_at}<small class="cell-subtitle">revision by {formatAssignmentDateTime(recipient.revision_due_at)}</small>{/if}</td>
							<td>
								{#if latest}
									<strong>v{latest.submission_version}</strong> · {formatAssignmentDateTime(latest.submitted_at)}
									{#if latest.is_late}<span class="status-pill danger">late</span>{/if}
									{#if latest.is_late_exception}<small class="cell-subtitle">exception: {latest.late_exception_reason}</small>{/if}
									<small class="cell-subtitle">{latest.submission_text?.slice(0, 120) || latest.work_summary?.slice(0, 120) || ''}</small>
									{#each documentsFor(latest.id) as doc (doc.id)}
										<div>{#if doc.signed_url}<a class="doc-link" href={doc.signed_url} target="_blank" rel="noreferrer">{doc.original_file_name}</a>{:else}<span>{doc.original_file_name}</span>{/if}</div>
									{/each}
									{#if submissionsFor(recipient.id).length > 1}<small class="cell-subtitle">{submissionsFor(recipient.id).length} version(s) preserved below</small>{/if}
								{:else}<span class="muted">Not submitted</span>{/if}
							</td>
							<td>{review ? `${recipientStatusLabel(review.review_status)} — ${formatAssignmentDateTime(review.reviewed_at)}` : '—'}{#if review?.remarks}<small class="cell-subtitle">“{review.remarks}”</small>{/if}{#if review?.marks_or_score != null}<small class="cell-subtitle">Score: {review.marks_or_score}</small>{/if}</td>
							{#if managerActions}
								<td>
									<div style="display:grid;gap:8px;min-width:230px">
										{#if latest && !['approved', 'rejected'].includes(recipient.effective_status)}
											<form method="POST" action="?/review" class="mini-form">
												<input type="hidden" name="recipient_id" value={recipient.id} />
												<input type="hidden" name="submission_id" value={latest.id} />
												<div class="inline-form">
													<select name="review_status" required>
														<option value="approved">Approve</option>
														<option value="returned_for_revision">Return for revision</option>
														<option value="more_information_required">More information required</option>
														<option value="rejected">Reject</option>
													</select>
													{#if assignment.marks_enabled}<input name="marks_or_score" type="number" step="0.01" min="0" placeholder="Score (optional)" style="width:110px" />{/if}
												</div>
												<input name="remarks" placeholder="Review remarks" style="width:100%" />
												<label class="form-field" style="width:100%"><span>Revision deadline (if returning)</span><input type="datetime-local" name="revision_due_at" /></label>
												<button class="primary-button" type="submit"><Star size={13} /> Submit review</button>
											</form>
										{/if}
										{#if !['approved', 'rejected', 'cancelled'].includes(recipient.effective_status)}
											<form method="POST" action="?/remind" class="inline-form">
												<input type="hidden" name="recipient_id" value={recipient.id} />
												<button class="secondary-button" type="submit"><Bell size={13} /> Remind</button>
											</form>
											<details class="mini-form">
												<summary>Extend / escalate</summary>
												<form method="POST" action="?/extendRecipient" class="mini-form">
													<input type="hidden" name="assignment_id" value={assignment.id} />
													<input type="hidden" name="recipient_id" value={recipient.id} />
													<input type="datetime-local" name="new_due_at" required />
													<input name="reason" required placeholder="Extension reason" />
													<button class="secondary-button" type="submit">Extend this recipient</button>
												</form>
												<form method="POST" action="?/escalate" class="mini-form">
													<input type="hidden" name="recipient_id" value={recipient.id} />
													<input name="reason" required placeholder="Escalation reason" />
													<button class="danger-button" type="submit"><Flag size={13} /> Escalate</button>
												</form>
											</details>
										{/if}
									</div>
								</td>
							{/if}
						</tr>
					{/each}
				</tbody></table></div>
			{:else}
				<div class="empty-state"><strong>No recipients yet</strong>{assignment.status === 'draft' ? 'This draft has not been published.' : 'No recipient records were created.'}</div>
			{/if}
		</section>

		<section class="panel">
			<header class="panel-header"><div><h2>Submission versions &amp; reviews</h2><p>Every version is preserved; resubmission never overwrites earlier work.</p></div><History size={18} /></header>
			<div class="panel-body">
				{#if data.submissions?.length}
					<div class="timeline-list">
						{#each data.submissions as submission (submission.id)}
							<div class="timeline-item">
								<strong>{submission.faculty_name ?? ''}Version {submission.submission_version}</strong> · {submission.status}
								{#if submission.is_late}<span class="status-pill danger">late</span>{/if}
								<time>{formatAssignmentDateTime(submission.submitted_at)}</time>
								{#if submission.submission_text}<div style="white-space:pre-wrap;margin-top:4px">{submission.submission_text}</div>{/if}
								{#if submission.work_summary}<div class="muted" style="margin-top:2px">{submission.work_summary}</div>{/if}
								{#each documentsFor(submission.id) as doc (doc.id)}<div>{#if doc.signed_url}<a class="doc-link" href={doc.signed_url} target="_blank" rel="noreferrer">{doc.original_file_name}</a>{:else}{doc.original_file_name}{/if}</div>{/each}
							</div>
						{/each}
					</div>
				{:else}
					<div class="empty-state"><strong>No submissions yet</strong></div>
				{/if}
				{#if data.reviews?.length}
					<h3 style="margin:14px 0 6px;font-size:12px">Reviews</h3>
					{#each data.reviews as review (review.id)}
						<div class="summary-row"><span>{recipientStatusLabel(review.review_status)} · {review.review_stage}</span><strong>{review.remarks || '—'} ({formatAssignmentDateTime(review.reviewed_at)})</strong></div>
					{/each}
				{/if}
				{#if data.extensions?.length}
					<h3 style="margin:14px 0 6px;font-size:12px">Due-date extensions</h3>
					{#each data.extensions as ext (ext.id)}
						<div class="summary-row"><span>{formatAssignmentDateTime(ext.old_due_at)} → {formatAssignmentDateTime(ext.new_due_at)}</span><strong>{ext.reason}</strong></div>
					{/each}
				{/if}
				{#if data.escalations?.length}
					<h3 style="margin:14px 0 6px;font-size:12px">Escalations</h3>
					{#each data.escalations as esc (esc.id)}
						<div class="summary-row"><span>{esc.escalated_to_role} · {esc.status}</span><strong>{esc.reason}</strong></div>
					{/each}
				{/if}
			</div>
		</section>
	</div>

	<div class="right-column">
		<section class="panel">
			<header class="panel-header"><div><h2>Comments</h2><p>Reviewer-only comments are hidden from other faculty.</p></div><MessageSquare size={18} /></header>
			<div class="panel-body">
				{#if data.comments?.length}
					{#each data.comments as comment (comment.id)}
						<div class="notification-item"><div><strong>{comment.visibility === 'reviewer_only' ? 'Reviewer-only note' : 'Comment'}</strong><p>{comment.comment_text}</p><time>{formatAssignmentDateTime(comment.created_at)}</time></div></div>
					{/each}
				{:else}
					<p class="muted">No comments yet.</p>
				{/if}
				<form method="POST" action="?/comment" class="form-stack" style="margin-top:10px">
					<label class="form-field"><span>Recipient</span><select name="recipient_id" required><option value="">Select recipient…</option>{#each (data.recipients ?? []) as recipient (recipient.id)}<option value={recipient.id}>{recipient.faculty_name}</option>{/each}</select></label>
					<label class="form-field"><span>Comment</span><textarea name="comment_text" required rows="2"></textarea></label>
					<label class="form-field"><span>Visibility</span><select name="visibility"><option value="shared">Faculty + reviewer</option><option value="reviewer_only">Reviewer only</option></select></label>
					<button class="secondary-button" type="submit">Add comment</button>
				</form>
			</div>
		</section>

		<section class="panel">
			<header class="panel-header"><div><h2>Event history</h2><p>Append-only audit trail.</p></div><History size={18} /></header>
			<div class="panel-body">
				<div class="timeline-list">
					{#each (data.events ?? []) as event (event.id)}
						<div class="timeline-item"><strong>{eventTypeLabel(event.event_type)}</strong>{#if event.new_status}<span class="status-pill {recipientStatusTone(event.new_status)}">{recipientStatusLabel(event.new_status)}</span>{/if}<time>{formatAssignmentDateTime(event.created_at)}</time>{#if event.remarks}<div>{event.remarks}</div>{/if}</div>
					{:else}
						<p class="muted">No events recorded.</p>
					{/each}
				</div>
			</div>
		</section>

		<section class="panel">
			<header class="panel-header"><div><h2>Reminders</h2><p>Recipient-specific reminder history.</p></div><Bell size={18} /></header>
			<div class="panel-body">
				{#if data.reminders?.length}
					{#each data.reminders as reminder (reminder.id)}
						<div class="summary-row"><span>{reminder.reminder_type} · {reminder.status}</span><strong>{formatAssignmentDateTime(reminder.sent_at ?? reminder.scheduled_at)}</strong></div>
					{/each}
				{:else}
					<p class="muted">No reminders sent yet.</p>
				{/if}
			</div>
		</section>
	</div>
</div>
