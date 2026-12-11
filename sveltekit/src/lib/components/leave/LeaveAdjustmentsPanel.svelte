<script lang="ts">
	import { CheckCircle2, Plus } from '@lucide/svelte';

	type Props = {
		people: any[];
		types: any[];
		adjustments: any[];
		currentUserId: string;
		canRequest?: boolean;
		canDecide?: boolean;
		form?: any;
		actionBase: string;
	};
	let { people, types, adjustments, currentUserId, canRequest = true, canDecide = true, form, actionBase }: Props = $props();
</script>

{#if form?.error}<div class="alert error-banner" role="alert">{form.error}</div>{/if}
{#if form?.success}<div class="success error-banner" role="status">Saved.</div>{/if}

<section class="panel">
	<header class="panel-header"><div><h2>Balance adjustments</h2><p>Manual credit/debit/encashment always needs a request and a separate approval — the requester cannot approve their own request. Every decision writes an immutable ledger entry.</p></div></header>

	{#if canRequest}
		<form method="POST" action={`${actionBase}?/adjustmentRequest`} class="form-stack">
			<div class="fields-grid">
				<label class="form-field"><span>Faculty *</span>
					<select name="faculty_id" required>
						<option value="">Select faculty</option>
						{#each people as p (p.id)}<option value={p.id}>{p.full_name}{p.employee_code ? ` (${p.employee_code})` : ''}</option>{/each}
					</select>
				</label>
				<label class="form-field"><span>Leave type *</span>
					<select name="leave_type_id" required>
						<option value="">Select leave type</option>
						{#each types as t (t.id)}<option value={t.id}>{t.leave_code} — {t.leave_name}</option>{/each}
					</select>
				</label>
				<label class="form-field"><span>Type *</span>
					<select name="adjustment_type" required>
						<option value="credit">Manual credit</option>
						<option value="debit">Manual debit</option>
						<option value="encashment">Encashment</option>
					</select>
				</label>
				<label class="form-field"><span>Units (days) *</span><input type="number" name="units" required min="0.5" step="0.5" placeholder="e.g. 2" /></label>
				<label class="form-field span-two"><span>Reason *</span><input name="reason" required placeholder="Why is this adjustment needed?" /></label>
			</div>
			<button class="primary-button" type="submit"><Plus size={14} /> Request adjustment</button>
		</form>
	{/if}

	{#if adjustments.length}
		<div class="table-wrap"><table class="manager-table"><thead><tr><th>Faculty</th><th>Leave</th><th>Type</th><th>Units</th><th>Reason</th><th>Status</th><th>Requested / decided by</th>{#if canDecide}<th>Decision</th>{/if}</tr></thead><tbody>
			{#each adjustments as a (a.id)}
				<tr>
					<td>{a.faculty_name}</td>
					<td>{a.leave_type_name}</td>
					<td style="text-transform:capitalize">{a.adjustment_type}</td>
					<td>{a.units}</td>
					<td>{a.reason}<small class="cell-subtitle">{a.decision_remarks ?? ''}</small></td>
					<td><span class="status-pill {a.status === 'approved' ? 'active' : a.status === 'rejected' ? 'danger' : 'pending'}">{a.status}</span></td>
					<td>{a.requested_by_name}{#if a.approved_by_name}<small class="cell-subtitle">decided by {a.approved_by_name}</small>{/if}</td>
					{#if canDecide}
						<td>
							{#if a.status === 'pending' && a.requested_by !== currentUserId}
								<form method="POST" action={`${actionBase}?/adjustmentDecide`} class="inline-form">
									<input type="hidden" name="adjustment_id" value={a.id} />
									<select name="decision" required style="min-width:110px">
										<option value="approve">Approve</option>
										<option value="reject">Reject</option>
									</select>
									<input name="remarks" placeholder="Remarks (required to reject)" style="min-width:140px" />
									<button class="secondary-button" type="submit"><CheckCircle2 size={13} /> Decide</button>
								</form>
							{:else if a.status === 'pending'}
								<small>Waiting for another admin (you requested this)</small>
							{:else}
								— 
							{/if}
						</td>
					{/if}
				</tr>
			{/each}
		</tbody></table></div>
	{:else}
		<div class="empty-state"><strong>No adjustments</strong>Adjustment requests in your scope will appear here.</div>
	{/if}
</section>
