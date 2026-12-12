<script lang="ts">
	import { MailPlus } from '@lucide/svelte';
	let { data }: { data: any } = $props();
</script>

<header class="page-heading">
	<div>
		<p class="eyebrow">Communication</p>
		<h1>Messages</h1>
		<p>Authorized internal conversations only — hierarchy and scope rules apply.</p>
	</div>
	<a class="primary-button" href="/messages/new"><MailPlus size={15} /> New conversation</a>
</header>

<section class="panel">
	{#if data.rows.length === 0}
		<div class="empty-state">
			<strong>No conversations yet</strong>
			<span>Start a conversation with your HOD, Principal or University Admin as permitted.</span>
		</div>
	{:else}
		<ul class="conv-list">
			{#each data.rows as r (r.conversation_id)}
				{@const conv = r.conversation}
				<li>
					<a class="conv-row" href={`/messages/${r.conversation_id}`}>
						<span class="conv-main">
							<strong>
								{conv?.conversation_title || (conv?.conversation_type === 'group' ? 'Group conversation' : 'Direct conversation')}
							</strong>
							<small>
								{r.last_message
									? `${r.last_message.sender_id === data.myUserId ? 'You: ' : ''}${r.last_message.message_body}`
									: 'No messages yet'}
							</small>
						</span>
						<span class="conv-side">
							{#if r.last_message}<time>{new Date(r.last_message.sent_at).toLocaleString()}</time>{/if}
							<small>{r.member_count} members</small>
							{#if r.unread_count > 0}<span class="unread-badge">{r.unread_count}</span>{/if}
						</span>
					</a>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.conv-list {
		list-style: none;
		margin: 0;
		padding: 6px;
	}
	.conv-row {
		display: flex;
		justify-content: space-between;
		gap: 14px;
		padding: 11px 12px;
		border-radius: 10px;
		text-decoration: none;
		color: inherit;
	}
	.conv-row:hover {
		background: #f3f7fb;
	}
	.conv-main strong,
	.conv-main small {
		display: block;
	}
	.conv-main strong {
		font-size: 12px;
		color: #25364e;
	}
	.conv-main small {
		color: #68798f;
		font-size: 11px;
		overflow-wrap: anywhere;
	}
	.conv-side {
		display: grid;
		justify-items: end;
		gap: 2px;
		flex: none;
	}
	.conv-side time,
	.conv-side small {
		font-size: 9px;
		color: #9aa4b2;
	}
	.unread-badge {
		background: #2563eb;
		color: #fff;
		font-size: 9px;
		font-weight: 800;
		border-radius: 9px;
		min-width: 18px;
		height: 18px;
		display: grid;
		place-items: center;
		padding: 0 5px;
	}
</style>
