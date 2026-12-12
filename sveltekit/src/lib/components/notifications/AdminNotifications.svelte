<script lang="ts">
	let { data, form }: { data: any; form?: { error?: string; success?: string } | null } = $props();
	const section = data.section as string;
	const tabs = [
		{ key: 'categories', label: 'Categories', href: '/admin/notifications/categories' },
		{ key: 'templates', label: 'Templates', href: '/admin/notifications/templates' },
		{ key: 'settings', label: 'Settings & events', href: '/admin/notifications/settings' },
		{ key: 'delivery', label: 'Delivery monitor', href: '/admin/notifications/delivery' },
		{ key: 'events', label: 'Event log', href: '/admin/notifications/events' }
	];
</script>

{#if form?.error}<div class="alert">{form.error}</div>{/if}
{#if form?.success}<div class="alert success">{form.success}</div>{/if}

<header class="page-heading">
	<div>
		<p class="eyebrow">University administration</p>
		<h1>Notification administration</h1>
		<p>Categories, templates, delivery policies and monitoring. Provider credentials live in server environment variables only.</p>
	</div>
	<div class="head-actions">
		<a class="secondary-button" href="/admin/announcements">Announcements</a>
		<a class="secondary-button" href="/admin/notifications/reports">Reports</a>
		<a class="secondary-button" href="/notifications/dashboard">Dashboard</a>
	</div>
</header>

<nav class="tabs" aria-label="Notification administration">
	{#each tabs as t (t.key)}
		<a class:active={section === t.key} href={t.href}>{t.label}</a>
	{/each}
</nav>

{#if section === 'categories'}
	<div class="admin-grid">
		<section class="panel form-panel">
			<h2>New category</h2>
			<form method="POST" action="?/saveCategory" class="form-stack">
				<input type="hidden" name="category_action" value="create" />
				<label>Name<input name="category_name" required maxlength="120" /></label>
				<label>Code (UPPER_SNAKE)<input name="category_code" required maxlength="60" placeholder="EXAMINATION" /></label>
				<label>Description<input name="description" maxlength="500" /></label>
				<label>Icon (name)<input name="icon" maxlength="60" placeholder="bell" /></label>
				<label class="color-field">Color<input type="color" name="color_code" value="#2563eb" /><span>#2563eb</span></label>
				<label><span><input type="checkbox" name="is_active" checked /> Active</span></label>
				<button class="primary-button" type="submit">Create category</button>
			</form>
		</section>
		<section class="panel">
			<div class="table-wrap">
				<table>
					<thead><tr><th>Category</th><th>Code</th><th>Default</th><th>Active</th><th>Actions</th></tr></thead>
					<tbody>
						{#each data.categories as c (c.id)}
							<tr>
								<td><span class="swatch" style="--c: {c.color_code}"></span> <strong>{c.category_name}</strong></td>
								<td class="code-text">{c.category_code}</td>
								<td>{c.is_system_default ? 'System' : '—'}</td>
								<td>{c.is_active ? 'Yes' : 'No'}</td>
								<td>
									<div class="row-actions">
										<details class="edit-details">
											<summary class="secondary-button small">Edit</summary>
											<div class="edit-popover">
												<form method="POST" action="?/saveCategory" class="form-stack">
													<input type="hidden" name="category_action" value="update" />
													<input type="hidden" name="id" value={c.id} />
													<label>Name<input name="category_name" value={c.category_name} required /></label>
													<label>Code<input name="category_code" value={c.category_code} required /></label>
													<label>Icon<input name="icon" value={c.icon ?? ''} /></label>
													<label class="color-field">Color<input type="color" name="color_code" value={c.color_code} /></label>
													<label><span><input type="checkbox" name="is_active" checked={c.is_active} /> Active</span></label>
													<button class="primary-button small" type="submit">Save</button>
												</form>
											</div>
										</details>
										<form method="POST" action="?/saveCategory">
											<input type="hidden" name="category_action" value="toggle" />
											<input type="hidden" name="id" value={c.id} />
											<button class="secondary-button small" type="submit">{c.is_active ? 'Deactivate' : 'Activate'}</button>
										</form>
									</div>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>
	</div>
{:else if section === 'templates'}
	<div class="admin-grid">
		<section class="panel form-panel">
			<h2>New template</h2>
			<form method="POST" action="?/saveTemplate" class="form-stack">
				<input type="hidden" name="template_action" value="create" />
				<label>Template name<input name="template_name" required maxlength="160" /></label>
				<label>Template code<input name="template_code" required placeholder="ATTENDANCE_SUBMITTED" /></label>
				<label>Event code<input name="event_code" required placeholder="ATTENDANCE_SUBMITTED" /></label>
				<label>Channel
					<select name="channel"><option>email</option><option>in_app</option><option>sms</option><option>push</option></select>
				</label>
				<label>Language
					<select name="language"><option value="en">English</option><option value="gu">ગુજરાતી</option></select>
				</label>
				<label>Category
					<select name="category_id"><option value="">None</option>
						{#each data.categories as c (c.id)}<option value={c.id}>{c.category_name}</option>{/each}
					</select>
				</label>
				<label>Subject template<input name="subject_template" maxlength="300" placeholder={'Optional — {{variables}} are data only'} /></label>
				<label>Message template<textarea name="message_template" rows="4" required maxlength="4000"></textarea></label>
				<label><span><input type="checkbox" name="is_active" checked /> Active</span></label>
				<button class="primary-button" type="submit">Create template</button>
			</form>
			<p class="profile-note">Safe substitution only: <code>{'{{variable}}'}</code> values come from event payloads and are never executed.</p>
		</section>
		<section class="panel">
			<form class="filters" method="GET">
				<label class="filter-field"><span>Channel</span>
					<select name="channel"><option value="">All</option>{#each ['in_app', 'email', 'sms', 'push'] as ch (ch)}<option value={ch} selected={data.filters.channel === ch}>{ch}</option>{/each}</select>
				</label>
				<label class="filter-field"><span>Language</span>
					<select name="language"><option value="">All</option><option value="en" selected={data.filters.language === 'en'}>English</option><option value="gu" selected={data.filters.language === 'gu'}>ગુજરાતી</option></select>
				</label>
				<button class="primary-button small" type="submit">Filter</button>
			</form>
			<div class="table-wrap">
				<table>
					<thead><tr><th>Template</th><th>Event</th><th>Channel</th><th>Lang</th><th>Active</th><th></th></tr></thead>
					<tbody>
						{#each data.templates as t (t.id)}
							<tr>
								<td><strong>{t.template_name}</strong><small class="block muted">{t.subject_template ?? ''}</small></td>
								<td class="code-text">{t.event_code}</td>
								<td>{t.channel}</td><td>{t.language}</td><td>{t.is_active ? 'Yes' : 'No'}</td>
								<td>
									<form method="POST" action="?/saveTemplate" class="inline">
										<input type="hidden" name="template_action" value="toggle" />
										<input type="hidden" name="id" value={t.id} />
										<button class="secondary-button small" type="submit">{t.is_active ? 'Deactivate' : 'Activate'}</button>
									</form>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>
	</div>
{:else if section === 'settings'}
	<div class="admin-grid">
		<section class="panel form-panel">
			<h2>Update setting</h2>
			<form method="POST" action="?/saveSetting" class="form-stack">
				<label>Setting key<input name="setting_key" required maxlength="80" placeholder="max_delivery_attempts" /></label>
				<label>Value (JSON)<textarea name="setting_value_json" rows="4" required placeholder="JSON value, e.g. [1,2,3]" ></textarea></label>
				<button class="primary-button" type="submit">Save setting</button>
			</form>
			<p class="profile-note">
				Key settings: <code>default_preferences</code>, <code>mandatory_event_codes</code>,
				<code>mandatory_category_codes</code>, <code>mandatory_channels</code>, <code>max_delivery_attempts</code>,
				<code>students_can_message_staff</code>, <code>announcement_approval</code>, <code>supported_languages</code>.
			</p>
		</section>
		<section class="panel">
			<div class="panel-header"><div><h2>Current settings</h2><p>University-level values.</p></div></div>
			<div class="table-wrap">
				<table>
					<thead><tr><th>Key</th><th>Value</th></tr></thead>
					<tbody>
						{#each data.settings as s (s.id)}
							<tr><td class="code-text">{s.setting_key}</td><td class="json-cell"><code>{JSON.stringify(s.setting_value)}</code></td></tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>
		<section class="panel span-all">
			<div class="panel-header"><div><h2>Event registry</h2><p>Controlled event codes every module must use.</p></div></div>
			<div class="table-wrap">
				<table>
					<thead><tr><th>Event code</th><th>Module</th><th>Category</th><th>Priority</th><th>Ack</th><th>Mandatory</th></tr></thead>
					<tbody>
						{#each data.eventTypes as e (e.id)}
							<tr>
								<td class="code-text">{e.event_code}</td><td>{e.source_module}</td>
								<td>{e.default_category_code ?? '—'}</td><td>{e.default_priority}</td>
								<td>{e.default_requires_ack ? 'Yes' : '—'}</td><td>{e.is_mandatory ? 'Yes' : '—'}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>
	</div>
{:else if section === 'delivery'}
	<section class="panel">
		<form class="filters" method="GET">
			<label class="filter-field"><span>Status</span>
				<select name="status"><option value="">All</option>{#each ['pending', 'processing', 'sent', 'delivered', 'failed', 'cancelled', 'retry_scheduled'] as st (st)}<option value={st} selected={data.filters.status === st}>{st.replace('_', ' ')}</option>{/each}</select>
			</label>
			<label class="filter-field"><span>Channel</span>
				<select name="channel"><option value="">All</option>{#each ['in_app', 'email', 'sms', 'push'] as ch (ch)}<option value={ch} selected={data.filters.channel === ch}>{ch}</option>{/each}</select>
			</label>
			<button class="primary-button small" type="submit">Filter</button>
		</form>
		<div class="table-wrap">
			<table>
				<thead><tr><th>Notification</th><th>Channel</th><th>Provider</th><th>Status</th><th>Attempts</th><th>Last error</th><th></th></tr></thead>
				<tbody>
					{#each data.jobs as j (j.id)}
						<tr>
							<td class="title-cell">{j.notification?.title ?? '—'}</td>
							<td>{j.channel}</td><td>{j.provider ?? '—'}</td>
							<td><span class="status-pill {j.status === 'failed' ? 'inactive' : 'active'}">{j.status.replace('_', ' ')}</span></td>
							<td>{j.attempt_count}/{j.max_attempts}</td>
							<td class="err-cell">{j.last_error ?? '—'}</td>
							<td>
								{#if j.status === 'pending' || j.status === 'retry_scheduled'}
									<form method="POST" action="?/cancelJob" class="inline">
										<input type="hidden" name="job_id" value={j.id} />
										<button class="secondary-button small" type="submit">Cancel</button>
									</form>
								{/if}
							</td>
						</tr>
					{:else}
						<tr><td colspan="7"><div class="empty-state"><strong>No delivery jobs</strong><span>Jobs appear here once notifications are emitted.</span></div></td></tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>
	<div class="admin-grid">
		<section class="panel">
			<div class="panel-header"><div><h2>Recent delivery attempts</h2><p>Latest provider responses (secrets never logged).</p></div></div>
			<div class="table-wrap">
				<table>
					<thead><tr><th>Channel</th><th>Status</th><th>Error</th><th>When</th></tr></thead>
					<tbody>
						{#each data.logs as l (l.id)}
							<tr><td>{l.channel}</td><td>{l.delivery_status}</td><td class="err-cell">{l.error_message ?? l.provider_message_id ?? '—'}</td><td>{new Date(l.attempted_at).toLocaleString()}</td></tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>
		<section class="panel">
			<div class="panel-header"><div><h2>Audit log</h2><p>Recent communication administration actions.</p></div></div>
			<div class="table-wrap">
				<table>
					<thead><tr><th>Action</th><th>When</th></tr></thead>
					<tbody>
						{#each data.audit as a (a.id)}
							<tr><td>{a.action_type}</td><td>{new Date(a.performed_at).toLocaleString()}</td></tr>
						{:else}
							<tr><td colspan="2">No audit entries yet.</td></tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>
	</div>
{:else if section === 'events'}
	<section class="panel">
		<div class="table-wrap">
			<table>
				<thead><tr><th>Event</th><th>Module</th><th>Source record</th><th>Recipients</th><th>Status</th><th>Created</th></tr></thead>
				<tbody>
					{#each data.events as e (e.id)}
						<tr>
							<td class="code-text">{e.source_event_code}</td>
							<td>{e.source_module}</td>
							<td class="code-text">{e.source_record_id?.slice(0, 8) ?? '—'}</td>
							<td>{e.notification_recipients?.[0]?.count ?? 0}</td>
							<td>{e.event_status}</td>
							<td>{new Date(e.created_at).toLocaleString()}</td>
						</tr>
					{:else}
						<tr><td colspan="6"><div class="empty-state"><strong>No events yet</strong><span>ERP module events will appear here.</span></div></td></tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>
{/if}

<style>
	.head-actions {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
	}
	.tabs {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
		margin-bottom: 14px;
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
	.admin-grid {
		display: grid;
		grid-template-columns: minmax(280px, 0.85fr) minmax(0, 1.6fr);
		gap: 16px;
		align-items: start;
		margin-bottom: 16px;
	}
	@media (max-width: 950px) {
		.admin-grid {
			grid-template-columns: 1fr;
		}
	}
	.span-all {
		grid-column: 1 / -1;
	}
	.filters {
		display: flex;
		gap: 10px;
		align-items: end;
		padding: 12px 14px;
		flex-wrap: wrap;
	}
	.swatch {
		display: inline-block;
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--c, #2563eb);
		margin-right: 6px;
	}
	.row-actions {
		display: flex;
		gap: 6px;
		align-items: center;
	}
	.row-actions form,
	.inline {
		margin: 0;
	}
	.title-cell {
		white-space: normal;
		min-width: 200px;
	}
	.err-cell {
		white-space: normal;
		max-width: 300px;
		color: #b24b54;
	}
	.json-cell code {
		font-size: 10px;
		white-space: normal;
		overflow-wrap: anywhere;
	}
	.block {
		display: block;
	}
	.muted {
		color: #8490a2;
		font-size: 9px;
	}
	.small {
		padding: 6px 11px;
		font-size: 11px;
	}
</style>
