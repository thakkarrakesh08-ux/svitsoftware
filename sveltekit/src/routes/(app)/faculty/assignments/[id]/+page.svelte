<script lang="ts">
	import { ArrowLeft, CheckCircle2, Play, Save, Send } from '@lucide/svelte';
	import {
		eventTypeLabel,
		formatAssignmentDateTime,
		formatRemainingTime,
		isRecipientOverdue,
		recipientStatusLabel,
		recipientStatusTone
	} from '../../../../../lib/shared/assignment-utils';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
	const assignment = $derived(data.assignment);
	const mine = $derived(data.myRecipient);
	const successText: Record<string, string> = {
		acknowledged: 'Assignment acknowledged.',
		started: 'Work started.',
		progress_saved: 'Progress saved.',
		submitted: 'Work submitted successfully. Your reviewer has been notified.',
		draft_saved: 'Draft saved — submit when ready.',
		comment_added: 'Comment added.'
	};
	const isClosed = $derived(!!mine && ['approved', 'rejected', 'cancelled'].includes(mine.effective_status));
	const isSubmitted = $derived(!!mine && ['submitted', 'late_submitted', 'resubmitted', 'under_review'].includes(mine.effective_status));
	const isLateNow = $derived(!!mine && !isClosed && !isSubmitted && isRecipientOverdue(mine));
	const mySubmissions = $derived((data.submissions ?? []).filter((s: any) => s.assignment_recipient_id === mine?.id));
	const myReviews = $derived((data.reviews ?? []).filter((r: any) => r.assignment_recipient_id === mine?.id));
	const latestReview = $derived(myReviews[0] ?? null);
</script>

<svelte:head><title>{assignment.title} | SVIT CAMPUS360</title><meta name="description" content="Your assignment workspace: acknowledge, update progress, upload documents and submit work." /></svelte:head>

<a class="back-link" href="/faculty/assignments"><ArrowLeft size={15} /> My assignments</a>

<section class="page-heading">
	<div><p class="eyebrow">ASSIGNMENT {assignment.assignment_number}</p><h1>{assignment.title}</h1><p>{assignment.description || 'No description provided.'}</p></div>
	{#if mine}<span class="status-pill {recipientStatusTone(mine.effective_status)}">{recipientStatusLabel(mine.effective_status)}</span>{/if}
</section>

{#if form?.error}<div class="alert error-banner" role="alert">{form.error}</div>{/if}
{#if data.successMessage}<div class="success error-banner" role="status">{successText[data.successMessage] ?? data.successMessage}</div>{/if}

<div class="content-grid">
	<div style="display:grid;gap:16px">
		<section class="panel">
			<header class="panel-header"><div><h2>Assignment details</h2><p>Assigned by {assignment.assigned_by_role || 'management'} · {formatAssignmentDateTime(assignment.published_at ?? assignment.created_at)}</p></div></header>
			<div class="panel-body">
				<div class="summary-row"><span>Instructions</span><strong style="white-space:pre-wrap;text-align:left">{assignment.instructions || '—'}</strong></div>
				<div class="summary-row"><span>Category / Priority</span><strong>{assignment.category?.name ?? '—'} / {assignment.priority?.name ?? '—'}</strong></div>
				<div class="summary-row"><span>Start</span><strong>{formatAssignmentDateTime(assignment.start_at)}</strong></div>
				<div class="summary-row"><span>Your due date</span><strong>{mine ? formatAssignmentDateTime(mine.revision_due_at && mine.effective_status === 'returned_for_revision' ? String(mine.revision_due_at) : mine.current_due_at) : formatAssignmentDateTime(assignment.due_at)} ({formatRemainingTime(mine?.current_due_at)})</strong></div>
				<div class="summary-row"><span>Requirements</span><strong>{[assignment.submission_text_required && 'submission text', (assignment.document_required || assignment.requires_document) && 'document', assignment.work_summary_required && 'work summary'].filter(Boolean).join(', ') || 'Flexible'} · allowed {(assignment.allowed_file_types ?? []).join(', ')} · max {Math.round((assignment.maximum_file_size ?? 0) / 1024)} KB</strong></div>
				<div class="summary-row"><span>Late submission</span><strong>{assignment.allow_late_submission ? 'Allowed — marked late after due date' : 'Blocked unless an authorized exception is recorded'}</strong></div>
				{#if latestReview}<div class="summary-row"><span>Reviewer remarks ({recipientStatusLabel(latestReview.review_status)})</span><strong>{latestReview.remarks || '—'}{latestReview.marks_or_score != null ? ` · Score ${latestReview.marks_or_score}` : ''}</strong></div>{/if}
			</div>
		</section>

		{#if mine && !isClosed}
			<section class="panel">
				<header class="panel-header"><div><h2>Your work</h2><p>Acknowledge, track progress, save drafts and submit. Earlier versions are always preserved.</p></div></header>
				<div class="panel-body" style="display:grid;gap:16px">
					<div class="inline-form">
						{#if ['assigned', 'pending', 'not_submitted', 'scheduled'].includes(mine.effective_status)}
							<form method="POST" action="?/acknowledge"><input type="hidden" name="recipient_id" value={mine.id} /><button class="primary-button" type="submit"><CheckCircle2 size={14} /> Acknowledge assignment</button></form>
						{/if}
						{#if !isSubmitted}
							<form method="POST" action="?/start"><input type="hidden" name="recipient_id" value={mine.id} /><button class="secondary-button" type="submit"><Play size={14} /> Start work</button></form>
						{/if}
					</div>

					{#if !isSubmitted}
						<form method="POST" action="?/progress" class="mini-form">
							<input type="hidden" name="recipient_id" value={mine.id} />
							<label class="form-field"><span>Progress % — {mine.progress_percentage}%</span><input type="range" name="progress_percentage" min="0" max="100" value={mine.progress_percentage} /></label>
							<label class="form-field" style="width:100%"><span>Work summary</span><textarea name="work_summary" rows="2" placeholder="What have you completed so far?">{mine.work_summary}</textarea></label>
							<button class="secondary-button" type="submit">Save progress</button>
						</form>

						<form method="POST" action="?/submit" enctype="multipart/form-data" class="form-stack">
							<input type="hidden" name="recipient_id" value={mine.id} />
							<input type="hidden" name="assignment_id" value={assignment.id} />
							<label class="form-field"><span>Submission text</span><textarea name="submission_text" rows="5" placeholder="Paste or type your completed work here…"></textarea></label>
							<label class="form-field"><span>Work summary</span><textarea name="work_summary" rows="2">{mine.work_summary}</textarea></label>
							<label class="form-field"><span>Supporting documents</span><input type="file" name="documents" multiple /><small class="muted">Allowed: {(assignment.allowed_file_types ?? []).join(', ')} · max {Math.round((assignment.maximum_file_size ?? 0) / 1024)} KB per file. Files are stored privately — only you and your reviewer can open them.</small></label>
							{#if isLateNow && !assignment.allow_late_submission}
								<div class="alert" role="alert">This assignment is past due and late submission is blocked unless an authorized exception applies.</div>
								<label class="form-field"><span>Exception approver (HOD/Principal)</span><select name="late_exception_approved_by"><option value="">Select approver…</option>{#each (data.managers ?? []) as m (m.user_id)}<option value={m.user_id}>{m.full_name} ({m.role})</option>{/each}</select></label>
								<label class="form-field"><span>Exception reason</span><input name="late_exception_reason" placeholder="e.g. Hospitalized — HOD approved verbally on …" /></label>
							{/if}
							<div style="display:flex;gap:9px;flex-wrap:wrap">
								<button class="secondary-button" type="submit" formaction="?/saveDraft"><Save size={14} /> Save draft</button>
								<button class="primary-button" type="submit" onclick={(e) => { if (!window.confirm('Submit this work for review? You can still resubmit after a revision request.')) e.preventDefault(); }}><Send size={14} /> {mine.effective_status === 'returned_for_revision' ? 'Resubmit work' : 'Submit work'}</button>
							</div>
						</form>
					{:else}
						<p class="profile-note">Submitted and awaiting review. Your reviewer can approve, reject, return for revision, or request more information. If returned, you can resubmit a new version here.</p>
					{/if}
				</div>
			</section>
		{/if}

		<section class="panel">
			<header class="panel-header"><div><h2>Your submissions</h2><p>Version history — nothing is overwritten.</p></div></header>
			<div class="panel-body">
				{#if mySubmissions.length}
					<div class="timeline-list">
						{#each mySubmissions as submission (submission.id)}
							<div class="timeline-item">
								<strong>Version {submission.submission_version}</strong> · {submission.status}{#if submission.is_late}<span class="status-pill danger">late</span>{/if}
								<time>{formatAssignmentDateTime(submission.submitted_at)}</time>
								{#if submission.submission_text}<div style="white-space:pre-wrap;margin-top:4px">{submission.submission_text}</div>{/if}
								{#if submission.work_summary}<div class="muted">{submission.work_summary}</div>{/if}
								{#each (data.documents ?? []).filter((d: any) => d.submission_id === submission.id) as doc (doc.id)}<div>{#if doc.signed_url}<a class="doc-link" href={doc.signed_url} target="_blank" rel="noreferrer">{doc.original_file_name}</a>{:else}{doc.original_file_name}{/if}</div>{/each}
							</div>
						{/each}
					</div>
				{:else}
					<p class="muted">No submissions yet.</p>
				{/if}
				{#if myReviews.length}
					<h3 style="margin:14px 0 6px;font-size:12px">Reviewer decisions</h3>
					{#each myReviews as review (review.id)}<div class="summary-row"><span>{recipientStatusLabel(review.review_status)}</span><strong>{review.remarks || '—'} ({formatAssignmentDateTime(review.reviewed_at)})</strong></div>{/each}
				{/if}
			</div>
		</section>
	</div>

	<div class="right-column">
		<section class="panel">
			<header class="panel-header"><div><h2>Comments</h2><p>Visible to you and your reviewer.</p></div></header>
			<div class="panel-body">
				{#if data.comments?.length}
					{#each data.comments as comment (comment.id)}<div class="notification-item"><div><strong>{comment.author_user_id === mine?.recipient_user_id ? 'You' : 'Reviewer'}</strong><p>{comment.comment_text}</p><time>{formatAssignmentDateTime(comment.created_at)}</time></div></div>{/each}
				{:else}<p class="muted">No comments yet.</p>{/if}
				{#if mine && !isClosed}
					<form method="POST" action="?/comment" class="form-stack" style="margin-top:10px">
						<input type="hidden" name="recipient_id" value={mine.id} />
						<label class="form-field"><span>Add a comment</span><textarea name="comment_text" required rows="2"></textarea></label>
						<label class="form-field"><span>Visibility</span><select name="visibility"><option value="shared">Reviewer can see</option><option value="reviewer_only">Reviewer only (private note)</option></select></label>
						<button class="secondary-button" type="submit">Add comment</button>
					</form>
				{/if}
			</div>
		</section>
		<section class="panel">
			<header class="panel-header"><div><h2>Your timeline</h2><p>Your assignment event history.</p></div></header>
			<div class="panel-body"><div class="timeline-list">
				{#each (data.events ?? []) as event (event.id)}<div class="timeline-item"><strong>{eventTypeLabel(event.event_type)}</strong><time>{formatAssignmentDateTime(event.created_at)}</time>{#if event.remarks}<div>{event.remarks}</div>{/if}</div>{:else}<p class="muted">No events yet.</p>{/each}
			</div></div>
		</section>
	</div>
</div>
