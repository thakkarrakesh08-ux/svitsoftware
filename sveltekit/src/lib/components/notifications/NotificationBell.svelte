<script lang="ts">
	import { Bell, CheckCheck, Mail } from '@lucide/svelte';
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';

	let open = $state(false);
	let unreadCount = $state(0);
	let messageUnreadCount = $state(0);
	let latest: any[] = $state([]);
	let timer: ReturnType<typeof setInterval> | undefined;

	async function refresh() {
		try {
			const res = await fetch('/api/notifications/bell');
			if (!res.ok) return;
			const data = await res.json();
			unreadCount = data.unreadCount ?? 0;
			messageUnreadCount = data.messageUnreadCount ?? 0;
			latest = data.latest ?? [];
		} catch {
			// transient network errors are ignored; next poll retries
		}
	}

	onMount(() => {
		refresh();
		timer = setInterval(refresh, 60000);
		return () => {
			if (timer) clearInterval(timer);
		};
	});

	async function openNotification(item: any) {
		open = false;
		try {
			await fetch('/api/notifications/action', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ action: 'markRead', id: item.id })
			});
		} catch {
			// navigation still proceeds; read state resyncs on next load
		}
		await goto(item.action_url || '/notifications');
		refresh();
	}
</script>

<div class="bell-wrap">
	<button
		class="icon-button bell-button"
		type="button"
		aria-label="Notifications"
		onclick={() => {
			open = !open;
			if (open) refresh();
		}}
	>
		<Bell size={18} />
		{#if unreadCount > 0}<span class="badge">{unreadCount > 99 ? '99+' : unreadCount}</span>{/if}
	</button>
	<a class="icon-button bell-button" href="/messages" aria-label="Messages" title="Messages">
		<Mail size={18} />
		{#if messageUnreadCount > 0}<span class="badge msg">{messageUnreadCount > 99 ? '99+' : messageUnreadCount}</span>{/if}
	</a>

	{#if open}
		<button class="bell-scrim" aria-label="Close notifications" onclick={() => (open = false)}></button>
		<section class="bell-panel" aria-label="Latest notifications">
			<header>
				<strong>Notifications</strong>
				<a href="/notifications" onclick={() => (open = false)}>View all</a>
			</header>
			{#if latest.length === 0}
				<p class="bell-empty">No notifications yet.</p>
			{:else}
				<ul>
					{#each latest as item (item.id)}
						<li>
							<button type="button" class="bell-item" onclick={() => openNotification(item)}>
								<span
									class="dot"
									style="--dot: {item.category?.color_code ?? '#2563eb'}"
									class:unread={!item.is_read}
								></span>
								<span class="bell-text">
									<strong>{item.title}</strong>
									<small>{item.message}</small>
									<time>{new Date(item.created_at).toLocaleString()}</time>
								</span>
								{#if item.priority === 'critical'}<span class="prio critical">Critical</span>{/if}
								{#if item.requires_acknowledgement && !item.acknowledged_at}
									<span class="prio ack">Ack needed</span>
								{/if}
							</button>
						</li>
					{/each}
				</ul>
			{/if}
			<footer>
				<a href="/messages"><Mail size={13} /> Messages{#if messageUnreadCount > 0} ({messageUnreadCount} unread){/if}</a>
				<a href="/notifications"><CheckCheck size={13} /> Notification center</a>
				<a href="/notifications/settings">Settings</a>
			</footer>
		</section>
	{/if}
</div>

<style>
	.bell-wrap {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.bell-button {
		position: relative;
		display: grid;
		place-items: center;
		width: 36px;
		height: 36px;
		border-radius: 9px;
		color: #42526a;
		background: transparent;
		border: 1px solid transparent;
		cursor: pointer;
		text-decoration: none;
	}
	.bell-button:hover {
		background: #edf2f8;
	}
	.badge {
		position: absolute;
		top: 2px;
		right: 2px;
		min-width: 16px;
		height: 16px;
		padding: 0 4px;
		border-radius: 8px;
		background: #c2410c;
		color: #fff;
		font-size: 9px;
		font-weight: 800;
		display: grid;
		place-items: center;
	}
	.badge.msg {
		background: #2563eb;
	}
	.bell-scrim {
		position: fixed;
		inset: 0;
		background: transparent;
		border: 0;
		z-index: 40;
		cursor: default;
	}
	.bell-panel {
		position: absolute;
		top: calc(100% + 10px);
		right: 0;
		width: min(380px, 92vw);
		max-height: 70vh;
		overflow: auto;
		background: #fff;
		border: 1px solid var(--line);
		border-radius: 12px;
		box-shadow: 0 18px 50px rgba(20, 43, 74, 0.22);
		z-index: 50;
	}
	.bell-panel header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 12px 14px;
		border-bottom: 1px solid #edf0f5;
		font-size: 13px;
	}
	.bell-panel header a {
		font-size: 11px;
		font-weight: 700;
		color: #315e8d;
		text-decoration: none;
	}
	.bell-panel ul {
		list-style: none;
		margin: 0;
		padding: 6px;
	}
	.bell-item {
		display: flex;
		gap: 9px;
		align-items: flex-start;
		width: 100%;
		text-align: left;
		background: none;
		border: 0;
		border-radius: 9px;
		padding: 9px;
		cursor: pointer;
	}
	.bell-item:hover {
		background: #f3f7fb;
	}
	.dot {
		flex: none;
		width: 9px;
		height: 9px;
		margin-top: 4px;
		border-radius: 50%;
		background: var(--dot, #2563eb);
		opacity: 0.35;
	}
	.dot.unread {
		opacity: 1;
	}
	.bell-text {
		flex: 1;
		min-width: 0;
	}
	.bell-text strong {
		display: block;
		font-size: 11px;
		color: #25364e;
	}
	.bell-text small {
		display: block;
		font-size: 10px;
		color: #68798f;
		line-height: 1.45;
		overflow-wrap: anywhere;
	}
	.bell-text time {
		font-size: 9px;
		color: #9aa4b2;
	}
	.prio {
		flex: none;
		font-size: 8px;
		font-weight: 800;
		text-transform: uppercase;
		padding: 2px 6px;
		border-radius: 6px;
	}
	.prio.critical {
		background: #fde8e8;
		color: #991b1b;
	}
	.prio.ack {
		background: #fef3c7;
		color: #92400e;
	}
	.bell-empty {
		padding: 18px;
		text-align: center;
		color: #7d899a;
		font-size: 11px;
	}
	.bell-panel footer {
		display: flex;
		gap: 14px;
		padding: 10px 14px;
		border-top: 1px solid #edf0f5;
		font-size: 11px;
	}
	.bell-panel footer a {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		color: #315e8d;
		font-weight: 700;
		text-decoration: none;
	}
</style>
