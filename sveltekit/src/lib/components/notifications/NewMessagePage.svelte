<script lang="ts">
	let { data, form }: { data: any; form?: { error?: string; success?: string } | null } = $props();
	let query = $state(data.peopleQuery ?? '');
	let people: any[] = $state(data.people ?? []);
	let searching = $state(false);
	let type = $state('direct');
	let selected = $state<Array<{ user_id: string; full_name: string; role: string }>>([]);

	async function search() {
		searching = true;
		try {
			const res = await fetch(`/api/notifications/people?q=${encodeURIComponent(query)}`);
			const body = await res.json().catch(() => ({}));
			people = res.ok ? (body.people ?? []) : [];
		} finally {
			searching = false;
		}
	}

	function toggle(person: any, checked: boolean) {
		if (checked) {
			if (!selected.some((u) => u.user_id === person.user_id)) selected = [...selected, person];
		} else {
			selected = selected.filter((u) => u.user_id !== person.user_id);
		}
	}
</script>

{#if form?.error}<div class="alert">{form.error}</div>{/if}

<header class="page-heading">
	<div>
		<p class="eyebrow">Messages</p>
		<h1>New conversation</h1>
		<p>Only people you are authorized to message are shown. Direct chats need one person; groups (admin / principal / HOD) need at least two.</p>
	</div>
	<a class="secondary-button" href="/messages">Back to messages</a>
</header>

<form method="POST" action="?/create" class="form-stack new-conv">
	<section class="panel form-panel">
		<label>Type
			<select bind:value={type}>
				<option value="direct">Direct (one-to-one)</option>
				<option value="group">Group conversation</option>
			</select>
		</label>
		{#if type === 'group'}
			<label>Group title<input name="title" maxlength="160" placeholder="e.g. CSE faculty coordination" /></label>
		{/if}
		<label>Search people
			<span class="search-row">
				<input name="people_q" class="field-input" bind:value={query} placeholder="Name…" />
				<button class="secondary-button small" type="button" onclick={search} disabled={searching}>{searching ? 'Searching…' : 'Search'}</button>
			</span>
		</label>
		{#if selected.length}
			<div class="chips">
				{#each selected as u (u.user_id)}
					<span class="chip">{u.full_name} <small>({String(u.role).replaceAll('_', ' ')})</small>
						<button type="button" onclick={() => toggle(u, false)}>×</button>
					</span>
					<input type="hidden" name="user_ids" value={u.user_id} />
				{/each}
			</div>
		{/if}
		<div class="people-list">
			{#each people as p (p.user_id + p.role)}
				<label class="person-row">
					<input
						type="checkbox"
						checked={selected.some((u) => u.user_id === p.user_id)}
						onchange={(e) => toggle(p, e.currentTarget.checked)}
					/>
					<span><strong>{p.full_name}</strong><small>{String(p.role).replaceAll('_', ' ')}{p.email ? ` · ${p.email}` : ''}</small></span>
				</label>
			{:else}
				<p class="empty-note">Search for colleagues in your authorized scope.</p>
			{/each}
		</div>
		<p class="profile-note">
			Examples: Faculty can message their HOD; HODs can message department faculty; Principals can message college
			HODs and faculty; University Admins can message authorized college officials. Student-to-staff messaging is
			only available when the university enables it.
		</p>
		<button class="primary-button" type="submit">Start conversation</button>
	</section>
</form>

<style>
	.new-conv {
		max-width: 640px;
	}
	.search-row {
		display: flex;
		gap: 8px;
	}
	.search-row input {
		flex: 1;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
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
	.people-list {
		display: grid;
		gap: 6px;
		max-height: 320px;
		overflow: auto;
	}
	.person-row {
		display: flex !important;
		align-items: center;
		gap: 9px;
		border: 1px solid #edf0f5;
		border-radius: 9px;
		padding: 8px 11px;
		cursor: pointer;
	}
	.person-row strong,
	.person-row small {
		display: block;
	}
	.person-row small {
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
