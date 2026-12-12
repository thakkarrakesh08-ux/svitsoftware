<script lang="ts">
	import { Check, Plus, Shuffle, X } from '@lucide/svelte';
	import { page } from '$app/state';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let successMessage = $derived(page.url.searchParams.get('success'));
	let originalName = $state('');
	let proxyName = $state('');

	function successText(value: string | null) {
		switch (value) {
			case 'allocated': return 'Proxy allocation proposed.';
			case 'approved': return 'Proxy approved.';
			case 'rejected': return 'Proxy rejected.';
			case 'completed': return 'Proxy marked completed.';
			case 'cancelled': return 'Proxy cancelled.';
			default: return '';
		}
	}

	function pickName(event: Event, setter: (value: string) => void) {
		const select = event.currentTarget as HTMLSelectElement;
		setter(select.selectedOptions[0]?.dataset.name ?? '');
	}
</script>

<svelte:head>
	<title>Proxy | SVIT CAMPUS360</title>
	<meta name="description" content="Substitute faculty (proxy) allocations for lectures." />
</svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">TIMETABLE COVER</p>
		<h1>Proxy</h1>
		<p>When a faculty member is on leave, allocate another faculty member to take the lecture and track the approval here.</p>
	</div>
</section>

{#if form?.error}<div class="alert error-banner" role="alert">{form.error}</div>{/if}
{#if successMessage}<div class="success error-banner" role="status">{successText(successMessage)}</div>{/if}

<section class="panel" style="margin-bottom:16px">
	<header class="panel-header">
		<div><h2>Allocate a proxy</h2><p>Pick the faculty going on leave and the substitute.</p></div>
		<Shuffle size={18} />
	</header>
	<form method="POST" action="?/create" class="form-stack" style="padding:0 19px 19px">
		<div class="fields-grid">
			<label class="form-field"><span>Date <b>*</b></span><input type="date" name="allocation_date" required value={new Date().toISOString().slice(0, 10)} /></label>
			<label class="form-field"><span>Period / lecture</span><input name="period_label" placeholder="e.g. Lecture 3, 11:00–12:00" /></label>
			<label class="form-field"><span>College</span>
				<select name="college_id"><option value="">University-wide</option>{#each data.colleges as college (college.id)}<option value={college.id}>{college.college_name}</option>{/each}</select>
			</label>
			<label class="form-field"><span>Original faculty</span>
				<select name="original_faculty_id" onchange={(e) => pickName(e, (v) => (originalName = v))}>
					<option value="">Select…</option>
					{#each data.facultySubjects as faculty (faculty.id)}<option value={faculty.id} data-name={faculty.label.split(' (')[0]}>{faculty.label}</option>{/each}
				</select>
			</label>
			<input type="hidden" name="original_faculty_name" value={originalName} />
			<label class="form-field"><span>Original faculty name</span><input value={originalName} readonly placeholder="Auto-filled" /></label>
			<label class="form-field"><span>Proxy (substitute) faculty</span>
				<select name="proxy_faculty_id" onchange={(e) => pickName(e, (v) => (proxyName = v))}>
					<option value="">Select…</option>
					{#each data.facultySubjects as faculty (faculty.id)}<option value={faculty.id} data-name={faculty.label.split(' (')[0]}>{faculty.label}</option>{/each}
				</select>
			</label>
			<input type="hidden" name="proxy_faculty_name" value={proxyName} />
			<label class="form-field"><span>Proxy faculty name</span><input value={proxyName} readonly placeholder="Auto-filled" /></label>
			<label class="form-field"><span>Class / division</span><input name="class_label" placeholder="e.g. BSc CS Sem 5 · Div A" /></label>
			<label class="form-field"><span>Subject</span><input name="subject_label" placeholder="e.g. Data Structures" /></label>
			<label class="form-field span-two"><span>Reason <b>*</b></span><textarea name="reason" required rows="2" placeholder="e.g. On casual leave / official duty"></textarea></label>
			<label class="form-field span-two"><span>Remarks</span><input name="remarks" /></label>
		</div>
		<button class="primary-button" type="submit" style="justify-self:start"><Plus size={15} /> Propose proxy</button>
	</form>
</section>

<section class="panel college-directory">
	<header class="panel-header"><div><h2>Proxy register</h2><p>{data.total} allocation(s) in this university.</p></div></header>
	<form class="filter-toolbar" method="GET" action="/admin/proxy">
		<label class="filter-field">Status
			<select name="status" value={data.filters.status}>
				<option value="all">All statuses</option>
				{#each data.statuses as status (status)}<option value={status}>{status}</option>{/each}
			</select>
		</label>
		<button class="secondary-button filter-submit" type="submit">Apply filter</button>
	</form>

	{#if data.rows.length}
		<div class="table-wrap"><table class="manager-table"><thead><tr><th>Date</th><th>Lecture</th><th>Original → Proxy</th><th>Reason</th><th>Status</th><th>Action</th></tr></thead><tbody>
			{#each data.rows as proxy (proxy.id)}
				<tr>
					<td>{proxy.allocation_date}</td>
					<td>{proxy.period_label ?? '—'}<small class="cell-subtitle">{proxy.class_label ?? ''} {proxy.subject_label ? `· ${proxy.subject_label}` : ''}</small></td>
					<td><strong>{proxy.original_faculty_name}</strong><small class="cell-subtitle">→ {proxy.proxy_faculty_name}</small></td>
					<td style="white-space:normal;min-width:180px">{proxy.reason}{#if proxy.review_remarks}<small class="cell-subtitle">{proxy.review_remarks}</small>{/if}</td>
					<td><span class="status-pill" class:active={proxy.status === 'approved' || proxy.status === 'completed'} class:inactive={proxy.status === 'rejected'}>{proxy.status}</span></td>
					<td>
						{#if proxy.status === 'proposed'}
							<form method="POST" action="?/review" style="display:flex;gap:6px;flex-wrap:wrap">
								<input type="hidden" name="id" value={proxy.id} />
								<button class="secondary-button" type="submit" name="status" value="approved" style="min-height:32px"><Check size={13} /> Approve</button>
								<button class="danger-button" type="submit" name="status" value="rejected" style="min-height:32px"><X size={13} /> Reject</button>
								<button class="secondary-button" type="submit" name="status" value="cancelled" style="min-height:32px">Cancel</button>
							</form>
						{:else if proxy.status === 'approved'}
							<form method="POST" action="?/review"><input type="hidden" name="id" value={proxy.id} /><button class="secondary-button" type="submit" name="status" value="completed" style="min-height:32px">Mark completed</button></form>
						{:else}<small class="cell-subtitle">—</small>{/if}
					</td>
				</tr>
			{/each}
		</tbody></table></div>
	{:else}
		<div class="empty-state"><strong>No proxy allocations found</strong>Propose the first allocation above.</div>
	{/if}
</section>
