<script lang="ts">
	import { CalendarRange, MessageSquareWarning, Send, Trash2, Upload } from '@lucide/svelte';
	import LeaveDetailView from '../../../../../lib/components/leave/LeaveDetailView.svelte';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
	const app = $derived(data.application);
	const sessionOptions = [
		['full_day', 'Full day'],
		['first_half', data.settingsLabels.firstHalf],
		['second_half', data.settingsLabels.secondHalf]
	] as const;
</script>

<svelte:head><title>Leave {app.leave_application_number} | SVIT CAMPUS360</title><meta name="description" content="Leave application details, approvals, documents and audit history." /></svelte:head>

<LeaveDetailView {data} basePath="/faculty/leave" backLabel="Back to my leave" {form} firstHalfLabel={data.settingsLabels.firstHalf} secondHalfLabel={data.settingsLabels.secondHalf} />

{#if data.isApplicant}
	<div class="content-grid" style="margin-top:16px">
		<div style="display:grid;gap:16px;align-content:start">
			{#if app.status === 'clarification_requested'}
				<section class="panel">
					<header class="panel-header"><div><h2>Clarification requested</h2><p>An approver returned this application. Reply below — it goes back to the same approval step.</p></div></header>
					<form method="POST" action="?/clarification" class="form-stack">
						<input type="hidden" name="application_id" value={app.id} />
						<label class="form-field"><span>Clarification response *</span><textarea name="clarification_text" required rows="3" placeholder="Explain / attach details requested by the approver"></textarea></label>
						<button class="primary-button" type="submit"><MessageSquareWarning size={14} /> Submit clarification</button>
					</form>
				</section>
			{/if}

			{#if app.status === 'pending'}
				<section class="panel">
					<header class="panel-header"><div><h2>Modify pending leave</h2><p>Dates/sessions/reason can be changed only while pending and before any approval step is approved. Days are recalculated server-side.</p></div></header>
					<form method="POST" action="?/amend" class="form-stack">
						<input type="hidden" name="application_id" value={app.id} />
						<div class="fields-grid">
							<label class="form-field"><span>From date</span><input type="date" name="from_date" value={app.from_date} /></label>
							<label class="form-field"><span>To date</span><input type="date" name="to_date" value={app.to_date} /></label>
							<label class="form-field"><span>Start session</span>
								<select name="start_session">{#each sessionOptions as [v, l] (v)}<option value={v} selected={app.start_session === v}>{l}</option>{/each}</select>
							</label>
							<label class="form-field"><span>End session</span>
								<select name="end_session">{#each sessionOptions as [v, l] (v)}<option value={v} selected={app.end_session === v}>{l}</option>{/each}</select>
							</label>
							<label class="form-field span-two"><span>Reason</span><textarea name="reason" rows="2">{app.reason}</textarea></label>
						</div>
						<button class="secondary-button" type="submit"><CalendarRange size={14} /> Save changes</button>
					</form>
				</section>
			{/if}
		</div>

		<div style="display:grid;gap:16px;align-content:start">
			{#if app.status === 'pending' || app.status === 'clarification_requested'}
				<section class="panel">
					<header class="panel-header"><div><h2>Upload documents</h2><p>Private storage. Required when policy asks for a supporting document.</p></div></header>
					<form method="POST" action="?/upload" enctype="multipart/form-data" class="form-stack">
						<input type="hidden" name="application_id" value={app.id} />
						<label class="form-field"><span>Files</span><input type="file" name="documents" multiple required accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.txt,.zip" /></label>
						<button class="secondary-button" type="submit"><Upload size={14} /> Upload document(s)</button>
					</form>
				</section>
			{/if}

			{#if app.status === 'pending' || app.status === 'clarification_requested'}
				<section class="panel">
					<header class="panel-header"><div><h2>Cancel this application</h2><p>No balance has been debited yet; cancelling releases the pending reservation.</p></div></header>
					<form method="POST" action="?/cancel" class="form-stack" onsubmit={(e) => { if (!confirm('Cancel this leave application?')) e.preventDefault(); }}>
						<input type="hidden" name="application_id" value={app.id} />
						<label class="form-field"><span>Reason</span><input name="reason" placeholder="Optional reason" /></label>
						<button class="danger-button" type="submit"><Trash2 size={14} /> Cancel application</button>
					</form>
				</section>
			{/if}

			{#if app.status === 'approved'}
				<section class="panel">
					<header class="panel-header"><div><h2>Request cancellation</h2><p>Approved leave cancellation needs approver decision. On approval, units are credited back via a reversal ledger entry.</p></div></header>
					<form method="POST" action="?/requestCancellation" class="form-stack">
						<input type="hidden" name="application_id" value={app.id} />
						<label class="form-field"><span>Reason *</span><textarea name="reason" required rows="2"></textarea></label>
						<button class="secondary-button" type="submit"><Send size={14} /> Request cancellation</button>
					</form>
				</section>
			{/if}
		</div>
	</div>
{/if}
