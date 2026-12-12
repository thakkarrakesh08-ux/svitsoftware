<script lang="ts">
	import { Pencil, ShieldCheck, Trash2 } from '@lucide/svelte';
	import { page } from '$app/state';
	import { DOCUMENT_TYPES, STUDENT_STATUSES, studentStatusLabel } from '#lib/students';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let student = $derived(data.detail.student);
	let successMessage = $derived(page.url.searchParams.get('success'));

	function successText(value: string | null) {
		switch (value) {
			case 'created': return 'Student created.';
			case 'updated': return 'Student details saved.';
			case 'photo': return 'Photo uploaded.';
			case 'document': return 'Document uploaded.';
			case 'document-verified': return 'Document verification updated.';
			case 'document-deleted': return 'Document deleted.';
			case 'address': return 'Address saved.';
			case 'guardian': return 'Guardian saved.';
			default: return '';
		}
	}

	function text(value: unknown) {
		return value === null || value === undefined || value === '' ? '—' : String(value);
	}
	function fieldRow(label: string, value: unknown) {
		return { label, value: text(value) };
	}
	let personalFields = $derived([
		fieldRow('Student code', student.student_code),
		fieldRow('Roll number', student.roll_number),
		fieldRow('Enrollment number', student.enrollment_number),
		fieldRow('Date of birth', student.date_of_birth),
		fieldRow('Gender', student.gender),
		fieldRow('Blood group', student.blood_group),
		fieldRow('Category', student.category),
		fieldRow('Religion', student.religion),
		fieldRow('Nationality', student.nationality),
		fieldRow('Personal email', student.personal_email),
		fieldRow('Mobile', student.mobile_number),
		fieldRow('Alternate mobile', student.alternate_mobile),
		fieldRow('Admission date', student.admission_date),
		fieldRow('Admission year', student.admission_year),
		fieldRow('Remarks', student.remarks)
	]);
	let placementFields = $derived([
		fieldRow('College', data.detail.lookups.college),
		fieldRow('Department', data.detail.lookups.department),
		fieldRow('Programme', data.detail.lookups.programme),
		fieldRow('Branch', data.detail.lookups.branch),
		fieldRow('Semester', data.detail.lookups.semester),
		fieldRow('Division', data.detail.lookups.division),
		fieldRow('Academic year', data.detail.lookups.academicYear)
	]);
</script>

<svelte:head>
	<title>{student.full_name} | SVIT CAMPUS360</title>
</svelte:head>

<a class="back-link" href="/admin/students">← Back to students</a>

<section class="page-heading">
	<div>
		<p class="eyebrow">STUDENT PROFILE</p>
		<h1>{student.full_name}</h1>
		<p>{studentStatusLabel(student.status)} · Roll {text(student.roll_number)} · {data.detail.lookups.branch ?? ''}</p>
	</div>
	<div class="heading-actions">
		<a class="secondary-button" href={`/admin/students/${student.id}/edit`}><Pencil size={15} /> Edit profile</a>
		<form method="POST" action="?/deleteStudent" onsubmit={(e) => { if (!window.confirm('Delete this student record permanently?')) e.preventDefault(); }}>
			<input type="hidden" name="id" value={student.id} />
			<button class="danger-button" type="submit"><Trash2 size={15} /> Delete</button>
		</form>
	</div>
</section>

{#if form?.error}<div class="alert error-banner" role="alert">{form.error}</div>{/if}
{#if successMessage}<div class="success error-banner" role="status">{successText(successMessage)}</div>{/if}

<div class="college-detail-grid">
	<div style="display:grid;gap:15px">
		<section class="panel college-overview">
			<div class="detail-branding">
				{#if data.detail.photoUrl}<img src={data.detail.photoUrl} alt="" />{:else}<span class="avatar" style="width:56px;height:56px">{student.full_name.split(/\s+/).slice(0, 2).map((p: string) => p[0]).join('')}</span>{/if}
				<div><p class="eyebrow">PERSONAL DETAILS</p><h2>{student.full_name}</h2><small>{text(student.personal_email)} · {text(student.mobile_number)}</small></div>
				<span class="status-pill active">{studentStatusLabel(student.status)}</span>
			</div>
			<div class="detail-fields">
				{#each personalFields as field (field.label)}<div><small>{field.label}</small><strong>{field.value}</strong></div>{/each}
			</div>
		</section>

		<section class="panel">
			<header class="panel-header"><div><h2>Academic placement</h2></div></header>
			<div class="detail-fields">
				{#each placementFields as field (field.label)}<div><small>{field.label}</small><strong>{field.value}</strong></div>{/each}
			</div>
		</section>

		<section class="panel">
			<header class="panel-header"><div><h2>Addresses</h2><p>Permanent and current addresses on record.</p></div></header>
			{#if data.detail.addresses.length}
				<div class="table-wrap"><table class="manager-table"><thead><tr><th>Type</th><th>Address</th><th>City / State / PIN</th></tr></thead><tbody>
					{#each data.detail.addresses as address (String(address.id))}
						<tr><td>{text(address.address_type)}</td><td>{text(address.address_line_1)} {text(address.address_line_2)}</td><td>{text(address.city)}, {text(address.state)} — {text(address.pin_code)}</td></tr>
					{/each}
				</tbody></table></div>
			{:else}<div class="empty-state">No address saved yet. Add one below.</div>{/if}
			<form method="POST" action="?/saveAddress" class="form-stack" style="padding:0 19px 19px">
				<input type="hidden" name="student_id" value={student.id} />
				<div class="fields-grid">
					<label class="form-field"><span>Type</span><select name="address_type"><option value="permanent">Permanent</option><option value="current">Current</option></select></label>
					<label class="form-field"><span>Address line 1 *</span><input name="address_line_1" required /></label>
					<label class="form-field"><span>Address line 2</span><input name="address_line_2" /></label>
					<label class="form-field"><span>City *</span><input name="city" required /></label>
					<label class="form-field"><span>District</span><input name="district" /></label>
					<label class="form-field"><span>State *</span><input name="state" required /></label>
					<label class="form-field"><span>PIN code</span><input name="pin_code" /></label>
				</div>
				<button class="secondary-button" type="submit" style="justify-self:start">Save address</button>
			</form>
		</section>

		<section class="panel">
			<header class="panel-header"><div><h2>Guardians</h2></div></header>
			{#if data.detail.guardians.length}
				<div class="table-wrap"><table class="manager-table"><thead><tr><th>Name</th><th>Relation</th><th>Mobile</th><th>Email</th></tr></thead><tbody>
					{#each data.detail.guardians as guardian (String(guardian.id))}
						<tr><td>{text(guardian.full_name)}</td><td>{text(guardian.relation)}</td><td>{text(guardian.mobile_number)}</td><td>{text(guardian.email)}</td></tr>
					{/each}
				</tbody></table></div>
			{:else}<div class="empty-state">No guardian saved yet. Add one below.</div>{/if}
			<form method="POST" action="?/saveGuardian" class="form-stack" style="padding:0 19px 19px">
				<input type="hidden" name="student_id" value={student.id} />
				<div class="fields-grid">
					<label class="form-field"><span>Guardian name *</span><input name="full_name" required /></label>
					<label class="form-field"><span>Relation</span><input name="relation" placeholder="Father / Mother / Guardian" /></label>
					<label class="form-field"><span>Mobile *</span><input name="mobile_number" required /></label>
					<label class="form-field"><span>Email</span><input type="email" name="email" /></label>
					<label class="form-field"><span>Occupation</span><input name="occupation" /></label>
					<label class="form-field"><span>Address</span><input name="address" /></label>
				</div>
				<button class="secondary-button" type="submit" style="justify-self:start">Add guardian</button>
			</form>
		</section>
	</div>

	<div style="display:grid;gap:15px">
		<section class="panel">
			<header class="panel-header"><div><h2>Photo</h2></div></header>
			<form method="POST" action="?/uploadPhoto" enctype="multipart/form-data" class="form-stack" style="padding:0 19px 19px">
				<input type="hidden" name="id" value={student.id} />
				<label class="form-field"><span>Upload photo (max 5 MB)</span><input type="file" name="photo" accept="image/png,image/jpeg,image/webp" required /></label>
				<button class="secondary-button" type="submit">Upload photo</button>
			</form>
		</section>

		<section class="panel">
			<header class="panel-header"><div><h2>Change status</h2><p>Writes to status history through the database RPC.</p></div></header>
			<form method="POST" action="?/changeStatus" class="form-stack" style="padding:0 19px 19px">
				<input type="hidden" name="student_ids" value={student.id} />
				<div class="fields-grid">
					<label class="form-field"><span>New status</span>
						<select name="status" value={student.status}>
							{#each STUDENT_STATUSES as status (status.value)}<option value={status.value}>{status.label}</option>{/each}
						</select>
					</label>
					<label class="form-field"><span>Effective date</span><input type="date" name="effective_date" /></label>
					<label class="form-field span-two"><span>Reason</span><input name="reason" /></label>
				</div>
				<button class="primary-button" type="submit">Change status</button>
			</form>
		</section>

		<section class="panel">
			<header class="panel-header"><div><h2>Documents</h2><p>Private storage; downloads use signed URLs.</p></div></header>
			{#if data.detail.documents.length}
				<div style="display:grid">
					{#each data.detail.documents as document (document.id)}
						<div class="notification-item" style="padding:11px 19px">
							<div style="flex:1;min-width:0">
								<strong>{document.document_name}</strong>
								<p>{document.document_type}{document.is_verified ? ' · Verified' : ' · Not verified'}{document.file_name ? ` · ${document.file_name}` : ''}</p>
							</div>
							{#if document.signedUrl}<a class="secondary-button" href={document.signedUrl} target="_blank" rel="noreferrer">View</a>{/if}
							<form method="POST" action="?/verifyDocument">
								<input type="hidden" name="student_id" value={student.id} />
								<input type="hidden" name="document_id" value={document.id} />
								<input type="hidden" name="verified" value={String(!document.is_verified)} />
								<button class="icon-button" type="submit" title={document.is_verified ? 'Mark unverified' : 'Mark verified'}><ShieldCheck size={15} /></button>
							</form>
							<form method="POST" action="?/deleteDocument" onsubmit={(e) => { if (!window.confirm('Delete this document?')) e.preventDefault(); }}>
								<input type="hidden" name="student_id" value={student.id} />
								<input type="hidden" name="document_id" value={document.id} />
								<button class="icon-button" type="submit" title="Delete document"><Trash2 size={15} /></button>
							</form>
						</div>
					{/each}
				</div>
			{:else}<div class="empty-state">No documents uploaded yet.</div>{/if}
			<form method="POST" action="?/uploadDocument" enctype="multipart/form-data" class="form-stack" style="padding:0 19px 19px">
				<input type="hidden" name="id" value={student.id} />
				<div class="fields-grid">
					<label class="form-field"><span>Document type</span>
						<select name="document_type" required>
							{#each DOCUMENT_TYPES as type (type.value)}<option value={type.value}>{type.label}</option>{/each}
						</select>
					</label>
					<label class="form-field"><span>Display name *</span><input name="document_name" required /></label>
					<label class="form-field span-two"><span>File (max 10 MB)</span><input type="file" name="file" required /></label>
				</div>
				<button class="secondary-button" type="submit">Upload document</button>
			</form>
		</section>

		<section class="panel detail-audit">
			<header class="panel-header"><div><h2>Status history</h2></div></header>
			<div class="panel-body">
				{#if data.detail.statusHistory.length}
					<div class="audit-list">
						{#each data.detail.statusHistory as entry (String(entry.id))}
							<div class="audit-item"><div class="audit-copy"><strong>{text(entry.new_status)}</strong><small>{text(entry.reason)}</small></div><time>{text(entry.created_at)}</time></div>
						{/each}
					</div>
				{:else}<p class="muted">No status changes recorded.</p>{/if}
			</div>
		</section>
	</div>
</div>
