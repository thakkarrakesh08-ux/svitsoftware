<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { createClient } from '@supabase/supabase-js';
	import { FileText, CheckCheck, Mail, Clock, AlertTriangle, Download, Trash2 } from '@lucide/svelte';
	import type { PageData } from './$types';
	import { formatWarningDateTime, warningStatusLabel } from '../../../../../lib/shared/warnings-utils';

	let { data, form }: { data: PageData; form?: { error?: string } } = $props();
	const { warning, myRecipient, replies, documents, events } = data;

	const supabaseBrowser = createClient(import.meta.env.PUBLIC_SUPABASE_URL, import.meta.env.PUBLIC_SUPABASE_ANON_KEY);

	let successMessage = $derived(page.url.searchParams.get('success'));
	let uploading = $state(false);
	let uploads: { name: string; mime: string; path: string; status: 'pending' | 'done' | 'error' }[] = $state([]);

	async function handleFile(file: File) {
		if (!myRecipient) return;
		const ext = file.name.split('.').pop() ?? 'bin';
		const path = `warnings/${warning.id}/replies/${myRecipient.id}/${crypto.randomUUID()}.${ext}`;
		uploads = [...uploads, { name: file.name, mime: file.type, path, status: 'pending' }];
		uploading = true;
		const { error } = await supabaseBrowser.storage.from('warning-documents').upload(path, file, { cacheControl: '3600', upsert: false });
		if (error) {
			uploads = uploads.map((u) => u.path === path ? { ...u, status: 'error' } : u);
		} else {
			uploads = uploads.map((u) => u.path === path ? { ...u, status: 'done' } : u);
		}
		uploading = false;
	}

	function documentsJson() {
		return JSON.stringify(uploads.filter((u) => u.status === 'done').map((u) => ({ storage_path: u.path, file_name: u.name, mime_type: u.mime, file_size: 0 })));
	}

	function canAcknowledge() {
		return myRecipient && !myRecipient.acknowledged_at && ['issued', 'viewed', 'acknowledged'].includes(warning.status);
	}
</script>

<svelte:head>
	<title>Warning {warning.warning_number} | SVIT CAMPUS360</title>
</svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">MY WARNINGS</p>
		<h1>Warning {warning.warning_number}</h1>
		<p>{warning.category} · {warning.severity}</p>
	</div>
	<a class="secondary-button" href="/student/warnings"><FileText size={14} style="margin-right:6px" /> Back to my warnings</a>
</section>

{#if successMessage}<div class="success success-banner" role="status">{successMessage}</div>{/if}
{#if form?.error}<div class="alert error-banner" role="alert">{form.error}</div>{/if}

<section class="panel">
	<div class="panel-body">
		<p style="font-size:10px;color:#748198;margin:0 0 4px">Warning number</p>
		<div style="font-size:15px;font-weight:800;letter-spacing:.04em;font-family:ui-monospace">{warning.warning_number ?? '—'}</div>
		<p style="font-size:10px;color:#748198;margin:10px 0 4px">Status</p>
		<span class="status-pill" class:active={myRecipient?.status === 'resolved'} class:inactive={myRecipient?.status === 'pending'}>{warningStatusLabel(myRecipient?.status ?? warning.status)}</span>
		<p style="font-size:10px;color:#748198;margin:10px 0 4px">Issued by</p>
		<div style="font-size:12px">{warning.issuer_name ?? '—'}{warning.issuer_designation ? ` — ${warning.issuer_designation}` : ''}</div>
		<p style="font-size:10px;color:#748198;margin:10px 0 4px">Reason</p>
		<p style="font-size:11px;color:#17243b;white-space:pre-wrap">{warning.reason}</p>
		{#if warning.detailed_description}
			<p style="font-size:10px;color:#748198;margin:10px 0 4px">Detailed description</p>
			<p style="font-size:11px;color:#17243b;white-space:pre-wrap">{warning.detailed_description}</p>
		{/if}
		{#if warning.required_action}
			<p style="font-size:10px;color:#748198;margin:10px 0 4px">Required action</p>
			<p style="font-size:11px;color:#17243b;white-space:pre-wrap">{warning.required_action}</p>
		{/if}
		<p style="font-size:10px;color:#748198;margin:10px 0 4px">Response due by</p>
		<div style="font-size:12px">{warning.respond_by ? formatWarningDateTime(warning.respond_by) : '—'}</div>
		<p style="font-size:10px;color:#748198;margin:10px 0 4px">Your status</p>
		<div style="font-size:12px">{myRecipient?.status ?? 'pending'}</div>
		<p style="font-size:10px;color:#748198;margin:10px 0 0">Viewing this warning does not count as acknowledgement. Use the button below to acknowledge.</p>
	</div>
</section>

{#if myRecipient && canAcknowledge()}
	<section class="panel">
		<div class="panel-body">
			<form method="POST" action="?/acknowledge" use:enhance>
				<input type="hidden" name="recipient_id" value={myRecipient.id} />
				<label class="form-field"><span>Acknowledgement note</span><textarea name="note" rows="2" placeholder="Optional acknowledgement note."></textarea></label>
				<button class="primary-button" type="submit"><CheckCheck size={14} style="margin-right:6px" /> Acknowledge warning</button>
			</form>
		</div>
	</section>
{:else if myRecipient}
	<div class="success success-banner" style="margin-top:16px" role="status">You have already acknowledged this warning.</div>
{/if}

<section class="panel" style="margin-top:16px">
	<div class="panel-header"><div><h2 style="font-size:13px;margin:0">Your reply</h2><p style="margin:0;font-size:10px">Submit an explanation, compliance confirmation or appeal. You may submit multiple replies over time.</p></div></div>
	<div class="panel-body">
		<form method="POST" action="?/reply" use:enhance>
			<input type="hidden" name="recipient_id" value={myRecipient.id} />
			<div class="form-stack" style="gap:10px">
				<label class="form-field"><span>Reply type</span>
					<select name="reply_type">
						<option value="explanation">Explanation</option>
						<option value="compliance_confirmation">Compliance confirmation</option>
						<option value="appeal">Appeal</option>
						<option value="additional_information">Additional information</option>
						<option value="other">Other</option>
					</select>
				</label>
				<label class="form-field span-two"><span>Message <b>*</b></span><textarea name="body" rows="4" required placeholder="Write your explanation or reply here."></textarea></label>
				<label class="form-field span-two"><span>Supporting documents</span>
					<input type="file" multiple onchange={(e) => {
						const input = e.target as HTMLInputElement | null;
						const files = input ? Array.from(input.files ?? []) : [];
						for (const f of files) handleFile(f);
					}} />
					{#if uploads.length}
						<ul style="font-size:10px;color:#46556b;margin:4px 0 0;padding-left:14px">
							{#each uploads as u (u.path)}
								<li>{u.name} · <span style="color:{u.status === 'done' ? '#19846c' : u.status === 'error' ? '#c14955' : '#b7791f'}">{u.status === 'done' ? 'Uploaded' : u.status === 'error' ? 'Upload failed' : 'Uploading…'}</span></li>
							{/each}
						</ul>
					{/if}
					<input type="hidden" name="documents_json" value={documentsJson()} />
					<p class="form-hint">Allowed: PDF, JPG, JPEG, PNG (max 10 MB).</p>
				</label>
			</div>
			<div class="form-actions">
				<button class="primary-button" type="submit" disabled={uploading}>{uploading ? 'Uploading…' : 'Submit reply'}<Mail size={14} style="margin-left:6px" /></button>
			</div>
		</form>
	</div>
</section>

{#if replies.length}
	<section class="panel" style="margin-top:16px">
		<div class="panel-header"><div><h2 style="font-size:13px;margin:0">Reply history</h2><p style="margin:0;font-size:10px">Your previous replies and HOD responses.</p></div></div>
		<div class="panel-body">
			<div class="audit-list">
				{#each replies as r (r.id)}
					<div class="audit-item">
						<div class="audit-dot">{#if r.author_role === 'recipient'}<Mail size={14} />{:else}<CheckCheck size={14} />{/if}</div>
						<div class="audit-copy">
							<strong>{r.author_role === 'recipient' ? 'You' : 'HOD'}</strong>
							<p style="font-size:10px;color:#46556b;white-space:pre-wrap;margin:3px 0 0">{r.body}</p>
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
		<div class="panel-header"><div><h2 style="font-size:13px;margin:0">Supporting documents</h2><p style="margin:0;font-size:10px">Download your uploaded documents. Links are generated per request and access-checked.</p></div></div>
		<div class="panel-body">
			<table class="manager-table"><thead><tr><th>File</th><th>MIME type</th><th>Size</th><th>Uploaded</th><th>Download</th></tr></thead><tbody>
				{#each documents as d (d.id)}
					<tr>
						<td>{d.file_name}</td>
						<td style="font-size:10px;color:#748198">{d.mime_type}</td>
						<td style="font-size:10px">{((d.file_size / 1024) | 0)} KB</td>
						<td style="font-size:10px">{formatWarningDateTime(d.created_at)}</td>
						<td><a class="secondary-button" href={`/api/warnings/documents/signed?storage_path=${encodeURIComponent(d.storage_path)}`} style="font-size:10px;padding:0 8px"><Download size={13} style="margin-right:5px" /> Download</a></td>
					</tr>
				{/each}
			</tbody></table>
		</div>
	</section>
{/if}

<section class="panel" style="margin-top:16px">
	<div class="panel-header"><div><h2 style="font-size:13px;margin:0">Warning history</h2><p style="margin:0;font-size:10px">Events recorded for this warning (issuance, acknowledgement, replies, HOD actions).</p></div></div>
	<div class="panel-body">
		<div class="audit-list">
			{#each events as e (e.id)}
				<div class="audit-item">
					<div class="audit-dot"><Clock size={14} /></div>
					<div class="audit-copy">
						<strong>{e.event_type}</strong>
						{#if e.note}<p style="font-size:10px;color:#46556b;margin:3px 0 0">{e.note}</p>{/if}
					</div>
					<time>{formatWarningDateTime(e.created_at)}</time>
				</div>
			{/each}
		</div>
	</div>
</section>