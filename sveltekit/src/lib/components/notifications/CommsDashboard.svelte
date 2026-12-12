<script lang="ts">
	let { data }: { data: any } = $props();
	const s = data.summary ?? {};
	const jobsByStatus = (s.jobs_by_status ?? {}) as Record<string, number>;
	const byChannel = (s.by_channel ?? {}) as Record<string, { sent: number; failed: number }>;
	const byCollege = (s.by_college ?? []) as Array<{ college_id: string | null; college_name: string | null; count: number }>;
	const roleLabel: Record<string, string> = {
		university_admin: 'University',
		principal: 'College',
		hod: 'Department',
		faculty: 'Faculty',
		student: 'Student'
	};
</script>

<header class="page-heading">
	<div>
		<p class="eyebrow">Communication</p>
		<h1>{roleLabel[data.role ?? ''] ?? ''} dashboard</h1>
		<p>Live figures from actual notification, announcement and delivery records for your scope.</p>
	</div>
	<div class="head-actions">
		<a class="secondary-button" href="/notifications">Notification center</a>
		<a class="secondary-button" href="/messages">Messages</a>
		{#if ['university_admin', 'principal', 'hod'].includes(data.role)}
			<a class="secondary-button" href={`/${data.role === 'university_admin' ? 'admin' : data.role}/notifications/reports`}>Reports</a>
		{/if}
	</div>
</header>

<div class="stats-grid">
	<div class="stat-card"><span class="stat-caption">Unread (mine)</span><div class="stat-value">{s.my_unread ?? 0}</div><span class="stat-label">Notifications awaiting read</span></div>
	<div class="stat-card"><span class="stat-caption">Pending acknowledgement (mine)</span><div class="stat-value">{s.my_pending_ack ?? 0}</div><span class="stat-label">Formal acknowledgements due</span></div>
	<div class="stat-card"><span class="stat-caption">Total notifications</span><div class="stat-value">{s.total_notifications ?? 0}</div><span class="stat-label">In your scope</span></div>
	<div class="stat-card"><span class="stat-caption">Published announcements</span><div class="stat-value">{s.total_announcements ?? 0}</div><span class="stat-label">In your scope</span></div>
	<div class="stat-card"><span class="stat-caption">Pending acknowledgements</span><div class="stat-value">{s.pending_acknowledgements ?? 0}</div><span class="stat-label">Across recipients in scope</span></div>
	<div class="stat-card"><span class="stat-caption">Pending jobs</span><div class="stat-value">{(jobsByStatus.pending ?? 0) + (jobsByStatus.retry_scheduled ?? 0) + (jobsByStatus.processing ?? 0)}</div><span class="stat-label">Waiting / retrying / processing</span></div>
	<div class="stat-card"><span class="stat-caption">Sent</span><div class="stat-value">{(jobsByStatus.sent ?? 0) + (jobsByStatus.delivered ?? 0)}</div><span class="stat-label">Provider-accepted deliveries</span></div>
	<div class="stat-card"><span class="stat-caption">Failed</span><div class="stat-value">{jobsByStatus.failed ?? 0}</div><span class="stat-label">Permanently failed deliveries</span></div>
</div>

<div class="dash-grid">
	<section class="panel">
		<div class="panel-header"><div><h2>Channel delivery</h2><p>Sent vs failed per channel (email includes provider usage).</p></div></div>
		<div class="table-wrap">
			<table>
				<thead><tr><th>Channel</th><th>Sent</th><th>Failed</th></tr></thead>
				<tbody>
					{#each ['in_app', 'email', 'sms', 'push'] as ch (ch)}
						<tr><td class="cap">{ch.replace('_', ' ')}</td><td>{byChannel[ch]?.sent ?? 0}</td><td>{byChannel[ch]?.failed ?? 0}</td></tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>

	<section class="panel">
		<div class="panel-header"><div><h2>Your pending acknowledgements</h2><p>Action required — acknowledge from the notification center.</p></div></div>
		<div class="panel-body">
			{#if data.myPendingAck.length === 0}
				<p class="empty-note">Nothing pending your acknowledgement.</p>
			{:else}
				<ul class="ack-list">
					{#each data.myPendingAck as n (n.id)}
						<li><strong>{n.title}</strong><small>{new Date(n.created_at).toLocaleString()}</small></li>
					{/each}
				</ul>
				<a class="secondary-button small" href="/notifications/unread">Open notification center</a>
			{/if}
		</div>
	</section>

	<section class="panel">
		<div class="panel-header"><div><h2>College-wise volume</h2><p>Notifications per college in scope.</p></div></div>
		<div class="table-wrap">
			<table>
				<thead><tr><th>College</th><th>Notifications</th></tr></thead>
				<tbody>
					{#each byCollege as c (c.college_id ?? 'uni')}
						<tr><td>{c.college_name ?? 'University-wide'}</td><td>{c.count}</td></tr>
					{:else}
						<tr><td colspan="2">No notification volume yet.</td></tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>

	<section class="panel">
		<div class="panel-header"><div><h2>Recent announcements</h2><p>Latest published circulars in scope.</p></div></div>
		<div class="panel-body">
			{#if data.recentAnnouncements.length === 0}
				<p class="empty-note">No published announcements.</p>
			{:else}
				<ul class="ack-list">
					{#each data.recentAnnouncements as a (a.id)}
						<li><strong>{a.announcement_title}</strong><small>{a.published_at ? new Date(a.published_at).toLocaleString() : ''}</small></li>
					{/each}
				</ul>
			{/if}
		</div>
	</section>
</div>

<style>
	.head-actions {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
	}
	.dash-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
		gap: 16px;
	}
	.cap {
		text-transform: capitalize;
	}
	.ack-list {
		list-style: none;
		margin: 0 0 12px;
		padding: 0;
		display: grid;
		gap: 8px;
	}
	.ack-list strong,
	.ack-list small {
		display: block;
	}
	.ack-list small {
		color: #8490a2;
		font-size: 9px;
	}
	.empty-note {
		color: #7d899a;
		font-size: 11px;
	}
	.small {
		padding: 6px 11px;
		font-size: 11px;
	}
</style>
