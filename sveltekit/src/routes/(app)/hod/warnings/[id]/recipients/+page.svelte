<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { FileText, Users, Plus, UserRound } from '@lucide/svelte';
	import type { PageData } from './$types';
	import { formatWarningDateTime } from '../../../../../../lib/shared/warnings-utils';

	let { data, form }: { data: PageData; form?: { error?: string } } = $props();
	const { warning, recipients, students, faculty } = data;

	let successMessage = $derived(page.url.searchParams.get('success'));
</script>

<svelte:head>
	<title>Recipients — Warning {warning.warning_number} | SVIT CAMPUS360</title>
</svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">WARNING MANAGEMENT</p>
		<h1>Recipients</h1>
		<p>Warning {warning.warning_number} — add recipients or review existing ones.</p>
	</div>
	<a class="secondary-button" href={`/hod/warnings/${warning.id}`}><FileText size={14} style="margin-right:6px" /> Back to warning</a>
</section>

{#if successMessage}<div class="success success-banner" role="status">{successMessage}</div>{/if}
{#if form?.error}<div class="alert error-banner" role="alert">{form.error}</div>{/if}

<section class="panel">
	<div class="panel-header"><div><h2 style="font-size:13px;margin:0">Current recipients ({recipients.length})</h2><p style="margin:0;font-size:10px">Each recipient tracks acknowledgement, replies and documents independently.</p></div></div>
	<div class="panel-body">
		<table class="manager-table"><thead><tr><th>Recipient</th><th>Code</th><th>Type</th><th class="table-status">Status</th><th>Viewed</th><th>Acknowledged</th><th>Replied</th><th>Resolved</th></tr></thead><tbody>
			{#each recipients as r (r.id)}
				<tr>
					<td><strong>{r.recipient_name}</strong></td>
					<td style="font-size:10px;color:#748198;font-family:ui-monospace">{r.recipient_code ?? '—'}</td>
					<td style="font-size:10px">{r.recipient_type === 'student' ? 'Student' : 'Faculty'}</td>
					<td><span class="status-pill" class:active={r.status === 'resolved'} class:inactive={r.status === 'pending'}>{r.status}</span></td>
					<td>{r.viewed_at ? formatWarningDateTime(r.viewed_at) : '—'}</td>
					<td>{r.acknowledged_at ? formatWarningDateTime(r.acknowledged_at) : '—'}</td>
					<td>{r.replied_at ? formatWarningDateTime(r.replied_at) : '—'}</td>
					<td>{r.resolved_at ? formatWarningDateTime(r.resolved_at) : '—'}</td>
				</tr>
			{/each}
		</tbody></table>
	</div>
</section>

{#if warning.status !== 'resolved' && warning.status !== 'cancelled' && warning.status !== 'archived'}
	<section class="panel">
		<div class="panel-header"><div><h2 style="font-size:13px;margin:0">Add recipients</h2><p style="margin:0;font-size:10px">Select additional students or faculty within this warning's scope.</p></div></div>
		<div class="panel-body">
			<form method="POST" action="?/addRecipients" use:enhance>
				<input type="hidden" name="warning_id" value={warning.id} />
				<label class="form-field span-two"><span>Recipients</span>
					{#each students as s (s.id)}
						<label class="checkbox-field" style="font-size:10px;padding:4px 0">
							<input type="checkbox" name="recipients_json" value={JSON.stringify({ recipient_type: 'student', student_id: s.id, faculty_id: null })} />
							{s.label}
						</label>
					{/each}
					{#each faculty as f (f.id)}
						<label class="checkbox-field" style="font-size:10px;padding:4px 0">
							<input type="checkbox" name="recipients_json" value={JSON.stringify({ recipient_type: 'faculty', student_id: null, faculty_id: f.id })} />
							{f.label}
						</label>
					{/each}
				</label>
				<p class="form-hint" style="margin-top:6px">Multiple checkboxes are collected into the recipient list. Already-added recipients are ignored.</p>
				<div class="form-actions">
					<button class="primary-button" type="submit"><Plus size={14} style="margin-right:6px" /> Add recipients</button>
				</div>
			</form>
		</div>
</section>
{:else}
	<div class="empty-state" style="padding:16px">This warning is closed; recipients can no longer be added.</div>
{/if}

<style>
	.table-status { width: 120px; }
</style>