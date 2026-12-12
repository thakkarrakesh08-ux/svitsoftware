<script lang="ts">
	let { data, form }: { data: any; form: any } = $props();
	const ev = data.event;
	const canApprove = data.role === 'university_admin' || ev.approval_status === 'pending';
	let showRecurrence = $state(false);
</script>

{#if form?.error}<div class="alert error">{form.error}</div>{/if}
{#if data.successMessage}<div class="alert success">Done: {data.successMessage.replaceAll('-', ' ')}</div>{/if}

<p><a class="back-link" href="{data.basePath}/events">← All events</a></p>
<header class="page-head">
	<div>
		<p class="eyebrow">{data.categoryName ?? 'Event'}</p>
		<h1>{ev.event_title}</h1>
		<p class="muted">
			{ev.start_date} → {ev.end_date}
			{#if !ev.is_all_day && ev.start_time} · {ev.start_time.slice(0, 5)}–{(ev.end_time ?? '').slice(0, 5)}{/if}
			{#if ev.is_all_day} · All day{/if}
			· {ev.timezone}
		</p>
	</div>
	<div class="head-actions">
		{#if data.isManager && !ev.parent_event_id}
			<a class="button secondary" href="{data.basePath}/events/{ev.id}/edit">Edit</a>
		{/if}
	</div>
</header>

<section class="panel">
	<div class="panel-body detail-fields">
		<p><strong>Description:</strong> {ev.event_description ?? '—'}</p>
		<p><strong>Location:</strong> {ev.event_location ?? '—'}</p>
		<p><strong>Scope:</strong>
			{#if data.collegeIds.length}{data.collegeIds.length} college(s) selected{:else if ev.college_id}Own college{:else}University-wide{/if}
			{#if ev.department_name} · {ev.department_name}{/if}
			{#if ev.branch_name} · {ev.branch_name}{/if}
			{#if ev.semester_name} · {ev.semester_name}{/if}
		</p>
		<p><strong>Status:</strong> {ev.event_status} · <strong>Approval:</strong> {ev.approval_status} · <strong>Priority:</strong> {ev.event_priority} · <strong>Visibility:</strong> {ev.visibility}</p>
		{#if ev.is_recurring}
			<p><strong>Recurring:</strong> {ev.recurrence_rule?.freq ?? 'weekly'} every {ev.recurrence_rule?.interval ?? 1} until {ev.recurrence_end_date ?? ev.recurrence_rule?.until ?? '—'}</p>
		{/if}
		{#if ev.parent_event_id}
			<p><strong>Edited occurrence:</strong> {ev.occurrence_date} of a recurring series.</p>
		{/if}
		<p class="muted">Created {ev.created_at?.slice(0, 10)} · Updated {ev.updated_at?.slice(0, 10)}
			{#if ev.approved_at} · Approved {ev.approved_at.slice(0, 10)}{/if}
		</p>
	</div>
</section>

{#if data.conflicts?.length}
	<section class="panel warn-panel">
		<header class="panel-header"><div><h2>Timetable conflict warning</h2><p>This event overlaps {data.conflicts.length} scheduled lecture occurrence(s). Lectures were <strong>not</strong> changed — use the timetable module to revise if needed.</p></div></header>
		<div class="panel-body">
			<table class="data-table">
				<thead><tr><th>Date</th><th>Time</th></tr></thead>
				<tbody>{#each data.conflicts.slice(0, 20) as c (c.timetable_entry_id + c.conflict_date)}<tr><td>{c.conflict_date}</td><td>{c.start_time}–{c.end_time}</td></tr>{/each}</tbody>
			</table>
		</div>
	</section>
{/if}

<section class="panel">
	<header class="panel-header"><div><h2>Attachments</h2><p>Private files, shared via signed links only with people who can view this event.</p></div></header>
	<div class="panel-body">
		{#each data.attachments as a (a.id)}
			<div class="agenda-row-static">
				<span>{a.file_name}<small class="cell-subtitle">{a.mime_type ?? ''} · {a.file_size ? Math.round(a.file_size / 1024) + ' KB' : ''}</small></span>
				{#if a.signed_url}<a class="link-button" href={a.signed_url} target="_blank" rel="noreferrer">Download</a>{/if}
				{#if data.isManager}
					<form method="POST" action="?/deleteAttachment" class="inline-form">
						<input type="hidden" name="id" value={a.id} />
						<button class="button danger small" type="submit">Delete</button>
					</form>
				{/if}
			</div>
		{:else}
			<p class="muted">No attachments.</p>
		{/each}
	</div>
</section>

<section class="panel">
	<header class="panel-header"><div><h2>Recipients &amp; reminders</h2><p>{data.recipientCount} explicit recipient rule(s). Reminders are materialised from active rules and deduplicated.</p></div></header>
	<div class="panel-body">
		{#each data.recipients as r (r.id)}
			<p class="recipient-line">
				{r.recipient_type}{#if r.recipient_role}: {r.recipient_role}{/if}{#if r.recipient_label}: {r.recipient_label}{/if}
				<small>· {r.delivery_status}</small>
			</p>
		{:else}
			<p class="muted">No explicit recipients — reminders go to rule target roles in scope.</p>
		{/each}
		{#if data.isManager && ev.event_status !== 'cancelled'}
			<div class="form-actions">
				<form method="POST" action="?/rescheduleReminders" class="inline-form">
					<input type="hidden" name="id" value={ev.id} />
					<button class="button secondary small" type="submit">Recalculate reminders</button>
				</form>
				<a class="button secondary small" href="{data.basePath.replace('/academic-calendar', '')}/reminders">Open my reminders to acknowledge</a>
			</div>
		{/if}
	</div>
</section>

{#if ev.approval_status === 'pending' && (data.role === 'university_admin' || data.role === 'principal')}
	<section class="panel warn-panel">
		<header class="panel-header"><div><h2>Approval workflow</h2><p>Approve to publish this event, or reject / request changes. Acknowledgement by recipients is separate from approval.</p></div></header>
		<div class="panel-body">
			<form method="POST" action="?/approveEvent" class="inline-form-form">
				<input type="hidden" name="id" value={ev.id} />
				<label class="form-field"><span>Remarks</span><input name="remarks" /></label>
				<div class="form-actions">
					<button class="button primary" name="decision" value="approved" type="submit">Approve &amp; publish</button>
					<button class="button secondary" name="decision" value="changes_requested" type="submit">Request changes</button>
					<button class="button danger" name="decision" value="rejected" type="submit">Reject</button>
				</div>
			</form>
		</div>
	</section>
{/if}

{#if data.isManager && ev.is_recurring && !ev.parent_event_id}
	<section class="panel">
		<header class="panel-header"><div><h2>Recurring series</h2><p>Edit one occurrence, this and following, or the entire series. History is preserved.</p></div></header>
		<div class="panel-body">
			<button class="button secondary small" onclick={() => (showRecurrence = !showRecurrence)}>{showRecurrence ? 'Hide' : 'Edit occurrence…'}</button>
			{#if showRecurrence}
				<form method="POST" action="?/recurrenceEdit" class="stack-form">
					<input type="hidden" name="id" value={ev.id} />
					<label class="form-field"><span>Edit</span>
						<select name="mode">
							<option value="this_only">This event only</option>
							<option value="following">This and following events</option>
							<option value="entire">Entire series</option>
						</select>
					</label>
					<label class="form-field"><span>Occurrence date</span><input type="date" name="occurrence_date" required value={ev.start_date} /></label>
					<label class="form-field"><span>New title (optional)</span><input name="event_title" /></label>
					<label class="form-field"><span>New location (optional)</span><input name="event_location" /></label>
					<label class="form-field"><span>New start date (optional)</span><input type="date" name="start_date" /></label>
					<label class="form-field"><span>New end date (optional)</span><input type="date" name="end_date" /></label>
					<button class="button primary" type="submit">Apply recurrence edit</button>
				</form>
			{/if}
		</div>
	</section>
{/if}

{#if data.isManager && ev.event_status !== 'cancelled'}
	<section class="panel danger-panel">
		<div class="panel-body">
			<form method="POST" action="?/cancelEvent" class="inline-form-form">
				<input type="hidden" name="id" value={ev.id} />
				<label class="form-field"><span>Cancellation reason</span><input name="reason" required /></label>
				<button class="button danger" type="submit">Cancel event &amp; its pending reminders</button>
			</form>
		</div>
	</section>
{/if}

{#if data.approvals?.length}
	<section class="panel">
		<header class="panel-header"><div><h2>Approval history</h2></div></header>
		<div class="panel-body">
			{#each data.approvals as a (a.id)}
				<p class="recipient-line">{a.approval_status} · reviewer role {a.reviewer_role ?? '—'} · {a.reviewed_at?.slice(0, 10) ?? 'pending'}{#if a.remarks} · “{a.remarks}”{/if}</p>
			{/each}
		</div>
	</section>
{/if}

{#if data.revisions?.length}
	<section class="panel">
		<header class="panel-header"><div><h2>Revision history</h2><p>Previous titles/dates are preserved.</p></div></header>
		<div class="panel-body">
			{#each data.revisions as r (r.id)}
				<p class="recipient-line">v{r.version_number} · {r.revised_at?.slice(0, 10)}{#if r.revision_reason} · {r.revision_reason}{/if}
					<small>Title: {r.revised_data?.event_title ?? '—'} · {r.revised_data?.start_date ?? ''} → {r.revised_data?.end_date ?? ''}</small>
				</p>
			{/each}
		</div>
	</section>
{/if}

{#if data.log?.length}
	<section class="panel">
		<header class="panel-header"><div><h2>Audit log</h2></div></header>
		<div class="panel-body">
			{#each data.log as l (l.id)}
				<p class="recipient-line">{l.action_type} · {l.performed_at?.slice(0, 16).replace('T', ' ')}{#if l.remarks} · {l.remarks}{/if}</p>
			{/each}
		</div>
	</section>
{/if}

<style>
	.recipient-line { border-bottom: 1px solid #e5eaf2; padding: 6px 0; margin: 0; }
	.stack-form { display: grid; gap: 10px; max-width: 520px; margin-top: 12px; }
	.inline-form-form { display: grid; gap: 10px; }
	.warn-panel { border-color: #f59e0b; }
	.danger-panel { border-color: #fecaca; }
</style>
