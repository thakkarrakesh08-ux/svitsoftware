<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { ArrowRight, ArrowLeft, AlertTriangle, FileIcon } from '@lucide/svelte';
	import { renderTemplateClient } from '#lib/warnings';
	import type { PageData } from './$types';

	let { data, form }: { data: PageData; form?: { error?: string; data?: any } } = $props();
	const { recipientType: initialType, categories, severities, templates, students, faculty, settings, departmentId, collegeId } = data;

	let step = $state(1);

	let recipientType = $state(initialType as 'student' | 'faculty');
	let categoryId = $state('');
	let severityId = $state('');
	let templateId = $state('');
	let language = $state('en');
	let warningDate = $state(new Date().toISOString().slice(0, 10));
	let respondBy = $state('');
	let actionDeadline = $state('');
	let reason = $state('');
	let detailedDescription = $state('');
	let requiredAction = $state('');
	let issuerName = $state('');
	let issuerDesignation = $state('');
	let letterSubject = $state('');
	let letterBody = $state('');

	let selectionMode = $state('individual');
	let selectedStudentIds = $state<string[]>([]);
	let selectedFacultyIds = $state<string[]>([]);

	let errorMessage = $state('');
	let submitting = $state(false);

	const defaultDueDays = ((settings as any)?.default_due_days ?? 7);
	const defaultRespondBy = $derived(new Date(Date.now() + defaultDueDays * 86400000).toISOString().slice(0, 10));
	$effect(() => {
		if (!respondBy) respondBy = defaultRespondBy;
	});

	const recipientOptions = $derived(recipientType === 'student' ? students : faculty);
	const categoryOptions = $derived((categories as any[]).filter((c) => (c.recipient_type ?? 'both') === recipientType || (c.recipient_type ?? 'both') === 'both'));
	const templateOptions = $derived((templates as any[]).filter((t) => t.language === language && (!categoryId || t.category_id === categoryId || !t.category_id)));

	function recipientsCount() {
		if (selectionMode === 'entire') return recipientOptions.length;
		return recipientType === 'student' ? selectedStudentIds.length : selectedFacultyIds.length;
	}

	function selectedRecipients() {
		const items: Array<{ recipient_type: string; student_id: string | null; faculty_id: string | null }> = [];
		if (selectionMode === 'entire') {
			for (const r of recipientOptions) items.push({ recipient_type: recipientType, student_id: recipientType === 'student' ? r.id : null, faculty_id: recipientType === 'faculty' ? r.id : null });
		} else if (recipientType === 'student') {
			for (const id of selectedStudentIds) items.push({ recipient_type: 'student', student_id: id, faculty_id: null });
		} else {
			for (const id of selectedFacultyIds) items.push({ recipient_type: 'faculty', student_id: null, faculty_id: id });
		}
		return items;
	}

	function recipientRow(id: string) {
		return (recipientType === 'student' ? students : faculty).find((x) => x.id === id);
	}

	function firstRecipientName() {
		const row = recipientRow((selectedRecipients()[0]?.student_id ?? selectedRecipients()[0]?.faculty_id) ?? '');
		return row ? row.label.split(' (')[0] : '—';
	}

	function firstRecipientCode() {
		const row = recipientRow((selectedRecipients()[0]?.student_id ?? selectedRecipients()[0]?.faculty_id) ?? '');
		return row ? (row.code ?? '—') : '—';
	}

	function findTemplate() {
		return (templates as any[]).find((t) => t.id === templateId);
	}

	function previewBody() {
		return renderTemplateClient(findTemplate()?.body_template ?? '', {
			recipient_name: firstRecipientName(),
			recipient_code: firstRecipientCode(),
			college_name: (data as any).university?.name ?? '—',
			department_name: '—',
			warning_number: 'W-#######',
			warning_date: warningDate,
			category: (categoryOptions.find((c) => c.id === categoryId) ?? {}).name ?? '—',
			severity: (severities as any[]).find((s) => s.id === severityId)?.name ?? '—',
			reason,
			description: detailedDescription,
			required_action: requiredAction,
			response_deadline: respondBy,
			action_deadline: actionDeadline,
			issuer_name: issuerName,
			issuer_designation: issuerDesignation
		});
	}

	function previewSubject() {
		return renderTemplateClient(findTemplate()?.subject_template ?? '', {
			recipient_name: firstRecipientName(),
			recipient_code: firstRecipientCode(),
			college_name: (data as any).university?.name ?? '—',
			department_name: '—',
			warning_number: 'W-#######',
			warning_date: warningDate,
			category: (categoryOptions.find((c) => c.id === categoryId) ?? {}).name ?? '—',
			severity: (severities as any[]).find((s) => s.id === severityId)?.name ?? '—',
			reason,
			description: detailedDescription,
			required_action: requiredAction,
			response_deadline: respondBy,
			action_deadline: actionDeadline,
			issuer_name: issuerName,
			issuer_designation: issuerDesignation
		});
	}

	function nextStep() {
		errorMessage = '';
		if (step === 1) { step = 2; return; }
		if (step === 2) {
			if (!categoryId) { errorMessage = 'Select a warning category.'; return; }
			step = 3; return;
		}
		if (step === 3) {
			if (!severityId) { errorMessage = 'Select a severity level.'; return; }
			step = 4; return;
		}
		if (step === 4) {
			if (recipientsCount() === 0) { errorMessage = 'Select at least one recipient.'; return; }
			step = 5; return;
		}
		if (step === 5) {
			if (!reason || reason.trim().length < 5) { errorMessage = 'Enter a reason (at least 5 characters).'; return; }
			step = 6; return;
		}
		if (step === 6) { step = 7; return; }
	}
	function prevStep() { errorMessage = ''; if (step > 1) step--; }

	function toggleSelection(id: string, checked: boolean) {
		if (recipientType === 'student') {
			if (checked) selectedStudentIds.push(id); else selectedStudentIds = selectedStudentIds.filter((x) => x !== id);
		} else {
			if (checked) selectedFacultyIds.push(id); else selectedFacultyIds = selectedFacultyIds.filter((x) => x !== id);
		}
	}
</script>

<svelte:head>
	<title>Issue warning | SVIT CAMPUS360</title>
</svelte:head>

<section class="page-heading">
	<div>
		<p class="eyebrow">WARNING MANAGEMENT</p>
		<h1>Issue a warning</h1>
		<p>Step {step} of 7 — select recipients, details, then confirm issuance.</p>
	</div>
	<a class="secondary-button" href="/hod/warnings">Back to warnings</a>
</section>

{#if errorMessage}
	<div class="alert error-banner" role="alert">{errorMessage}</div>
{/if}
{#if form?.error}
	<div class="alert error-banner" role="alert">{form.error}</div>
{/if}

<section class="panel">
	<div class="panel-body" style="display:grid;grid-template-columns:minmax(0, 250px) 1fr;gap:16px">
		<aside>
			<div class="panel" style="padding:0"><div class="panel-body">
				<h2 style="font-size:12px;margin:0 0 10px">Progress</h2>
				{#each [1, 2, 3, 4, 5, 6, 7] as s}
					<div style="display:flex;align-items:center;gap:8px;padding:6px 4px;border-radius:8px;background:{s <= step ? '#eaf7f2' : '#f5f7fb'}">
						<div style="width:24px;height:24px;border-radius:50%;display:grid;place-items:center;background:{s <= step ? '#19846c' : '#dfe5ee'};color:#fff;font-size:11px;font-weight:800">{s}</div>
						<div style="font-size:9px;color:{s <= step ? '#17243b' : '#8a96a7'}">{s === 1 ? 'Recipient type' : s === 2 ? 'Category' : s === 3 ? 'Severity' : s === 4 ? 'Recipients' : s === 5 ? 'Details' : s === 6 ? 'Preview' : 'Confirm'}</div>
					</div>
				{/each}
			</div></div>
			<div class="panel" style="margin-top:12px"><div class="panel-body">
				<h2 style="font-size:12px;margin:0 0 10px">Recipients</h2>
				<p style="font-size:10px;color:#748198;margin:0 0 8px">{recipientType === 'student' ? 'Student' : 'Faculty'} · {selectionMode === 'entire' ? 'Entire department' : selectionMode === 'multiple' ? 'Multiple selected' : 'Individual'}</p>
				<p style="font-size:11px;font-weight:700;color:#17243b">{recipientsCount()} recipient(s)</p>
				<p style="font-size:10px;color:#748198">{firstRecipientName()}</p>
			</div></div>
		</aside>

		<main style="padding:18px 19px">
			{#if step === 1}
				<h2 style="font-size:14px;margin:0 0 6px">Step 1 — Select recipient type</h2>
				<p style="font-size:10px;color:#748198;margin-bottom:14px">Choose whether this warning is issued to a student or a faculty member.</p>
				<div class="segmented-toggle">
					<label><input type="radio" name="recipient_type_wizard" value="student" checked={recipientType === 'student'} onchange={() => { recipientType = 'student'; categoryId = ''; severityId = ''; }} /> Student</label>
					<label><input type="radio" name="recipient_type_wizard" value="faculty" checked={recipientType === 'faculty'} onchange={() => { recipientType = 'faculty'; categoryId = ''; severityId = ''; }} /> Faculty</label>
				</div>
				<p class="form-hint" style="margin-top:10px">Only recipients within your authorized department are shown in the next step.</p>
			{:else if step === 2}
				<h2 style="font-size:14px;margin:0 0 6px">Step 2 — Select warning category</h2>
				<p style="font-size:10px;color:#748198;margin-bottom:14px">Pick the dynamic warning category configured for your university.</p>
				<div class="form-stack" style="gap:10px">
					<label class="form-field"><span>Category <b>*</b></span>
						<select name="category_id" bind:value={categoryId} required>
							<option value="">Select category…</option>
							{#each categoryOptions as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
						</select>
					</label>
					{#if categoryId}
						<div class="form-field"><span>Description</span><p style="font-size:10px;color:#748198;margin:2px 0 0">{categoryOptions.find((c) => c.id === categoryId)?.description ?? ''}</p></div>
					{/if}
				</div>
			{:else if step === 3}
				<h2 style="font-size:14px;margin:0 0 6px">Step 3 — Select severity</h2>
				<p style="font-size:10px;color:#748198;margin-bottom:14px">Severity drives the warning colour and default escalation path.</p>
				<div class="form-stack" style="gap:10px">
					<label class="form-field"><span>Severity level <b>*</b></span>
						<select name="severity_id" bind:value={severityId} required>
							<option value="">Select severity…</option>
							{#each severities as s (s.id)}<option value={s.id} style="color:{s.color}">{s.name}</option>{/each}
						</select>
					</label>
					{#if severityId}
						<div class="form-field"><span>Description</span><p style="font-size:10px;color:#748198;margin:2px 0 0">{severities.find((s) => s.id === severityId)?.description ?? ''}</p></div>
					{/if}
				</div>
			{:else if step === 4}
				<h2 style="font-size:14px;margin:0 0 6px">Step 4 — Select recipients</h2>
				<p style="font-size:10px;color:#748198;margin-bottom:14px">Only recipients within your department scope are listed.</p>
				<div class="form-stack" style="gap:10px">
					<label class="form-field"><span>Selection mode</span>
						<div class="segmented-toggle">
							<label><input type="radio" name="mode" value="individual" checked={selectionMode === 'individual'} onchange={() => selectionMode = 'individual'} /> Individual</label>
							<label><input type="radio" name="mode" value="multiple" checked={selectionMode === 'multiple'} onchange={() => selectionMode = 'multiple'} /> Multiple</label>
							<label><input type="radio" name="mode" value="entire" checked={selectionMode === 'entire'} onchange={() => selectionMode = 'entire'} /> Entire department</label>
						</div>
					</label>
					{#if selectionMode === 'multiple'}
						<label class="form-field span-two"><span>Select {recipientType === 'student' ? 'students' : 'faculty members'}</span>
							{#each recipientOptions as r (r.id)}
								<label class="checkbox-field" style="font-size:10px;padding:4px 0">
									<input type="checkbox" value={r.id} checked={recipientType === 'student' ? selectedStudentIds.includes(r.id) : selectedFacultyIds.includes(r.id)} onchange={(e) => { const t = e.target as HTMLInputElement; toggleSelection(r.id, t.checked); }} />
									{r.label}
								</label>
							{/each}
						</label>
					{/if}
				</div>
				{#if recipientOptions.length === 0}
					<div class="empty-state" style="padding:16px">No {recipientType === 'student' ? 'students' : 'faculty members'} found in your department scope.</div>
				{/if}
			{:else if step === 5}
				<h2 style="font-size:14px;margin:0 0 6px">Step 5 — Enter warning details</h2>
				<p style="font-size:10px;color:#748198;margin-bottom:14px">The issued letter is snapshotted with these details; later template changes will not alter it.</p>
				<div class="form-stack" style="gap:10px">
					<label class="form-field"><span>Warning date <b>*</b></span><input type="date" name="warning_date" bind:value={warningDate} /></label>
					<label class="form-field"><span>Response deadline</span><input type="date" name="respond_by" bind:value={respondBy} /></label>
					<label class="form-field"><span>Action deadline</span><input type="date" name="action_deadline" bind:value={actionDeadline} /></label>
					<label class="form-field span-two"><span>Reason <b>*</b></span><textarea name="reason" bind:value={reason} rows="3" placeholder="Why is this warning being issued?"></textarea></label>
					<label class="form-field span-two"><span>Detailed description</span><textarea name="detailed_description" bind:value={detailedDescription} rows="3" placeholder="Further context for the recipient."></textarea></label>
					<label class="form-field span-two"><span>Required action</span><textarea name="required_action" bind:value={requiredAction} rows="2" placeholder="What must the recipient do?"></textarea></label>
					<label class="form-field"><span>Template</span>
						<select name="template_id" bind:value={templateId}>
							<option value="">Default (no template)</option>
							{#each templateOptions as t (t.id)}<option value={t.id}>{t.name}</option>{/each}
						</select>
					</label>
					<label class="form-field"><span>Language</span>
						<select name="language" bind:value={language}>
							<option value="en">English</option>
							<option value="gu">ગુજરાતી (Gujarati)</option>
						</select>
					</label>
					<label class="form-field span-two"><span>Issuer name</span><input name="issuer_name" bind:value={issuerName} placeholder="Your name" /></label>
					<label class="form-field span-two"><span>Issuer designation</span><input name="issuer_designation" bind:value={issuerDesignation} placeholder="Head of Department" /></label>
					<label class="form-field span-two"><span>Letter subject (snapshot)</span><input name="letter_subject" bind:value={letterSubject} placeholder="Auto-filled from template" /></label>
					<label class="form-field span-two"><span>Letter body (snapshot)</span><textarea name="letter_body" bind:value={letterBody} rows="4" placeholder="Auto-filled from template. This snapshot is preserved after issuance."></textarea></label>
				</div>
				<div class="form-actions" style="padding-top:8px">
					<button class="secondary-button" type="button" onclick={() => prevStep()}> <ArrowLeft size={14} style="margin-right:6px" /> Back</button>
					<button class="primary-button" type="button" onclick={() => nextStep()}>Preview letter <ArrowRight size={14} style="margin-left:6px" /></button>
				</div>
			{:else if step === 6}
				<h2 style="font-size:14px;margin:0 0 6px">Step 6 — Preview warning letter</h2>
				<p style="font-size:10px;color:#748198;margin-bottom:14px">Review the letter snapshot before final confirmation.</p>
				<div class="panel" style="padding:14px;border:1px dashed #dfe5ee;background:#fbfcfe">
					<div style="font-size:11px;font-weight:700;color:#748198;margin-bottom:6px">Letter subject</div>
					<div style="font-size:10px;color:#17243b;white-space:pre-wrap;margin-bottom:10px">{previewSubject()}</div>
					<div style="font-size:11px;font-weight:700;color:#748198;margin-bottom:6px">Letter body</div>
					<div style="font-size:10px;color:#17243b;white-space:pre-wrap;line-height:1.6">{previewBody()}</div>
				</div>
				<div class="form-actions" style="padding-top:12px">
					<button class="secondary-button" type="button" onclick={() => prevStep()}> <ArrowLeft size={14} style="margin-right:6px" /> Back</button>
					<button class="primary-button" type="button" onclick={() => { step = 7; }}> <FileIcon size={14} style="margin-right:6px" /> Confirm and issue</button>
				</div>
			{:else if step === 7}
				<h2 style="font-size:14px;margin:0 0 6px">Step 7 — Confirm and issue</h2>
				<p style="font-size:10px;color:#748198;margin-bottom:14px">Confirm the recipient list and details before the warning is issued.</p>
				<div class="panel" style="padding:14px">
					<p style="font-size:10px;color:#748198;margin:0 0 8px"><strong>{recipientsCount()}</strong> recipient(s) will receive this warning.</p>
					<ul style="font-size:10px;color:#46556b;margin:0 0 10px;padding-left:16px;max-height:140px;overflow:auto">
						{#each selectedRecipients() as r}
							<li>{r.student_id ? 'Student' : 'Faculty'}: {recipientRow(r.student_id ?? r.faculty_id ?? '')?.label ?? 'Recipient'}</li>
						{/each}
						{#if recipientsCount() > 10}<li style="color:#748198">…and {recipientsCount() - 10} more</li>{/if}
					</ul>
					<p style="font-size:10px;color:#748198;margin:0"><strong>Category:</strong> {categoryOptions.find((c) => c.id === categoryId)?.name} &nbsp;·&nbsp; <strong>Severity:</strong> {severities.find((s) => s.id === severityId)?.name}</p>
					<p style="font-size:10px;color:#748198;margin:4px 0 0">{warningDate} · Response by {respondBy || '—'} · Action by {actionDeadline || '—'}</p>
				</div>
				<form method="POST" action="?/issue" use:enhance={(e) => async ({ update }) => {
					submitting = true;
					const result = (await update()) as { data?: { warningId?: string } } | undefined;
					submitting = false;
					if (result?.data?.warningId) {
						window.location.href = `/hod/warnings/${result.data.warningId}`;
					}
				}}>
					<input type="hidden" name="title" value={previewSubject()} />
					<input type="hidden" name="reason" value={reason} />
					<input type="hidden" name="category_id" value={categoryId} />
					<input type="hidden" name="severity_id" value={severityId} />
					<input type="hidden" name="template_id" value={templateId} />
					<input type="hidden" name="language" value={language} />
					<input type="hidden" name="warning_date" value={warningDate} />
					<input type="hidden" name="respond_by" value={respondBy} />
					<input type="hidden" name="action_deadline" value={actionDeadline} />
					<input type="hidden" name="issuer_name" value={issuerName} />
					<input type="hidden" name="issuer_designation" value={issuerDesignation} />
					<input type="hidden" name="letter_subject" value={letterSubject || previewSubject()} />
					<input type="hidden" name="letter_body" value={letterBody || previewBody()} />
					<input type="hidden" name="college_id" value={collegeId ?? ''} />
					<input type="hidden" name="department_id" value={departmentId ?? ''} />
					<input type="hidden" name="recipients_json" value={JSON.stringify(selectedRecipients())} />
					<div class="form-actions" style="padding-top:12px">
						<button class="secondary-button" type="button" onclick={() => prevStep()}> <ArrowLeft size={14} style="margin-right:6px" /> Back</button>
						<button class="primary-button" type="submit" disabled={submitting}>{submitting ? 'Issuing…' : 'Confirm and issue warning'}<AlertTriangle size={14} style="margin-left:6px" /></button>
					</div>
				</form>
			{/if}
		</main>
	</div>
</section>