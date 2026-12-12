<script lang="ts">
	let { data, form }: { data: any; form?: { error?: string; success?: string } | null } = $props();
	const basePath = data.basePath;
</script>

{#if form?.error}<div class="alert">{form.error}</div>{/if}
{#if form?.success}<div class="alert success">{form.success}</div>{/if}

<header class="page-heading">
	<div>
		<p class="eyebrow">Communication</p>
		<h1>Announcements &amp; circulars</h1>
		<p>Official notices for your authorized scope. Drafts, approvals, scheduling and acknowledgement tracking included.</p>
	</div>
	{#if data.canCreate}
		<a class="primary-button" href="{basePath}/new">New announcement</a>
	{/if}
</header>

<form class="filters" method="GET">
	<label class="search-field">
		<span class="sr-only">Search</span>
		<input name="q" value={data.filters.q ?? ''} placeholder="Search announcements…" />
	</label>
	<label class="filter-field">
		<span>Status</span>
		<select name="status">
			<option value="">All statuses</option>
			{#each ['draft', 'pending_approval', 'approved', 'scheduled', 'published', 'cancelled'] as s (s)}
				<option value={s} selected={data.filters.status === s}>{s.replaceAll('_', ' ')}</option>
			{/each}
		</select>
	</label>
	<button class="primary-button small" type="submit">Filter</button>
</form>

<section class="panel">
	<div class="table-wrap">
		<table>
			<thead>
				<tr><th>Announcement</th><th>Category</th><th>Priority</th><th>Status</th><th>Ack</th><th>Published</th><th></th></tr>
			</thead>
			<tbody>
				{#each data.rows as a (a.id)}
					<tr>
						<td class="title-cell"><strong>{a.announcement_title}</strong><small>{a.visibility}</small></td>
						<td>{a.category?.category_name ?? '—'}</td>
						<td><span class="prio {a.priority}">{a.priority}</span></td>
						<td><span class="status-pill {a.status === 'published' ? 'active' : 'inactive'}">{a.status.replaceAll('_', ' ')}</span></td>
						<td>{a.requires_acknowledgement ? 'Required' : '—'}</td>
						<td>{a.published_at ? new Date(a.published_at).toLocaleString() : '—'}</td>
						<td><a class="secondary-button small" href="{basePath}/{a.id}">View</a></td>
					</tr>
				{:else}
					<tr><td colspan="7"><div class="empty-state"><strong>No announcements</strong><span>Announcements published to you will appear here.</span></div></td></tr>
				{/each}
			</tbody>
		</table>
	</div>
	{#if data.total > data.limit}
		<nav class="pager">
			{#if data.page > 1}<a class="secondary-button small" href="?page={data.page - 1}&status={data.filters.status}&q={data.filters.q}">‹ Previous</a>{/if}
			<span>Page {data.page} · {data.total} total</span>
			{#if data.page * data.limit < data.total}<a class="secondary-button small" href="?page={data.page + 1}&status={data.filters.status}&q={data.filters.q}">Next ›</a>{/if}
		</nav>
	{/if}
</section>

<style>
	.filters {
		display: flex;
		gap: 10px;
		align-items: end;
		flex-wrap: wrap;
		margin-bottom: 14px;
	}
	.filters .search-field {
		flex: 1 1 220px;
	}
	.small {
		padding: 6px 11px;
		font-size: 11px;
	}
	.title-cell strong,
	.title-cell small {
		display: block;
	}
	.title-cell small {
		color: #8490a2;
		font-size: 9px;
		text-transform: capitalize;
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
