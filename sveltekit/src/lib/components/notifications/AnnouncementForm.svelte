<script lang="ts">
	let { data, form }: { data: any; form?: { error?: string; success?: string } | null } = $props();
	const options = data.options;
	const basePath = data.basePath;
	let estimate = $state<number | null>(null);
	let estimateText = $state('');
	let searching = $state(false);
	let people: any[] = $state(data.people ?? []);
	let selectedUsers = $state<Array<{ user_id: string; full_name: string; role: string }>>([]);
	let peopleQuery = $state(data.peopleQuery ?? '');

	function collectTarget(formEl: HTMLFormElement) {
		const fd = new FormData(formEl);
		const getAll = (n: string) => fd.getAll(n).map(String).filter(Boolean);
		return {
			college_ids: getAll('college_ids'),
			department_ids: getAll('department_ids'),
			branch_ids: getAll('branch_ids'),
			semester_ids: getAll('semester_ids'),
			division_ids: getAll('division_ids'),
			roles: getAll('roles'),
			user_ids: selectedUsers.map((u) => u.user_id)
		};
	}

	async function runEstimate(event: MouseEvent) {
		const formEl = (event.currentTarget as HTMLElement).closest('form') as HTMLFormElement;
		estimateText = 'Estimating…';
		estimate = null;
		try {
			const res = await fetch('/api/notifications/estimate', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ target_spec: collectTarget(formEl) })
			});
			const body = await res.json().catch(() => ({}));
			if (!res.ok) {
				estimateText = body.error || 'Estimate failed';
				return;
			}
			estimate = body.count;
			estimateText = `Estimated recipients: ${body.count}`;
		} catch {
			estimateText = 'Estimate failed (network)';
		}
	}

	async function searchPeople() {
		searching = true;
		try {
			const res = await fetch(`/api/notifications/people?q=${encodeURIComponent(peopleQuery)}`);
			const body = await res.json().catch(() => ({}));
			if (res.ok) people = body.people ?? [];
			else people = [];
		} finally {
			searching = false;
		}
	}

	function toggleUser(person: any, checked: boolean) {
		if (checked) {
			if (!selectedUsers.some((u) => u.user_id === person.user_id)) {
				selectedUsers = [
					...selectedUsers,
					{ user_id: person.user_id, full_name: person.full_name, role: person.role }
				];
			}
		} else {
			selectedUsers = selectedUsers.filter((u) => u.user_id !== person.user_id);
		}
	}
</script>

{#if form?.error}<div class="alert">{form.error}</div>{/if}
{#if form?.success}<div class="alert success">{form.success}</div>{/if}

<header class="page-heading">
	<div>
		<p class="eyebrow">Communication</p>
		<h1>New announcement</h1>
		<p>Targeting is fully dynamic. HOD announcements require Principal approval before publishing; university-wide circulars require University Admin.</p>
	</div>
	<a class="secondary-button" href={basePath}>Back to list</a>
</header>

<form method="POST" class="form-stack announcement-form" enctype="multipart/form-data">
	<section class="panel form-panel">
		<h2>Announcement</h2>
		<label>Title<input name="title" required maxlength="200" placeholder="Circular / notice title" /></label>
		<label>Description<textarea name="body" required rows="6" maxlength="8000" placeholder="Official announcement text…"></textarea></label>
		<div class="two-col">
			<label>Category
				<select name="category_id">
					<option value="">General</option>
					{#each options.categories as c (c.id)}<option value={c.id}>{c.category_name}</option>{/each}
				</select>
			</label>
			<label>Priority
				<select name="priority">
					<option value="low">Low</option>
					<option value="normal" selected>Normal</option>
					<option value="high">High</option>
					<option value="critical">Critical</option>
				</select>
			</label>
			<label>Visibility
				<select name="visibility">
					<option value="university">University-wide</option>
					<option value="college" selected>College</option>
					<option value="department">Department</option>
					<option value="staff">Staff</option>
					<option value="students">Students</option>
					<option value="custom">Custom targeting</option>
				</select>
			</label>
			<label>Owning college (optional)
				<select name="college_id">
					<option value="">University-wide / all selected</option>
					{#each options.colleges as c (c.id)}<option value={c.id}>{c.college_name}</option>{/each}
				</select>
			</label>
			<label>Owning department (optional)
				<select name="department_id">
					<option value="">All / none</option>
					{#each options.departments as d (d.id)}<option value={d.id}>{d.department_name}</option>{/each}
				</select>
			</label>
		</div>
		<div class="two-col">
			<label>Publish at (for scheduling)<input type="datetime-local" name="publish_at" /></label>
			<label>Expires at<input type="datetime-local" name="expires_at" /></label>
		</div>
		<label><span><input type="checkbox" name="requires_acknowledgement" /> Require acknowledgement from recipients</span></label>
		<label>Attachment<input type="file" name="attachment" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.txt,.csv,.zip" /></label>
	</section>

	<section class="panel form-panel">
		<h2>Who should receive this?</h2>
		<p>Leave a group empty to include everyone in the remaining filters. Branch / semester / division filters apply to students.</p>

		<h3>Colleges</h3>
		<div class="check-grid">
			{#each options.colleges as c (c.id)}
				<label><span><input type="checkbox" name="college_ids" value={c.id} /> {c.college_name}</span></label>
			{:else}<p class="empty-note">No colleges in scope.</p>{/each}
		</div>

		<h3>Departments</h3>
		<div class="check-grid">
			{#each options.departments as d (d.id)}
				<label><span><input type="checkbox" name="department_ids" value={d.id} /> {d.department_name}</span></label>
			{:else}<p class="empty-note">No departments in scope.</p>{/each}
		</div>

		<div class="two-col">
			<div>
				<h3>Branches</h3>
				<div class="check-grid scroll">
					{#each options.branches as b (b.id)}
						<label><span><input type="checkbox" name="branch_ids" value={b.id} /> {b.branch_name}</span></label>
					{:else}<p class="empty-note">None</p>{/each}
				</div>
			</div>
			<div>
				<h3>Semesters</h3>
				<div class="check-grid scroll">
					{#each options.semesters as s (s.id)}
						<label><span><input type="checkbox" name="semester_ids" value={s.id} /> {s.semester_name}</span></label>
					{:else}<p class="empty-note">None</p>{/each}
				</div>
			</div>
			<div>
				<h3>Divisions</h3>
				<div class="check-grid scroll">
					{#each options.divisions as d (d.id)}
						<label><span><input type="checkbox" name="division_ids" value={d.id} /> {d.division_name}</span></label>
					{:else}<p class="empty-note">None</p>{/each}
				</div>
			</div>
			<div>
				<h3>Roles</h3>
				<div class="check-grid">
					{#each [['principal', 'Principals'], ['hod', 'HODs'], ['faculty', 'Faculty'], ['student', 'Students']] as [v, label] (v)}
						<label><span><input type="checkbox" name="roles" value={v} /> {label}</span></label>
					{/each}
				</div>
			</div>
		</div>

		<h3>Individual recipients</h3>
		<div class="people-search">
			<input class="field-input" bind:value={peopleQuery} placeholder="Search people in your scope by name…" />
			<button class="secondary-button small" type="button" onclick={searchPeople} disabled={searching}>
				{searching ? 'Searching…' : 'Search'}
			</button>
		</div>
		{#if selectedUsers.length}
			<div class="chips">
				{#each selectedUsers as u (u.user_id)}
					<span class="chip">{u.full_name} <small>({u.role.replaceAll('_', ' ')})</small>
						<button type="button" aria-label="Remove" onclick={() => toggleUser(u, false)}>×</button>
					</span>
					<input type="hidden" name="user_ids" value={u.user_id} />
				{/each}
			</div>
		{/if}
		<div class="check-grid scroll people-results">
			{#each people as p (p.user_id + p.role)}
				<label><span>
					<input
						type="checkbox"
						checked={selectedUsers.some((u) => u.user_id === p.user_id)}
						onchange={(e) => toggleUser(p, e.currentTarget.checked)}
					/>
					{p.full_name} <small>({String(p.role).replaceAll('_', ' ')})</small>
				</span></label>
			{:else}
				<p class="empty-note">Search to add individual recipients.</p>
			{/each}
		</div>
	</section>

	<section class="panel form-panel submit-panel">
		<button class="secondary-button" type="button" onclick={runEstimate}>Estimate recipients</button>
		{#if estimateText}<span class="estimate" role="status">{estimateText}</span>{/if}
		<div class="submit-row">
			<button class="secondary-button" type="submit" name="action" value="draft">Save draft</button>
			<button class="secondary-button" type="submit" name="action" value="submit">Submit for approval</button>
			<button class="secondary-button" type="submit" name="action" value="schedule">Schedule</button>
			<button class="primary-button" type="submit" name="action" value="publish">Publish now</button>
		</div>
		<p class="profile-note">
			Estimates are computed against real user records within your authorized scope. Publishing creates one inbox
			record and delivery jobs per recipient; duplicates are prevented idempotently.
		</p>
	</section>
</form>
<input type="hidden" name="base" value={basePath} />

<style>
	.announcement-form {
		display: grid;
		gap: 16px;
	}
	.announcement-form h3 {
		margin: 16px 0 8px;
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: #68798f;
	}
	.two-col {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
		gap: 12px;
	}
	.check-grid {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 14px;
	}
	.check-grid.scroll {
		max-height: 170px;
		overflow: auto;
		border: 1px solid #edf0f5;
		border-radius: 9px;
		padding: 9px 11px;
	}
	.check-grid label {
		display: inline-flex;
	}
	.people-search {
		display: flex;
		gap: 8px;
		margin-bottom: 8px;
	}
	.people-search .field-input {
		flex: 1;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-bottom: 8px;
	}
	.chip {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		background: #edf2f8;
		border-radius: 14px;
		padding: 3px 10px;
		font-size: 10px;
		font-weight: 700;
		color: #25364e;
	}
	.chip button {
		border: 0;
		background: none;
		cursor: pointer;
		font-weight: 800;
		color: #991b1b;
	}
	.submit-panel {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px;
	}
	.submit-row {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-left: auto;
	}
	.estimate {
		font-size: 11px;
		font-weight: 800;
		color: #1e40af;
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
