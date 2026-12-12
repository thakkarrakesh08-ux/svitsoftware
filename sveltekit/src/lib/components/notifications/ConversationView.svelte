<script lang="ts">
	let { data, form }: { data: any; form?: { error?: string; success?: string } | null } = $props();
	const conv = data.conversation;
	let replyTo = $state<string | null>(null);
	let replyLabel = $state('');

	function nameFor(userId: string): string {
		const m = (data.members ?? []).find((x: any) => x.user_id === userId);
		return m?.profile?.full_name ?? 'Member';
	}
	function setReply(id: string, body: string) {
		replyTo = replyTo === id ? null : id;
		replyLabel = body.slice(0, 80);
	}
</script>

{#if form?.error}<div class="alert">{form.error}</div>{/if}
{#if form?.success}<div class="alert success">{form.success}</div>{/if}

<header class="page-heading">
	<div>
		<p class="eyebrow">Messages</p>
		<h1>{conv?.conversation_title || (conv?.conversation_type === 'group' ? 'Group conversation' : 'Conversation')}</h1>
		<p>Members: {(data.members ?? []).map((m: any) => m.profile?.full_name ?? 'Member').join(', ')}</p>
	</div>
	<div class="head-actions">
		<a class="secondary-button" href="/messages">All conversations</a>
		<form method="POST" action="?/archive" onsubmit={(e) => { if (!confirm('Archive this conversation? You will no longer see it in your list.')) e.preventDefault(); }}>
			<button class="secondary-button" type="submit">Archive</button>
		</form>
	</div>
</header>

<section class="panel thread-panel">
	<div class="thread">
		{#each data.messages as m (m.id)}
			{@const mine = m.sender_id === data.myUserId}
			{@const atts = (data.attachments ?? []).filter((a: any) => a.message_id === m.id)}
			<div class="msg-row" class:mine>
				<div class="bubble" class:mine>
					<div class="msg-head"><strong>{mine ? 'You' : nameFor(m.sender_id)}</strong><time>{new Date(m.sent_at).toLocaleString()}</time></div>
					<p>{m.message_body}</p>
					{#each atts as a (a.id)}
						<p class="att-line">
							{#if a.signed_url}<a href={a.signed_url} target="_blank" rel="noreferrer">📎 {a.file_name}</a>{:else}<span>📎 {a.file_name}</span>{/if}
						</p>
					{/each}
					<button type="button" class="reply-link" onclick={() => setReply(m.id, m.message_body)}>Reply</button>
				</div>
			</div>
		{:else}
			<div class="empty-state"><strong>No messages yet</strong><span>Send the first message below.</span></div>
		{/each}
	</div>

	{#if data.page > 1}
		<nav class="pager">
			<a class="secondary-button small" href="?page={data.page - 1}">‹ Newer messages</a>
		</nav>
	{:else if data.total > data.limit}
		<nav class="pager">
			<a class="secondary-button small" href="?page={data.page + 1}">‹ Older messages</a>
		</nav>
	{/if}

	<form method="POST" action="?/send" class="compose" enctype="multipart/form-data">
		<input type="hidden" name="message_action" value="send" />
		{#if replyTo}<input type="hidden" name="parent_message_id" value={replyTo} />{/if}
		{#if replyTo}<div class="reply-banner">Replying to: {replyLabel} <button type="button" onclick={() => { replyTo = null; }}>×</button></div>{/if}
		<label class="sr-only" for="msg-body">Message</label>
		<textarea id="msg-body" name="body" rows="3" maxlength="4000" placeholder="Write a message…"></textarea>
		<div class="compose-row">
			<label class="file-label">Attach <input type="file" name="attachment" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.txt,.csv,.zip" /></label>
			<button class="primary-button" type="submit">Send</button>
		</div>
	</form>
</section>

<style>
	.head-actions {
		display: flex;
		gap: 8px;
	}
	.head-actions form {
		margin: 0;
	}
	.thread-panel {
		overflow: hidden;
	}
	.thread {
		display: grid;
		gap: 8px;
		padding: 16px;
		max-height: 58vh;
		overflow-y: auto;
	}
	.msg-row {
		display: flex;
	}
	.msg-row.mine {
		justify-content: flex-end;
	}
	.bubble {
		max-width: 72%;
		background: #f3f7fb;
		border: 1px solid #e6edf5;
		border-radius: 12px;
		padding: 9px 12px;
	}
	.bubble.mine {
		background: #e8f0fa;
		border-color: #c8daee;
	}
	.msg-head {
		display: flex;
		gap: 10px;
		align-items: baseline;
	}
	.msg-head strong {
		font-size: 10px;
		color: #25364e;
	}
	.msg-head time {
		font-size: 8px;
		color: #9aa4b2;
	}
	.bubble p {
		margin: 4px 0;
		font-size: 12px;
		color: #34445b;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.att-line a {
		font-weight: 700;
		color: #315e8d;
	}
	.reply-link {
		border: 0;
		background: none;
		color: #315e8d;
		font-size: 10px;
		font-weight: 700;
		cursor: pointer;
		padding: 0;
	}
	.compose {
		border-top: 1px solid #edf0f5;
		padding: 14px 16px;
		display: grid;
		gap: 9px;
	}
	.compose textarea {
		width: 100%;
		border: 1px solid var(--line);
		border-radius: 9px;
		padding: 10px;
		font: inherit;
		font-size: 12px;
		resize: vertical;
	}
	.reply-banner {
		display: flex;
		justify-content: space-between;
		background: #f5f7fa;
		border-radius: 8px;
		padding: 7px 10px;
		font-size: 10px;
		color: #68798f;
	}
	.reply-banner button {
		border: 0;
		background: none;
		font-weight: 800;
		cursor: pointer;
	}
	.compose-row {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 10px;
	}
	.file-label {
		font-size: 11px;
		font-weight: 700;
		color: #42526a;
	}
	.pager {
		padding: 10px 16px;
		border-top: 1px solid #edf0f5;
	}
	.small {
		padding: 6px 11px;
		font-size: 11px;
	}
	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
	}
</style>
