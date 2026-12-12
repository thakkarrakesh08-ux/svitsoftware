<script lang="ts">
	let { data, form }: { data: any; form: any } = $props();
	const isManager = ['university_admin', 'principal', 'hod'].includes(data.role);
</script>

{#if form?.error}<div class="alert error">{form.error}</div>{/if}
{#if data.successMessage}<div class="alert success">Done: {data.successMessage.replaceAll('-', ' ')}</div>{/if}

<header class="page-head">
	<div>
		<p class="eyebrow">Academic Calendar</p>
		<h1>Events</h1>
		<p class="muted">{data.rows.length} event(s) in this period. Recurring series are expanded on the calendar; this list shows series rows.</p>
	</div>
	<div class="head-actions">
		{#if isManager}<a class="button primary" href="{data.basePath}/events/new">New event</a>{/if}
		<a class="button secondary" href="{data.basePath}">Calendar</a>
	</div>
</header>

<form class="filter-toolbar" method="GET">
	<label class="filter-field"><span>Search</span><input name="q" value={data.filters.q ?? ''} /></label>
	<label class="filter-field"><span>From</span><input type="date" name="from" value={data.from} /></label>
	<label class="filter-field"><span>To</span><input type="date" name="to" value={data.to} /></label>
	<label class="filter-field"><span>Category</span>
		<select name="category_id"><option value="">All</option>
			{#each data.options.categories as c (c.id)}<option value={c.id} selected={data.filters.category_id === c.id}>{c.category_name}</option>{/each}
		</select>
	</label>
	<label class="filter-field"><span>Approval</span>
		<select name="approval_status"><option value="">All</option>
			{#each ['not_required', 'pending', 'approved', 'rejected', 'changes_requested'] as st (st)}<option selected={data.filters.approval_status === st}>{st}</option>{/each}
		</select>
	</label>
	<label class="filter-field"><span>Status</span>
		<select name="event_status"><option value="">All</option>
			{#each ['draft', 'published', 'cancelled', 'completed'] as st (st)}<option selected={data.filters.event_status === st}>{st}</option>{/each}
		</select>
	</label>
	<button class="button primary small" type="submit">Filter</button>
</form>

<section class="panel">
	<div class="panel-body">
		<table class="data-table">
			<thead><tr><th>Event</th><th>Category</th><th>Dates</th><th>Visibility</th><th>Approval</th><th>Status</th><th></th></tr></thead>
			<tbody>
				{#each data.rows as ev (ev.id)}
					<tr>
						<td><a class="link-button" href="{data.basePath}/events/{ev.id}">{ev.event_title}</a>{#if ev.parent_event_id}<small class="cell-subtitle">edited occurrence {ev.occurrence_date}</small>{/if}</td>
						<td>{ev.category_name}</td>
						<td>{ev.start_date} → {ev.end_date}{#if ev.is_recurring}<small class="cell-subtitle">recurring to {ev.recurrence_end_date ?? '—'}</small>{/if}</td>
						<td>{ev.visibility}</td>
						<td><span class="chip-ref approval-{ev.approval_status}">{ev.approval_status}</span></td>
						<td>{ev.event_status}</td>
						<td class="row-actions">
							<a class="link-button" href="{data.basePath}/events/{ev.id}">View</a>
							{#if ev.approval_status === 'pending'}
								<form method="POST" action="?/approveEvent" class="inline-form">
									<input type="hidden" name="id" value={ev.id} />
									<input type="hidden" name="decision" value="approved" />
									<button class="button primary small" type="submit">Approve</button>
								</form>
								<form method="POST" action="?/approveEvent" class="inline-form">
									<input type="hidden" name="id" value={ev.id} />
									<input type="hidden" name="decision" value="rejected" />
									<button class="button danger small" type="submit">Reject</button>
								</form>
							{/if}
						</td>
					</tr>
				{:else}
					<tr><td colspan="7" class="muted">No events found. Try widening the date range.</td></tr>
				{/each}
			</tbody>
		</table>
	</div>
</section>
