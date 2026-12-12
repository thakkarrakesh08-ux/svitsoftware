<script lang="ts">
	let { data, form }: { data: any; form?: { error?: string; success?: string } | null } = $props();
	const a = data.announcement;
	const basePath = data.basePath;
</script>

{#if form?.error}<div class="alert">{form.error}</div>{/if}
{#if form?.success}<div class="alert success">{form.success}</div>{/if}

<header class="page-heading">
	<div>
		<p class="eyebrow">Announcement</p>
		<h1>{a.announcement_title}</h1>
		<p>
			<span class="status-pill {a.status === 'published' ? 'active' : 'inactive'}">{a.status.replaceAll('_', ' ')}</span>
			· {a.priority} priority · {a.visibility}
			{#if a.category}· {a.category.category_name}{/if}
		</p>
	</div>
	<a class="secondary-button" href={basePath}>Back to list</a>
</header>

<div class="detail-grid">
	<section class="panel">
		<div class="panel-body">
			<p class="body-text">{a.announcement_body}</p>
			<dl class="meta">
				<div><dt>Publish at</dt><dd>{a.publish_at ? new Date(a.publish_at).toLocaleString() : '—'}</dd></div>
				<div><dt>Published</dt><dd>{a.published_at ? new Date(a.published_at).toLocaleString() : '—'}</dd></div>
				<div><dt>Expires</dt><dd>{a.expires_at ? new Date(a.expires_at).toLocaleString() : 'No expiry'}</dd></div>
				<div><dt>Acknowledgement</dt><dd>{a.requires_acknowledgement ? 'Required' : 'Not required'}</dd></div>
				{#if a.approved_at}<div><dt>Approved</dt><dd>{new Date(a.approved_at).toLocaleString()}</dd></div>{/if}
				{#if data.myRecipient}
					<div><dt>Your receipt</dt><dd>
						{data.myRecipient.delivery_status}
						{#if data.myRecipient.acknowledged_at}· acknowledged {new Date(data.myRecipient.acknowledged_at).toLocaleString()}{/if}
					</dd></div>
				{/if}
			</dl>

			{#if data.attachments.length}
				<h3>Attachments</h3>
				<ul class="files">
					{#each data.attachments as f (f.id)}
						<li>
							{#if f.signed_url}<a href={f.signed_url} target="_blank" rel="noreferrer">{f.file_name}</a>
							{:else}<span>{f.file_name} (link unavailable)</span>{/if}
							<small>{f.mime_type ?? ''} {f.file_size ? `· ${(f.file_size / 1024).toFixed(1)} KB` : ''}</small>
						</li>
					{/each}
				</ul>
			{/if}

			{#if a.status === 'published' && data.myRecipient && a.requires_acknowledgement && !data.myRecipient.acknowledged_at}
				<form method="POST" action="?/acknowledge" class="ack-form">
					<button class="primary-button" type="submit">I acknowledge this announcement</button>
					<span>Acknowledgement is recorded separately from reading.</span>
				</form>
			{/if}
		</div>
	</section>

	<div class="right-column">
		{#if data.canManage}
			<section class="panel">
				<div class="panel-header"><div><h2>Workflow</h2><p>Creator / approver actions for this announcement.</p></div></div>
				<div class="panel-body workflow">
					{#if a.status === 'draft'}
						<form method="POST" action="?/transition"><input type="hidden" name="announcement_action" value="submit" /><button class="secondary-button" type="submit">Submit for approval</button></form>
						<form method="POST" action="?/transition"><input type="hidden" name="announcement_action" value="publish" /><button class="primary-button" type="submit">Publish now</button></form>
						{#if a.publish_at}<form method="POST" action="?/transition"><input type="hidden" name="announcement_action" value="schedule" /><button class="secondary-button" type="submit">Schedule</button></form>{/if}
					{/if}
					{#if a.status === 'pending_approval'}
						<form method="POST" action="?/transition"><input type="hidden" name="announcement_action" value="approve" /><button class="primary-button" type="submit">Approve</button></form>
						<form method="POST" action="?/transition"><input type="hidden" name="announcement_action" value="reject" /><button class="secondary-button" type="submit">Return to draft</button></form>
					{/if}
					{#if a.status === 'approved' || a.status === 'scheduled'}
						<form method="POST" action="?/transition"><input type="hidden" name="announcement_action" value="publish" /><button class="primary-button" type="submit">Publish now</button></form>
					{/if}
					{#if a.status !== 'published' && a.status !== 'cancelled'}
						<form method="POST" action="?/transition"><input type="hidden" name="announcement_action" value="cancel" /><button class="secondary-button danger" type="submit">Cancel announcement</button></form>
					{/if}
					{#if a.status === 'published'}
						<p class="empty-note">This announcement is published. Delivery and acknowledgement progress is shown below.</p>
					{/if}
				</div>
			</section>
		{/if}

		{#if data.recipients.length}
			<section class="panel">
				<div class="panel-header"><div><h2>Recipients</h2><p>Delivery status per recipient.</p></div></div>
				<div class="panel-body">
					<div class="summary-counts">
						{#each Object.entries(data.recipientSummary) as [k, v] (k)}
							<span class="count-chip">{k.replaceAll('_', ' ')}: <strong>{v}</strong></span>
						{/each}
					</div>
					<div class="table-wrap">
						<table>
							<thead><tr><th>Recipient</th><th>Status</th><th>Acknowledged</th></tr></thead>
							<tbody>
								{#each data.recipients as r (r.user_id)}
									<tr>
										<td>{r.profile?.full_name ?? r.user_id.slice(0, 8)}</td>
										<td>{r.delivery_status}</td>
										<td>{r.acknowledged_at ? new Date(r.acknowledged_at).toLocaleString() : '—'}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				</div>
			</section>
		{/if}
	</div>
</div>

<style>
	.detail-grid {
		display: grid;
		grid-template-columns: minmax(0, 1.7fr) minmax(280px, 1fr);
		gap: 16px;
		align-items: start;
	}
	@media (max-width: 950px) {
		.detail-grid {
			grid-template-columns: 1fr;
		}
	}
	.body-text {
		white-space: pre-wrap;
		line-height: 1.65;
		color: #34445b;
		font-size: 13px;
		overflow-wrap: anywhere;
	}
	.meta {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
		gap: 10px;
		margin: 18px 0;
		padding-top: 14px;
		border-top: 1px solid #edf0f5;
	}
	.meta dt {
		font-size: 9px;
		font-weight: 800;
		text-transform: uppercase;
		color: #8490a2;
	}
	.meta dd {
		margin: 3px 0 0;
		font-size: 11px;
		color: #34445b;
	}
	.files {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 6px;
	}
	.files li {
		display: flex;
		justify-content: space-between;
		gap: 10px;
		font-size: 11px;
	}
	.files small {
		color: #8490a2;
	}
	.ack-form {
		display: flex;
		align-items: center;
		gap: 10px;
		margin-top: 18px;
		padding-top: 14px;
		border-top: 1px solid #edf0f5;
		font-size: 10px;
		color: #8490a2;
	}
	.workflow {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	.workflow form {
		margin: 0;
	}
	.danger {
		color: #b24b54;
	}
	.summary-counts {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-bottom: 10px;
	}
	.count-chip {
		background: #edf2f8;
		border-radius: 12px;
		padding: 3px 10px;
		font-size: 10px;
		color: #42526a;
		text-transform: capitalize;
	}
	.empty-note {
		color: #7d899a;
		font-size: 11px;
	}
</style>
