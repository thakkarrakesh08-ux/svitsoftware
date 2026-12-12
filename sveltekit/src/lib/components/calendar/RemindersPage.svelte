<script lang="ts">
	let { data, form }: { data: any; form: any } = $props();
	const g = data.groups;
	const canManageRules = ['university_admin', 'principal'].includes(data.role);
	const providers = data.settings?.external_providers ?? {};
	const isManagerView = data.role === 'university_admin' || data.role === 'principal';

	function fmt(iso?: string | null): string {
		if (!iso) return '—';
		return new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
	}
</script>

{#if form?.error}<div class="alert error">{form.error}</div>{/if}
{#if data.successMessage}<div class="alert success">Done: {data.successMessage.replaceAll('-', ' ')}</div>{/if}

<header class="page-head">
	<div>
		<p class="eyebrow">Reminders</p>
		<h1>Reminder dashboard</h1>
		<p class="muted">
			In-app delivery is active. Email/SMS/Push:
			<strong>email {providers.email ? 'configured' : 'not configured'}</strong> ·
			<strong>sms {providers.sms ? 'configured' : 'not configured'}</strong> ·
			<strong>push {providers.push ? 'configured' : 'not configured'}</strong>
			— reminders for unconfigured channels are stored and visibly failed, never marked sent.
		</p>
	</div>
	<div class="head-actions"><a class="button secondary" href="{data.basePath}">Calendar</a></div>
</header>

{#if data.personalEnabled && data.role === 'faculty'}
	<section class="panel">
		<header class="panel-header"><div><h2>Add a personal reminder</h2></div></header>
		<div class="panel-body">
			<form method="POST" action="?/personalReminder" class="inline-form-form">
				<label class="form-field"><span>Title *</span><input name="reminder_title" required /></label>
				<label class="form-field"><span>Message</span><input name="reminder_message" /></label>
				<label class="form-field"><span>When *</span><input type="datetime-local" name="scheduled_at" required /></label>
				<button class="button primary" type="submit">Add personal reminder</button>
			</form>
		</div>
	</section>
{/if}

{#snippet reminderList(title: string, rows: any[], empty: string, showActions = true)}
	<section class="panel">
		<header class="panel-header"><div><h2>{title} ({rows.length})</h2></div></header>
		<div class="panel-body">
			{#each rows as r (r.id)}
				<div class="agenda-row-static">
					<span>
						<strong>{r.reminder_title}</strong>
						<small class="cell-subtitle">{fmt(r.scheduled_at)} · {r.source_type} · {r.channel} · {r.reminder_status}{#if r.retry_count} · retries {r.retry_count}/{r.max_retries}{/if}{#if r.failure_reason} · {r.failure_reason}{/if}</small>
					</span>
					{#if r.event?.id}<a class="link-button" href="{data.basePath}/events/{r.event.id}">Event</a>{/if}
					{#if showActions && r.recipient_id === data.userId}
						{#if ['sent', 'scheduled', 'pending_retry'].includes(r.reminder_status)}
							<form method="POST" action="?/reminderAct" class="inline-form">
								<input type="hidden" name="reminder_id" value={r.id} /><input type="hidden" name="action" value="read" />
								<button class="button secondary small" type="submit">Mark read</button>
							</form>
						{/if}
						{#if ['sent', 'read'].includes(r.reminder_status)}
							<form method="POST" action="?/reminderAct" class="inline-form">
								<input type="hidden" name="reminder_id" value={r.id} /><input type="hidden" name="action" value="acknowledge" />
								<button class="button primary small" type="submit">Acknowledge</button>
							</form>
						{/if}
						<form method="POST" action="?/reminderAct" class="inline-form">
							<input type="hidden" name="reminder_id" value={r.id} /><input type="hidden" name="action" value="snooze" /><input type="hidden" name="hours" value="24" />
							<button class="button secondary small" type="submit">Snooze 1d</button>
						</form>
					{/if}
				</div>
			{:else}
				<p class="muted">{empty}</p>
			{/each}
		</div>
	</section>
{/snippet}

{@render reminderList("Today's events & reminders", g.today, 'Nothing scheduled for today.')}
{@render reminderList('Due today / overdue', g.overdue, 'Nothing overdue.')}
{@render reminderList('Pending acknowledgement', g.pendingAcknowledgement, 'No sent reminders awaiting acknowledgement.')}
{@render reminderList('Upcoming', g.upcoming.slice(0, 30), 'No upcoming reminders.')}
{@render reminderList('Completed', g.completed.slice(0, 20), 'Nothing completed yet.', false)}

{#if isManagerView}
	{@render reminderList('Failed deliveries (administrators only)', g.failed, 'No failed reminders.', false)}
{/if}

{#if data.showRules}
	<section class="panel">
		<header class="panel-header"><div><h2>Reminder rules</h2><p>Rules generate deduplicated reminders for matching events (university / college / category scoped).</p></div></header>
		<div class="panel-body">
			<table class="data-table">
				<thead><tr><th>Name</th><th>Trigger</th><th>Channel</th><th>Targets</th><th>Active</th><th></th></tr></thead>
				<tbody>
					{#each data.rules as rule (rule.id)}
						<tr>
							<td>{rule.reminder_name}</td>
							<td>{rule.trigger_type}{#if rule.days_before != null} · {rule.days_before}d{/if}{#if rule.hours_before != null} · {rule.hours_before}h{/if}</td>
							<td>{rule.reminder_channel}</td>
							<td>{(rule.target_roles ?? []).join(', ') || 'scope defaults'}</td>
							<td>{rule.is_active ? 'Yes' : 'No'}</td>
							<td>
								{#if canManageRules}
									<form method="POST" action="?/upsertRule" class="inline-form">
										<input type="hidden" name="id" value={rule.id} />
										<input type="hidden" name="reminder_name" value={rule.reminder_name} />
										<input type="hidden" name="trigger_type" value={rule.trigger_type} />
										<input type="hidden" name="reminder_channel" value={rule.reminder_channel} />
										<input type="hidden" name="is_active" value={rule.is_active ? 'off' : 'on'} />
										<button class="button secondary small" type="submit">{rule.is_active ? 'Deactivate' : 'Activate'}</button>
									</form>
								{/if}
							</td>
						</tr>
					{:else}
						<tr><td colspan="6" class="muted">No rules yet.</td></tr>
					{/each}
				</tbody>
			</table>

			{#if canManageRules}
				<form method="POST" action="?/upsertRule" class="stack-form">
					<h3>Add rule</h3>
					<div class="form-section-grid">
						<label class="form-field"><span>Name *</span><input name="reminder_name" required placeholder="EXAM_3D_BEFORE" /></label>
						<label class="form-field"><span>Trigger *</span>
							<select name="trigger_type">
								{#each ['days_before', 'hours_before', 'on_day', 'on_create', 'specified_time', 'after_deadline', 'overdue_repeat'] as t (t)}<option>{t}</option>{/each}
							</select>
						</label>
						<label class="form-field"><span>Days before</span><input type="number" name="days_before" min="0" /></label>
						<label class="form-field"><span>Hours before</span><input type="number" name="hours_before" min="0" /></label>
						<label class="form-field"><span>Channel</span>
							<select name="reminder_channel"><option>in_app</option><option>email</option><option>sms</option><option>push</option></select>
						</label>
						<label class="form-field"><span>Time of day (specified_time)</span><input type="time" name="time_of_day" /></label>
						<label class="form-field"><span>Repeat every days (overdue_repeat)</span><input type="number" name="repeat_every_days" min="1" /></label>
						<label class="form-field"><span>Category (blank = all)</span>
							<select name="category_id"><option value="">All categories</option>
								{#each data.options.categories as c (c.id)}<option value={c.id}>{c.category_name}</option>{/each}
							</select>
						</label>
						<fieldset class="form-field span-all"><span>Target roles</span>
							<div class="checkbox-grid">
								{#each ['principal', 'hod', 'faculty', 'student'] as r (r)}
									<label class="checkbox-option"><input type="checkbox" name="target_roles" value={r} />{r}</label>
								{/each}
							</div>
						</fieldset>
						<label class="checkbox-field"><input type="checkbox" name="is_active" checked /> Active</label>
					</div>
					<button class="button primary" type="submit">Add rule</button>
				</form>
			{/if}
		</div>
	</section>
{/if}

<style>
	.stack-form { display: grid; gap: 10px; margin-top: 16px; }
	.inline-form-form { display: flex; gap: 10px; flex-wrap: wrap; align-items: end; }
</style>
