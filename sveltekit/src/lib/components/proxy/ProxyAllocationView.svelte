<script lang="ts">
	import { ArrowLeft, CheckCircle2, XCircle } from '@lucide/svelte';
	import {
		formatTimeRange,
		isProxyBlocking,
		isProxyTerminal,
		processingStatusLabel,
		proxyStatusTone
	} from '../../shared/proxy-utils';

	type Props = {
		data: any;
		basePath: string;
		backLabel: string;
		form?: any;
		requirementHref?: string;
	};
	let { data, basePath, backLabel, form, requirementHref = '' }: Props = $props();
	const alloc = $derived(data.allocation);
	const active = $derived(isProxyBlocking(alloc.allocation_status));

	function fmtDateTime(v: string | null): string {
		return v ? new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
	}
</script>

<a class="back-link" href={basePath}><ArrowLeft size={15} /> {backLabel}</a>

<section class="page-heading">
	<div>
		<p class="eyebrow">PROXY ALLOCATION</p>
		<h1>{alloc.original_faculty_name} → {alloc.proxy_faculty_name}</h1>
		<p>{alloc.proxy_date_resolved ?? alloc.allocation_date} · {formatTimeRange(alloc.start_time, alloc.end_time)} · {alloc.subject_name ?? ''} · {alloc.department_name ?? ''}</p>
	</div>
	<span class="status-pill {proxyStatusTone(alloc.allocation_status)}">{processingStatusLabel(alloc.allocation_status)}</span>
</section>

{#if form?.error}<div class="alert error-banner" role="alert">{form.error}</div>{/if}
{#if data.successMessage}<div class="success error-banner" role="status">{data.successMessage}</div>{/if}

<div class="content-grid">
	<div style="display:grid;gap:16px">
		<section class="panel">
			<header class="panel-header"><div><h2>Allocation details</h2><p>The conducting faculty for this lecture is the proxy faculty once accepted.</p></div></header>
			<div class="panel-body">
				<div class="summary-row"><span>Original faculty</span><strong>{alloc.original_faculty_name}</strong></div>
				<div class="summary-row"><span>Proxy faculty</span><strong>{alloc.proxy_faculty_name}{alloc.proxy_employee_code ? ` (${alloc.proxy_employee_code})` : ''}</strong></div>
				<div class="summary-row"><span>Date & time</span><strong>{alloc.proxy_date_resolved ?? alloc.allocation_date} · {formatTimeRange(alloc.start_time, alloc.end_time)}</strong></div>
				<div class="summary-row"><span>Subject</span><strong>{alloc.subject_name ?? alloc.subject_label ?? '—'}</strong></div>
				<div class="summary-row"><span>Allocation type</span><strong>{alloc.allocation_type ?? 'Manual Allocation'}</strong></div>
				<div class="summary-row"><span>Reason</span><strong style="white-space:pre-wrap;text-align:left">{alloc.allocation_reason ?? alloc.reason ?? '—'}</strong></div>
				{#if alloc.allocation_remarks}<div class="summary-row"><span>Remarks</span><strong style="white-space:pre-wrap;text-align:left">{alloc.allocation_remarks}</strong></div>{/if}
				{#if requirementHref && data.requirement}
					<div class="summary-row"><span>Requirement</span><strong><a class="text-link" style="margin:0" href={requirementHref}>{data.requirement.requirement_number}</a></strong></div>
				{/if}
				<div class="summary-row"><span>Status</span><strong>{processingStatusLabel(alloc.allocation_status)}{alloc.completed_at ? ` · completed ${fmtDateTime(alloc.completed_at)}` : ''}</strong></div>
			</div>
		</section>

		{#if data.steps?.length}
			<section class="panel">
				<header class="panel-header"><div><h2>Approval steps</h2><p>Allocators cannot approve their own allocation.</p></div></header>
				<div class="table-wrap"><table class="manager-table"><thead><tr><th>Step</th><th>Role</th><th>Status</th><th>Acted</th><th>Remarks</th></tr></thead><tbody>
					{#each data.steps as s (s.id)}
						<tr>
							<td>{s.step_order}</td>
							<td style="text-transform:capitalize">{s.approver_role}</td>
							<td><span class="status-pill {s.approval_status === 'Approved' ? 'active' : s.approval_status === 'Rejected' ? 'danger' : 'pending'}">{s.approval_status}</span></td>
							<td>{fmtDateTime(s.action_at)}</td>
							<td style="white-space:normal;min-width:180px">{s.remarks ?? '—'}</td>
						</tr>
					{/each}
				</tbody></table></div>
			</section>
		{/if}

		{#if data.overrides?.length}
			<section class="panel">
				<header class="panel-header"><div><h2>Manual override</h2><p>Authorized exception to a soft eligibility policy.</p></div></header>
				<div class="panel-body">
					{#each data.overrides as o (o.id)}
						<div class="summary-row"><span>{o.override_type}</span><strong style="text-align:left">{o.reason} · {o.approval_status}</strong></div>
					{/each}
				</div>
			</section>
		{/if}

		{#if data.responses?.length}
			<section class="panel">
				<header class="panel-header"><div><h2>Faculty response</h2><p>Acceptance or decline recorded by the proxy faculty.</p></div></header>
				<div class="panel-body">
					{#each data.responses as r (r.id)}
						<div class="summary-row"><span>{r.response} · {fmtDateTime(r.created_at)}</span><strong style="text-align:left">{r.remarks ?? '—'}</strong></div>
					{/each}
				</div>
			</section>
		{/if}

		<section class="panel">
			<header class="panel-header"><div><h2>Events</h2><p>Audit trail for this allocation.</p></div></header>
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

	<div style="display:grid;gap:16px;align-content:start">
		{#if data.canRespond}
			<section class="panel">
				<header class="panel-header"><div><h2>Your response</h2><p>This lecture has been assigned to you as proxy.</p></div></header>
				<form method="POST" action="?/respond" class="form-stack" style="padding:0 19px 19px">
					<input type="hidden" name="proxy_allocation_id" value={alloc.id} />
					<label class="form-field"><span>Remarks (reason required when declining)</span><textarea name="remarks" rows="2" placeholder="Reason required when declining"></textarea></label>
					<div style="display:flex;gap:8px;flex-wrap:wrap">
						<button class="primary-button" type="submit" name="response" value="Accepted"><CheckCircle2 size={15} /> Accept proxy</button>
						<button class="danger-button" type="submit" name="response" value="Rejected"><XCircle size={15} /> Decline</button>
					</div>
				</form>
			</section>
		{/if}

		{#if data.canActApproval}
			<section class="panel">
				<header class="panel-header"><div><h2>Approval decision</h2><p>Pending step: {data.pendingStep?.approver_role} approval.</p></div></header>
				<form method="POST" action="?/approve" class="form-stack" style="padding:0 19px 19px">
					<input type="hidden" name="proxy_allocation_id" value={alloc.id} />
					<label class="form-field"><span>Remarks</span><input name="remarks" placeholder="Required when rejecting" /></label>
					<div style="display:flex;gap:8px;flex-wrap:wrap">
						<button class="primary-button" type="submit" name="decision" value="approve"><CheckCircle2 size={15} /> Approve</button>
						<button class="danger-button" type="submit" name="decision" value="reject"><XCircle size={15} /> Reject</button>
					</div>
				</form>
			</section>
		{/if}

		{#if data.canManage && active && !isProxyTerminal(alloc.allocation_status)}
			<section class="panel">
				<header class="panel-header"><div><h2>Reassign</h2><p>Close this allocation and allocate another faculty member.</p></div></header>
				<form method="POST" action="?/reassign" class="form-stack" style="padding:0 19px 19px">
					<input type="hidden" name="proxy_allocation_id" value={alloc.id} />
					<label class="form-field"><span>New proxy faculty <b>*</b></span>
						<select name="new_faculty_id" required>
							<option value="">Select…</option>
							{#each data.people ?? [] as person (person.id)}<option value={person.id}>{person.full_name} — {person.department_name ?? ''}</option>{/each}
						</select>
					</label>
					<label class="form-field"><span>Remarks</span><input name="remarks" /></label>
					<label class="form-field"><span>Override type (if soft policy exception needed)</span>
						<select name="override_type">
							<option value="">No override</option>
							<option value="Cross Department">Cross Department</option>
							<option value="Cross College">Cross College</option>
							<option value="Subject Eligibility Exception">Subject Eligibility Exception</option>
							<option value="Workload Limit Exceeded">Workload Limit Exceeded</option>
							<option value="Minimum Break Exception">Minimum Break Exception</option>
							<option value="Consecutive Limit Exceeded">Consecutive Limit Exceeded</option>
						</select>
					</label>
					<label class="form-field"><span>Override reason</span><input name="override_reason" placeholder="Required when override selected" /></label>
					<button class="secondary-button" type="submit" style="justify-self:start">Reassign proxy</button>
				</form>
			</section>

			<section class="panel">
				<header class="panel-header"><div><h2>Cancel allocation</h2><p>The requirement returns for reassignment; history is preserved.</p></div></header>
				<form method="POST" action="?/cancel" class="form-stack" style="padding:0 19px 19px">
					<input type="hidden" name="proxy_allocation_id" value={alloc.id} />
					<label class="form-field"><span>Cancellation reason <b>*</b></span><textarea name="reason" required rows="2" minlength="5" placeholder="At least 5 characters"></textarea></label>
					<button class="danger-button" type="submit" style="justify-self:start">Cancel allocation</button>
				</form>
			</section>
		{/if}
	</div>
</div>
