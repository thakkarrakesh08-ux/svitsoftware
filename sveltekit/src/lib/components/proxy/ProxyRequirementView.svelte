<script lang="ts">
	import { ArrowLeft, CheckCircle2, RefreshCw, Sparkles, XCircle } from '@lucide/svelte';
	import {
		formatTimeRange,
		processingStatusLabel,
		proxyStatusTone
	} from '../../shared/proxy-utils';

	type Props = {
		data: any;
		basePath: string;
		backLabel: string;
		form?: any;
	};
	let { data, basePath, backLabel, form }: Props = $props();
	const req = $derived(data.requirement);
	const suggestions = $derived(data.suggestions ?? []);
	const eligible = $derived(suggestions.filter((s: any) => s.is_eligible));

	function fmtDateTime(v: string | null): string {
		return v ? new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
	}
	function exclusions(s: any, key: string): string[] {
		const v = s?.eligibility_result?.[key];
		return Array.isArray(v) ? v.map(String) : [];
	}
</script>

<a class="back-link" href={basePath}><ArrowLeft size={15} /> {backLabel}</a>

<section class="page-heading">
	<div>
		<p class="eyebrow">PROXY REQUIREMENT {req.requirement_number}</p>
		<h1>{req.original_faculty_name} — {req.subject_name ?? 'Lecture'}</h1>
		<p>{req.proxy_date} · {formatTimeRange(req.start_time, req.end_time)} · {req.department_name ?? ''} {req.college_name ? `· ${req.college_name}` : ''}</p>
	</div>
	<span class="status-pill {proxyStatusTone(req.requirement_status)}">{processingStatusLabel(req.requirement_status)}</span>
</section>

{#if form?.error}<div class="alert error-banner" role="alert">{form.error}</div>{/if}
{#if form?.evaluation}
	<div class="success error-banner" role="status" style="white-space:pre-wrap">Eligibility: {form.evaluation}</div>
{/if}
{#if data.successMessage}<div class="success error-banner" role="status">{data.successMessage}</div>{/if}

<div class="content-grid">
	<div style="display:grid;gap:16px">
		<section class="panel">
			<header class="panel-header"><div><h2>Requirement details</h2><p>Generated from approved leave or reported manually.</p></div></header>
			<div class="panel-body">
				<div class="summary-row"><span>Original faculty</span><strong>{req.original_faculty_name}{req.original_employee_code ? ` (${req.original_employee_code})` : ''}</strong></div>
				<div class="summary-row"><span>Date & time</span><strong>{req.proxy_date} · {formatTimeRange(req.start_time, req.end_time)}</strong></div>
				<div class="summary-row"><span>Subject</span><strong>{req.subject_name ?? '—'}</strong></div>
				<div class="summary-row"><span>Reason</span><strong>{req.reason_name ?? 'Proxy required'}{req.reason_details ? ` — ${req.reason_details}` : ''}</strong></div>
				{#if data.leaveInfo}
					<div class="summary-row"><span>Source leave</span><strong>{data.leaveInfo.leave_application_number} · {data.leaveInfo.status} ({data.leaveInfo.from_date} to {data.leaveInfo.to_date})</strong></div>
				{/if}
				<div class="summary-row"><span>Status</span><strong>{processingStatusLabel(req.requirement_status)}</strong></div>
			</div>
		</section>

		{#if data.canManage}
			<section class="panel">
				<header class="panel-header"><div><h2>Eligibility suggestions</h2><p>Hard blockers (overlaps, leave, inactive) are excluded. Soft policy exceptions need an authorized override.</p></div></header>
				<div style="padding:0 19px 19px;display:flex;gap:8px;flex-wrap:wrap">
					<form method="POST" action="?/generateSuggestions">
						<input type="hidden" name="proxy_requirement_id" value={req.id} />
						<button class="secondary-button" type="submit"><Sparkles size={14} /> Generate suggestions</button>
					</form>
					<form method="POST" action="?/refreshCompletions">
						<button class="secondary-button" type="submit"><RefreshCw size={14} /> Refresh completions</button>
					</form>
				</div>
				{#if suggestions.length}
					<div class="table-wrap"><table class="manager-table"><thead><tr><th>Rank</th><th>Faculty</th><th>Department</th><th>Score</th><th>Eligibility</th><th>Reason</th><th>Action</th></tr></thead><tbody>
						{#each suggestions as s (s.id)}
							<tr>
								<td>{s.is_eligible ? (s.priority_rank ?? '—') : '—'}</td>
								<td>{s.faculty_name}<small class="cell-subtitle">{s.employee_code ?? ''}</small></td>
								<td>{s.department_name ?? '—'}</td>
								<td>{s.priority_score ?? 0}</td>
								<td>
									{#if s.is_eligible}<span class="status-pill active"><CheckCircle2 size={12} /> Eligible</span>
									{:else}<span class="status-pill danger"><XCircle size={12} /> Excluded</span>{/if}
									{#each exclusions(s, 'hard_exclusions') as x (x)}<small class="cell-subtitle">{x}</small>{/each}
									{#each exclusions(s, 'soft_exclusions') as x (x)}<small class="cell-subtitle">Overrideable: {x}</small>{/each}
								</td>
								<td style="white-space:normal;min-width:200px">{s.suggestion_reason ?? '—'}</td>
								<td>
									{#if s.is_eligible && data.canManage}
										<form method="POST" action="?/allocate" style="display:grid;gap:6px;min-width:190px">
											<input type="hidden" name="proxy_requirement_id" value={req.id} />
											<input type="hidden" name="proxy_faculty_id" value={s.suggested_faculty_id} />
											<input name="allocation_reason" required minlength="5" placeholder="Allocation reason *" value={`Suggestion rank ${s.priority_rank ?? ''} — ${s.faculty_name}`} />
											<input name="remarks" placeholder="Remarks" />
											<button class="secondary-button" type="submit" style="min-height:32px">Allocate</button>
										</form>
									{:else if !s.is_eligible}
										<small class="cell-subtitle">Not allocatable</small>
									{/if}
								</td>
							</tr>
						{/each}
					</tbody></table></div>
					<p style="padding:0 19px 19px">{eligible.length} eligible candidate(s) of {suggestions.length} evaluated.</p>
				{:else}
					<div class="empty-state" style="margin:0 19px 19px;border:0"><strong>No suggestions yet</strong>Generate suggestions to rank eligible substitutes.</div>
				{/if}
			</section>

			<section class="panel">
				<header class="panel-header"><div><h2>Evaluate a candidate</h2><p>Run the same eligibility engine used for allocation.</p></div></header>
				<form method="POST" action="?/evaluate" class="form-stack" style="padding:0 19px 19px">
					<input type="hidden" name="proxy_requirement_id" value={req.id} />
					<label class="form-field"><span>Faculty member <b>*</b></span>
						<select name="proxy_faculty_id" required>
							<option value="">Select…</option>
							{#each data.people ?? [] as person (person.id)}<option value={person.id}>{person.full_name} — {person.department_name ?? ''}{person.employment_status ? ` (${person.employment_status})` : ''}</option>{/each}
						</select>
					</label>
					<button class="secondary-button" type="submit" style="justify-self:start">Evaluate eligibility</button>
				</form>
			</section>
		{/if}

		<section class="panel">
			<header class="panel-header"><div><h2>Allocations</h2><p>Current and previous allocations for this requirement.</p></div></header>
			{#if data.allocations?.length}
				<div class="table-wrap"><table class="manager-table"><thead><tr><th>Proxy faculty</th><th>Type</th><th>Status</th><th>Allocated</th></tr></thead><tbody>
					{#each data.allocations as a (a.id)}
						<tr>
							<td>{a.proxy_faculty_name}</td><td>{a.allocation_type ?? '—'}</td>
							<td><span class="status-pill {proxyStatusTone(a.allocation_status)}">{processingStatusLabel(a.allocation_status)}</span></td>
							<td>{fmtDateTime(a.created_at)}</td>
						</tr>
					{/each}
				</tbody></table></div>
			{:else}
				<div class="empty-state" style="margin:19px;border:0"><strong>No allocations yet</strong>This lecture still needs a substitute.</div>
			{/if}
		</section>
	</div>

	<div style="display:grid;gap:16px;align-content:start">
		<section class="panel">
			<header class="panel-header"><div><h2>Events</h2><p>Audit trail for this requirement.</p></div></header>
			<div class="panel-body">
				{#if data.events?.length}
					{#each data.events as e (e.id)}
						<div class="summary-row"><span>{e.event_type}{e.created_at ? ` · ${fmtDateTime(e.created_at)}` : ''}</span><strong style="text-align:left">{e.remarks ?? ''}</strong></div>
					{/each}
				{:else}
					<p>No events recorded.</p>
				{/if}
			</div>
		</section>
	</div>
</div>
