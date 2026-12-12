<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { FileText, Clock, CheckCheck, AlertTriangle, Users, Mail, Archive, Trash2, Edit3, Share2 } from '@lucide/svelte';
	import type { PageData } from './$types';
	import { warningStatusLabel, recipientStatusTone, formatWarningDateTime, formatWarningDate, isOverdue } from '../../../../../lib/shared/warnings-utils';

	let { data, form }: { data: PageData; form?: { error?: string } } = $props();
	const { warning, recipients, replies, events, documents, escalations, role } = data;

	let successMessage = $derived(page.url.searchParams.get('success'));
	let errorMessage = $derived(page.url.searchParams.get('error'));

	function docSignedUrl(storagePath: string) {
		return `/api/warnings/documents/signed?storage_path=${encodeURIComponent(storagePath)}`;
	}

	function isClosed() {
		return ['resolved', 'cancelled', 'archived'].includes(warning.status);
	}

	function canManage() {
		return ['university_admin', 'principal', 'hod'].includes(role ?? '');
	}
</script>

<svelte:head>
	<title>Warning {warning.warning_number} | SVIT CAMPUS360</title>
</svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">WARNING MANAGEMENT</p>
		<h1>Warning {warning.warning_number}</h1>
		<p>{warning.category} · {warning.severity} · issued to {warning.subject_type === 'student' ? 'a student' : 'a faculty member'}</p>
	</div>
	<div class="heading-actions">
		<a class="secondary-button" href="/hod/warnings"><Users size={14} style="margin-right:6px" /> Back to warnings</a>
		{#if canManage() && !isClosed()}
			<a class="primary-button" href={`/hod/warnings/${warning.id}/edit`}><Edit3 size={14} style="margin-right:6px" /> Edit details</a>
		{/if}
		<a class="secondary-button" href={`/api/warnings/letter/${warning.id}`}><FileText size={14} style="margin-right:6px" /> Download letter PDF</a>
	</div>
</section>

{#if successMessage}<div class="success success-banner" role="status">{successMessage}</div>{/if}
{#if errorMessage}<div class="alert error-banner" role="alert">{errorMessage}</div>{/if}
{#if form?.error}<div class="alert error-banner" role="alert">{form.error}</div>{/if}

<section class="panel">
	<div class="panel-body">
		<div style="display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start">
			<div style="flex:1;min-width:260px">
				<p style="font-size:10px;color:#748198;margin:0 0 4px">Warning number</p>
				<div style="font-size:15px;font-weight:800;letter-spacing:.04em;font-family:ui-monospace">{warning.warning_number ?? '—'}</div>
				<p style="font-size:10px;color:#748198;margin:10px 0 4px">Warning date</p>
				<div style="font-size:12px">{formatWarningDate(warning.warning_date)}</div>
			</div>
			<div style="flex:1;min-width:260px">
				<p style="font-size:10px;color:#748198;margin:0 0 4px">Category</p>
				<div style="font-size:12px;font-weight:700">{warning.category}</div>
				<p style="font-size:10px;color:#748198;margin:10px 0 4px">Severity</p>
				<div style="font-size:12px;font-weight:700">{warning.severity}</div>
			</div>
			<div style="flex:1;min-width:260px">
				<p style="font-size:10px;color:#748198;margin:0 0 4px">Status</p>
				<span class="status-pill" class:active={recipientStatusTone(warning.status)==='active'} class:inactive={recipientStatusTone(warning.status)==='inactive'}>{warningStatusLabel(warning.status)}</span>
				{#if isOverdue(warning.respond_by, warning.status)}<p style="font-size:9px;color:#c14955;margin:4px 0 0">Response overdue</p>{/if}
				{#if isOverdue(warning.action_deadline, warning.status)}<p style="font-size:9px;color:#c14955;margin:4px 0 0">Action overdue</p>{/if}
			</div>
			<div style="flex:1;min-width:260px">
				<p style="font-size:10px;color:#748198;margin:0 0 4px">Response due</p>
				<div style="font-size:12px">{warning.respond_by ? formatWarningDate(warning.respond_by) : '—'}</div>
				<p style="font-size:10px;color:#748198;margin:10px 0 4px">Action due</p>
				<div style="font-size:12px">{warning.action_deadline ? formatWarningDate(warning.action_deadline) : '—'}</div>
			</div>
		</div>
		<div style="margin-top:14px;border-top:1px solid #edf0f5;padding-top:12px">
			<p style="font-size:10px;color:#748198;margin:0 0 6px"><strong>Issued by</strong> {warning.issuer_name ?? '—'}{warning.issuer_designation ? ` — ${warning.issuer_designation}` : ''}</p>
			<p style="font-size:10px;color:#748198;margin:6px 0 0"><strong>Reason</strong></p>
			<p style="font-size:11px;color:#17243b;white-space:pre-wrap">{warning.reason}</p>
			{#if warning.detailed_description}
				<p style="font-size:10px;color:#748198;margin:10px 0 6px"><strong>Detailed description</strong></p>
				<p style="font-size:11px;color:#17243b;white-space:pre-wrap">{warning.detailed_description}</p>
			{/if}
			{#if warning.required_action}
				<p style="font-size:10px;color:#748198;margin:10px 0 6px"><strong>Required action</strong></p>
				<p style="font-size:11px;color:#17243b;white-space:pre-wrap">{warning.required_action}</p>
			{/if}
		</div>
	</div>
</section>

<section class="panel" style="margin-top:16px">
	<div class="panel-header"><div><h2 style="font-size:13px;margin:0">Recipients ({recipients.length})</h2><p style="margin:0;font-size:10px">Each recipient tracks acknowledgement and replies independently.</p></div></div>
	<div class="panel-body">
		<table class="manager-table"><thead><tr><th>Recipient</th><th>Code</th><th>Type</th><th class="table-status">Status</th><th>Viewed</th><th>Acknowledged</th><th>Replied</th><th>Resolved</th></tr></thead><tbody>
			{#each recipients as r (r.id)}
				<tr>
					<td><strong>{r.recipient_name}</strong></td>
					<td style="font-size:10px;color:#748198;font-family:ui-monospace">{r.recipient_code ?? '—'}</td>
					<td style="font-size:10px">{r.recipient_type === 'student' ? 'Student' : 'Faculty'}</td>
					<td><span class="status-pill" class:active={r.status === 'resolved'} class:inactive={r.status === 'pending'}>{r.status}</span></td>
					<td>{r.viewed_at ? formatWarningDateTime(r.viewed_at) : '—'}</td>
					<td>{r.acknowledged_at ? formatWarningDateTime(r.acknowledged_at) : '—'}</td>
					<td>{r.replied_at ? formatWarningDateTime(r.replied_at) : '—'}</td>
					<td>{r.resolved_at ? formatWarningDateTime(r.resolved_at) : '—'}</td>
				</tr>
			{/each}
		</tbody></table>
	</div>
</section>

{#if replies.length}
	<section class="panel" style="margin-top:16px">
		<div class="panel-header"><div><h2 style="font-size:13px;margin:0">Replies ({replies.length})</h2><p style="margin:0;font-size:10px">Recipient explanations and compliance confirmations.</p></div></div>
		<div class="panel-body">
			<div class="audit-list">
				{#each replies as r (r.id)}
					<div class="audit-item">
						<div class="audit-dot"><Mail size={14} /></div>
						<div class="audit-copy">
							<strong>{r.author_role === 'recipient' ? 'Recipient reply' : r.author_role ?? 'HOD'}</strong>
							<p style="font-size:10px;color:#46556b;white-space:pre-wrap;margin:3px 0 0">{r.body}</p>
							{#if r.reply_type}<p style="font-size:9px;color:#748198;margin:2px 0 0">Type: {r.reply_type}</p>{/if}
						</div>
						<time>{formatWarningDateTime(r.created_at)}</time>
					</div>
				{/each}
			</div>
		</div>
	</section>
{/if}

{#if documents.length}
	<section class="panel" style="margin-top:16px">
		<div class="panel-header"><div><h2 style="font-size:13px;margin:0">Supporting documents</h2><p style="margin:0;font-size:10px">Uploaded supporting documents. Download links are time-limited and access-checked.</p></div></div>
		<div class="panel-body">
			<table class="manager-table"><thead><tr><th>File</th><th>MIME type</th><th>Size</th><th>Uploaded</th><th>Download</th></tr></thead><tbody>
				{#each documents as d (d.id)}
					<tr>
						<td>{d.file_name}</td>
						<td style="font-size:10px;color:#748198">{d.mime_type}</td>
						<td style="font-size:10px">{((d.file_size / 1024) | 0)} KB</td>
						<td style="font-size:10px">{formatWarningDateTime(d.created_at)}</td>
						<td><a class="secondary-button" href={docSignedUrl(d.storage_path)} style="font-size:10px;padding:0 8px">Download</a></td>
					</tr>
				{/each}
			</tbody></table>
		</div>
	</section>
{/if}

<section class="panel" style="margin-top:16px">
	<div class="panel-header"><div><h2 style="font-size:13px;margin:0">Warning history</h2><p style="margin:0;font-size:10px">Append-only audit trail. Events cannot be edited or deleted.</p></div></div>
	<div class="panel-body">
		<div class="audit-list">
			{#each events as e (e.id)}
				<div class="audit-item">
					<div class="audit-dot"><Clock size={14} /></div>
					<div class="audit-copy">
						<strong>{e.event_type}</strong>
						{#if e.note}<p style="font-size:10px;color:#46556b;margin:3px 0 0">{e.note}</p>{/if}
						{#if e.old_status || e.new_status}<p style="font-size:9px;color:#748198;margin:2px 0 0">{e.old_status ?? '—'} → {e.new_status ?? '—'}</p>{/if}
					</div>
					<time>{formatWarningDateTime(e.created_at)}</time>
				</div>
			{/each}
		</div>
	</div>
</section>

{#if canManage() && !isClosed()}
	<section class="panel" style="margin-top:16px">
		<div class="panel-header"><div><h2 style="font-size:13px;margin:0">HOD actions</h2><p style="margin:0;font-size:10px">Escalate, resolve, cancel or archive this warning. Remarks are recorded in the audit trail.</p></div></div>
		<div class="panel-body" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px">
			<form method="POST" action="?/escalate" class="form-stack" style="gap:8px">
				<label class="form-field"><span>Escalate reason <b>*</b></span><textarea name="remarks" rows="2" required placeholder="Why is this warning being escalated?"></textarea></label>
				<label class="form-field"><span>Escalate to</span><select name="escalate_to_role"><option value="principal">Principal</option><option value="university_admin">University Admin</option></select></label>
				<button class="primary-button" type="submit"><Share2 size={13} style="margin-right:6px" /> Escalate</button>
			</form>
			<form method="POST" action="?/resolve" class="form-stack" style="gap:8px">
				<label class="form-field"><span>Resolution note <b>*</b></span><textarea name="note" rows="2" required placeholder="How was the warning resolved?"></textarea></label>
				<button class="primary-button" type="submit"><CheckCheck size={13} style="margin-right:6px" /> Resolve warning</button>
			</form>
			<form method="POST" action="?/cancel" class="form-stack" style="gap:8px">
				<label class="form-field"><span>Cancellation reason <b>*</b></span><textarea name="reason" rows="2" required placeholder="Why is this warning being cancelled?"></textarea></label>
				<button class="danger-button" type="submit"><Trash2 size={13} style="margin-right:6px" /> Cancel warning</button>
			</form>
			<form method="POST" action="?/archive" class="form-stack" style="gap:8px">
				<label class="form-field"><span>Archive reason</span><textarea name="reason" rows="2" placeholder="Why is this warning being archived?"></textarea></label>
				<button class="secondary-button" type="submit"><Archive size={13} style="margin-right:6px" /> Archive warning</button>
			</form>
			<form method="POST" action="?/updateDetails" class="form-stack" style="gap:8px">
				<label class="form-field"><span>Title</span><input name="title" value={warning.title} /></label>
				<label class="form-field span-two"><span>Reason</span><textarea name="reason" rows="2">{warning.reason}</textarea></label>
				<button class="secondary-button" type="submit"><Edit3 size={13} style="margin-right:6px" /> Update details</button>
			</form>
		</div>
	</section>
{/if}

<style>
	.table-status { width: 120px; }
</style>