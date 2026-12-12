<script lang="ts">
	let { data, form }: { data: any; form?: { error?: string; success?: string } | null } = $props();
	const view = data.view as string;
	const tabs = [
		{ key: 'all', label: 'All notifications', href: '/notifications' },
		{ key: 'unread', label: 'Unread', href: '/notifications/unread' },
		{ key: 'archived', label: 'Archived', href: '/notifications/archived' }
	];
	const busy = $state(false);
</script>

{#if form?.error}<div class="alert">{form.error}</div>{/if}
{#if form?.success}<div class="alert success">{form.success}</div>{/if}

<header class="page-heading">
	<div>
		<p class="eyebrow">Communication</p>
		<h1>Notification center</h1>
		<p>Your notifications, read receipts and acknowledgements. Opening a notification does not count as acknowledgement.</p>
	</div>
	<div class="head-actions">
		<form method="POST" action="?/markAllRead">
			<button class="secondary-button" type="submit" disabled={busy}>Mark all as read</button>
		</form>
		<form method="POST" action="?/clearExpired">
			<button class="secondary-button" type="submit">Archive expired</button>
		</form>
		<a class="secondary-button" href="/notifications/settings">Settings</a>
		<a class="secondary-button" href="/notifications/dashboard">Dashboard</a>
	</div>
</header>

<nav class="tabs" aria-label="Notification views">
	{#each tabs as t (t.key)}
		<a class:active={view === t.key} href={t.href}>{t.label}</a>
	{/each}
</nav>

<form class="filters" method="GET">
	<label class="search-field">
		<span class="sr-only">Search</span>
		<input name="q" value={data.filters.q ?? ''} placeholder="Search title or message…" />
	</label>
	<label class="filter-field">
		<span>Category</span>
		<select name="category_id">
			<option value="">All categories</option>
			{#each data.categories as c (c.id)}
				<option value={c.id} selected={data.filters.category_id === c.id}>{c.category_name}</option>
			{/each}
		</select>
	</label>
	<label class="filter-field">
		<span>Priority</span>
		<select name="priority">
			<option value="">All priorities</option>
			{#each ['low', 'normal', 'high', 'critical'] as p (p)}
				<option value={p} selected={data.filters.priority === p}>{p}</option>
			{/each}
		</select>
	</label>
	<label class="filter-field"><span>From</span><input type="date" name="from" value={data.filters.from ?? ''} /></label>
	<label class="filter-field"><span>To</span><input type="date" name="to" value={data.filters.to ?? ''} /></label>
	<button class="primary-button small" type="submit">Filter</button>
	<a class="secondary-button small" href="/notifications">Reset</a>
</form>

<section class="panel">
	<div class="table-wrap">
		<table>
			<thead>
				<tr>
					<th></th>
					<th>Notification</th>
					<th>Category</th>
					<th>Priority</th>
					<th>Status</th>
					<th>Received</th>
					<th>Actions</th>
				</tr>
			</thead>
			<tbody>
				{#each data.rows as n (n.id)}
					<tr class:unread={!n.is_read}>
						<td><span class="dot" class:live={!n.is_read} style="--dot: {n.category?.color_code ?? '#2563eb'}"></span></td>
						<td class="title-cell">
							<strong>{n.title}</strong>
							<details>
								<summary>{n.message}</summary>
								<p class="detail-meta">
									Source: {n.source_module ?? '—'}{n.event_code ? ` · ${n.event_code}` : ''}
									{#if n.expires_at}· Expires {new Date(n.expires_at).toLocaleString()}{/if}
								</p>
							</details>
						</td>
						<td>{n.category?.category_name ?? '—'}</td>
						<td><span class="prio {n.priority}">{n.priority}</span></td>
						<td>
							{#if n.acknowledged_at}<span class="status-pill active">Acknowledged</span>
							{:else if n.requires_acknowledgement}<span class="status-pill inactive">Ack pending</span>
							{:else if n.is_read}<span class="status-pill active">Read</span>
							{:else}<span class="status-pill">Unread</span>{/if}
						</td>
						<td>{new Date(n.created_at).toLocaleString()}</td>
						<td>
							<div class="row-actions">
								{#if n.action_url}<a class="secondary-button small" href={n.action_url}>Open</a>{/if}
								{#if !n.is_read}
									<form method="POST" action="?/markRead">
										<input type="hidden" name="id" value={n.id} />
										<button class="secondary-button small" type="submit">Mark read</button>
									</form>
								{/if}
								{#if n.requires_acknowledgement && !n.acknowledged_at}
									<form method="POST" action="?/acknowledge">
										<input type="hidden" name="id" value={n.id} />
										<button class="primary-button small" type="submit">Acknowledge</button>
									</form>
								{/if}
								{#if !n.archived_at}
									<form method="POST" action="?/archive">
										<input type="hidden" name="id" value={n.id} />
										<button class="secondary-button small" type="submit">Archive</button>
									</form>
								{/if}
							</div>
						</td>
					</tr>
				{:else}
					<tr><td colspan="7"><div class="empty-state"><strong>No notifications</strong><span>Nothing matches this view.</span></div></td></tr>
				{/each}
			</tbody>
		</table>
	</div>
	{#if data.total > data.limit}
		<nav class="pager" aria-label="Pagination">
			{#if data.page > 1}
				<a class="secondary-button small" href="?page={data.page - 1}&q={data.filters.q}&category_id={data.filters.category_id}&priority={data.filters.priority}&from={data.filters.from}&to={data.filters.to}">‹ Previous</a>
			{/if}
			<span>Page {data.page} · {data.total} total</span>
			{#if data.page * data.limit < data.total}
				<a class="secondary-button small" href="?page={data.page + 1}&q={data.filters.q}&category_id={data.filters.category_id}&priority={data.filters.priority}&from={data.filters.from}&to={data.filters.to}">Next ›</a>
			{/if}
		</nav>
	{/if}
</section>

<style>
	.head-actions {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
	}
	.head-actions form {
		margin: 0;
	}
	.tabs {
		display: flex;
		gap: 6px;
		margin-bottom: 14px;
		flex-wrap: wrap;
	}
	.tabs a {
		padding: 7px 13px;
		border-radius: 8px;
		background: #edf2f8;
		color: #42526a;
		font-size: 11px;
		font-weight: 700;
		text-decoration: none;
	}
	.tabs a.active {
		background: var(--navy);
		color: #fff;
	}
	.filters {
		display: flex;
		gap: 10px;
		flex-wrap: wrap;
		align-items: end;
		margin-bottom: 14px;
	}
	.filters .search-field {
		flex: 1 1 220px;
	}
	.small {
		padding: 6px 11px;
		font-size: 11px;
	}
	tr.unread td {
		background: #f7fbff;
	}
	.dot {
		display: inline-block;
		width: 9px;
		height: 9px;
		border-radius: 50%;
		background: var(--dot, #2563eb);
		opacity: 0.35;
	}
	.dot.live {
		opacity: 1;
	}
	.title-cell {
		white-space: normal;
		min-width: 260px;
	}
	.title-cell strong {
		color: #25364e;
	}
	.title-cell summary {
		color: #68798f;
		font-size: 11px;
		cursor: pointer;
		overflow-wrap: anywhere;
	}
	.detail-meta {
		margin: 6px 0 0;
		font-size: 9px;
		color: #9aa4b2;
	}
	.prio {
		font-size: 9px;
		font-weight: 800;
		text-transform: uppercase;
		padding: 2px 7px;
		border-radius: 6px;
		background: #edf2f8;
		color: #42526a;
	}
	.prio.high {
		background: #fef3c7;
		color: #92400e;
	}
	.prio.critical {
		background: #fde8e8;
		color: #991b1b;
	}
	.row-actions {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
	}
	.row-actions form {
		margin: 0;
	}
	.pager {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 12px 14px;
		font-size: 11px;
		color: #68798f;
	}
	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
	}
</style>
