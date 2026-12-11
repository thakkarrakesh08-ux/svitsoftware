import { fail, redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { assertSameOrigin, requireSuperAdmin } from './admin';
import {
	documentUploadSchema,
	formValues,
	promotionSchema,
	studentEditFields,
	studentEditSchema,
	studentFormFields,
	studentRegistrationSchema,
	studentStatusSchema,
	transferSchema
} from './student-schemas';

type DbError = { code?: string; message: string; details?: string | null };

export function studentErrorMessage(error: DbError) {
	switch (error.code) {
		case '23505':
			return 'A student with this code, enrollment number or roll number already exists in the selected scope.';
		case '23503':
			return 'A selected college, branch, semester or division is missing or belongs to another scope.';
		case '23514':
			return 'The database rejected these details. Check the academic placement and values.';
		case '42501':
			return 'You do not have permission to manage students in this scope.';
		case '22023':
			return 'The request was incomplete. Select the required records and try again.';
		case '42P01':
			return 'The Phase 5 migration has not been applied. Apply 202612090012_phase5_student_management.sql first.';
		default:
			return error.message || 'Unable to save the student record.';
	}
}

function cleanRecord(record: Record<string, unknown>) {
	const cleaned: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(record)) {
		if (value === '') continue;
		cleaned[key] = value;
	}
	return cleaned;
}

function studentId(value: unknown) {
	const id = String(value ?? '').trim();
	return /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

export function parseJsonColumn(value: string | undefined, fallback: unknown) {
	if (!value) return fallback;
	try {
		return JSON.parse(value) as unknown;
	} catch {
		return fallback;
	}
}

function buildStudentPayload(data: Record<string, unknown>) {
	const payload: Record<string, unknown> = {
		university_id: data.university_id,
		college_id: data.college_id,
		department_id: data.department_id || null,
		programme_id: data.programme_id || null,
		branch_id: data.branch_id,
		current_semester_id: data.current_semester_id || null,
		current_division_id: data.current_division_id || null,
		academic_year_id: data.academic_year_id || null,
		full_name: data.full_name,
		enrollment_number: data.enrollment_number || null,
		roll_number: data.roll_number,
		student_code: data.student_code || null,
		date_of_birth: data.date_of_birth || null,
		gender: data.gender || null,
		blood_group: data.blood_group || null,
		category: data.category || null,
		religion: data.religion || null,
		nationality: data.nationality || null,
		aadhaar_number: data.aadhaar_number || null,
		personal_email: data.personal_email || null,
		mobile_number: data.mobile_number || null,
		alternate_mobile: data.alternate_mobile || null,
		admission_date: data.admission_date || null,
		admission_year: data.admission_year || null,
		status: data.status || 'active',
		remarks: data.remarks || null,
		photo_path: data.photo_path || null
	};
	return payload;
}

export async function createStudentAction(event: RequestEvent) {
	assertSameOrigin(event);
	const context = await requireSuperAdmin(event);
	const formData = await event.request.formData();
	const values = formValues(formData, studentFormFields);
	const parsed = studentRegistrationSchema.safeParse({ ...values, university_id: context.university.id });

	if (!parsed.success) {
		return fail(400, {
			error: parsed.error.issues[0]?.message ?? 'Check the student details.',
			values
		});
	}

	const data = parsed.data as Record<string, unknown>;
	const address = cleanRecord({
		address_type: 'permanent',
		address_line_1: data.address_line_1,
		address_line_2: data.address_line_2,
		city: data.city,
		district: data.district,
		state: data.state,
		country: data.country || 'India',
		pin_code: data.pin_code
	});
	const guardian = cleanRecord({
		relation: data.guardian_relation,
		full_name: data.guardian_full_name,
		occupation: data.guardian_occupation,
		qualification: data.guardian_qualification,
		annual_income: data.guardian_annual_income,
		email: data.guardian_email,
		mobile_number: data.guardian_mobile,
		alternate_mobile: data.guardian_alternate_mobile,
		address: data.guardian_address,
		is_primary: true
	});
	const admission = cleanRecord({
		admission_number: data.admission_number,
		admission_date: data.admission_date,
		admission_type: data.admission_type,
		quota: data.quota,
		entrance_exam: data.entrance_exam,
		entrance_roll_number: data.entrance_roll_number,
		entrance_score: data.entrance_score,
		previous_institution: data.previous_institution,
		previous_board: data.previous_board,
		previous_percentage: data.previous_percentage,
		admission_status: data.admission_status || 'confirmed'
	});

	const result = await context.supabase.rpc('register_student', {
		p_student: buildStudentPayload(data),
		p_address: Object.keys(address).length > 1 ? address : null,
		p_guardian: Object.keys(guardian).length > 1 ? guardian : null,
		p_admission: Object.keys(admission).length > 1 ? admission : null
	});

	if (result.error) {
		console.error(`Unable to register student: ${result.error.message}`);
		return fail(result.error.code === '23505' ? 409 : 400, {
			error: studentErrorMessage(result.error),
			values
		});
	}

	const payload = (result.data ?? {}) as { id?: string };
	if (!payload.id) {
		return fail(500, { error: 'The student was saved but no identifier was returned.', values });
	}

	await maybeUploadPhoto(event, context.supabase, payload.id, formData);

	redirect(303, `/admin/students/${payload.id}?success=created`);
}

export async function updateStudentAction(event: RequestEvent) {
	assertSameOrigin(event);
	const context = await requireSuperAdmin(event);
	const formData = await event.request.formData();
	const id = studentId(formData.get('id'));
	const values = formValues(formData, studentEditFields);
	if (!id) return fail(400, { error: 'Invalid student identifier.', values });

	const parsed = studentEditSchema.safeParse(values);
	if (!parsed.success) {
		return fail(400, {
			error: parsed.error.issues[0]?.message ?? 'Check the student details.',
			values
		});
	}

	const record = cleanRecord(parsed.data as Record<string, unknown>);
	const result = await context.supabase
		.from('students')
		.update(record)
		.eq('id', id)
		.eq('university_id', context.university.id)
		.select('id')
		.maybeSingle();

	if (result.error) {
		console.error(`Unable to update student: ${result.error.message}`);
		return fail(result.error.code === '23505' ? 409 : 400, {
			error: studentErrorMessage(result.error),
			values
		});
	}
	if (!result.data) return fail(404, { error: 'Student not found in this university.', values });

	await maybeUploadPhoto(event, context.supabase, id, formData);

	redirect(303, `/admin/students/${id}?success=updated`);
}

async function maybeUploadPhoto(
	_event: RequestEvent,
	supabase: Awaited<ReturnType<typeof requireSuperAdmin>>['supabase'],
	studentId: string,
	formData: FormData
) {
	const file = formData.get('photo');
	if (!(file instanceof File) || file.size === 0) return;
	const extension = mediaExtension(file);
	if (!extension) return;
	const path = `${studentId}/avatar.${extension}`;
	const upload = await supabase.storage.from('student-photos').upload(path, file, {
		contentType: file.type,
		upsert: true
	});
	if (upload.error) {
		console.error(`Unable to upload student photo: ${upload.error.message}`);
		return;
	}
	await supabase.from('students').update({ photo_path: path }).eq('id', studentId);
}

function mediaExtension(file: File) {
	if (file.size > 5 * 1024 * 1024) return null;
	if (file.type === 'image/png') return 'png';
	if (file.type === 'image/jpeg') return 'jpg';
	if (file.type === 'image/webp') return 'webp';
	return null;
}

export async function deleteStudentAction(event: RequestEvent) {
	assertSameOrigin(event);
	const context = await requireSuperAdmin(event);
	const formData = await event.request.formData();
	const id = studentId(formData.get('id'));
	if (!id) return fail(400, { error: 'Invalid student identifier.' });

	const result = await context.supabase
		.from('students')
		.delete()
		.eq('id', id)
		.eq('university_id', context.university.id)
		.select('id')
		.maybeSingle();
	if (result.error) return fail(500, { error: studentErrorMessage(result.error) });
	if (!result.data) return fail(404, { error: 'Student not found in this university.' });
	redirect(303, '/admin/students?success=deleted');
}

export async function uploadPhotoAction(event: RequestEvent) {
	assertSameOrigin(event);
	const context = await requireSuperAdmin(event);
	const formData = await event.request.formData();
	const id = studentId(formData.get('id'));
	const file = formData.get('photo');
	if (!id) return fail(400, { error: 'Invalid student identifier.' });
	if (!(file instanceof File) || file.size === 0) {
		return fail(400, { error: 'Choose a photo to upload.' });
	}
	const extension = mediaExtension(file);
	if (!extension) {
		return fail(400, { error: 'Upload a PNG, JPEG or WebP image smaller than 5 MB.' });
	}
	const path = `${id}/avatar.${extension}`;
	const upload = await context.supabase.storage.from('student-photos').upload(path, file, {
		contentType: file.type,
		upsert: true
	});
	if (upload.error) return fail(400, { error: `Unable to upload photo: ${upload.error.message}` });
	const result = await context.supabase
		.from('students')
		.update({ photo_path: path })
		.eq('id', id)
		.eq('university_id', context.university.id)
		.select('id')
		.maybeSingle();
	if (result.error) return fail(500, { error: studentErrorMessage(result.error) });
	if (!result.data) return fail(404, { error: 'Student not found in this university.' });
	redirect(303, `/admin/students/${id}?success=photo`);
}

export async function uploadDocumentAction(event: RequestEvent) {
	assertSameOrigin(event);
	const context = await requireSuperAdmin(event);
	const formData = await event.request.formData();
	const id = studentId(formData.get('id'));
	const file = formData.get('file');
	if (!id) return fail(400, { error: 'Invalid student identifier.' });
	if (!(file instanceof File) || file.size === 0) {
		return fail(400, { error: 'Choose a document to upload.' });
	}
	if (file.size > 10 * 1024 * 1024) {
		return fail(400, { error: 'Documents must be smaller than 10 MB.' });
	}
	const parsed = documentUploadSchema.safeParse({
		document_type: formData.get('document_type'),
		document_name: formData.get('document_name'),
		remarks: formData.get('remarks')
	});
	if (!parsed.success) {
		return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the document details.' });
	}
	const safeName = (file.name || 'document')
		.replace(/[^A-Za-z0-9._-]+/g, '-')
		.slice(-80);
	const path = `${id}/${parsed.data.document_type}/${Date.now()}-${safeName}`;
	const upload = await context.supabase.storage.from('student-documents').upload(path, file, {
		contentType: file.type,
		upsert: false
	});
	if (upload.error) {
		return fail(400, { error: `Unable to upload document: ${upload.error.message}` });
	}
	const result = await context.supabase.from('student_documents').insert({
		student_id: id,
		document_type: parsed.data.document_type,
		document_name: parsed.data.document_name,
		file_path: path,
		file_name: file.name,
		mime_type: file.type,
		file_size: file.size,
		remarks: parsed.data.remarks || null
	});
	if (result.error) {
		await context.supabase.storage.from('student-documents').remove([path]);
		return fail(500, { error: studentErrorMessage(result.error) });
	}
	redirect(303, `/admin/students/${id}?success=document`);
}

export async function verifyDocumentAction(event: RequestEvent) {
	assertSameOrigin(event);
	const context = await requireSuperAdmin(event);
	const formData = await event.request.formData();
	const studentIdValue = studentId(formData.get('student_id'));
	const documentId = studentId(formData.get('document_id'));
	const verified = String(formData.get('verified') ?? 'true') === 'true';
	if (!studentIdValue || !documentId) return fail(400, { error: 'Invalid document request.' });
	const result = await context.supabase
		.from('student_documents')
		.update({
			is_verified: verified,
			verified_by: verified ? context.user.id : null,
			verified_at: verified ? new Date().toISOString() : null
		})
		.eq('id', documentId)
		.eq('student_id', studentIdValue)
		.select('id')
		.maybeSingle();
	if (result.error) return fail(500, { error: studentErrorMessage(result.error) });
	if (!result.data) return fail(404, { error: 'Document not found.' });
	redirect(303, `/admin/students/${studentIdValue}?success=document-verified`);
}

export async function deleteDocumentAction(event: RequestEvent) {
	assertSameOrigin(event);
	const context = await requireSuperAdmin(event);
	const formData = await event.request.formData();
	const studentIdValue = studentId(formData.get('student_id'));
	const documentId = studentId(formData.get('document_id'));
	if (!studentIdValue || !documentId) return fail(400, { error: 'Invalid document request.' });
	const existing = await context.supabase
		.from('student_documents')
		.select('file_path')
		.eq('id', documentId)
		.eq('student_id', studentIdValue)
		.maybeSingle();
	if (existing.error) return fail(500, { error: studentErrorMessage(existing.error) });
	const path = existing.data?.file_path ? String(existing.data.file_path) : null;
	const result = await context.supabase
		.from('student_documents')
		.delete()
		.eq('id', documentId)
		.eq('student_id', studentIdValue);
	if (result.error) return fail(500, { error: studentErrorMessage(result.error) });
	if (path) await context.supabase.storage.from('student-documents').remove([path]);
	redirect(303, `/admin/students/${studentIdValue}?success=document-deleted`);
}

export async function changeStatusAction(event: RequestEvent) {
	assertSameOrigin(event);
	const context = await requireSuperAdmin(event);
	const formData = await event.request.formData();
	const parsed = studentStatusSchema.safeParse({
		student_ids: formData.get('student_ids'),
		status: formData.get('status'),
		reason: formData.get('reason'),
		effective_date: formData.get('effective_date')
	});
	if (!parsed.success) {
		return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the status change.' });
	}
	const result = await context.supabase.rpc('change_student_status', {
		p_student_ids: parsed.data.student_ids,
		p_status: parsed.data.status,
		p_reason: parsed.data.reason || null,
		p_effective_date: parsed.data.effective_date || null
	});
	if (result.error) return fail(400, { error: studentErrorMessage(result.error) });
	redirect(303, '/admin/students?success=status');
}

export async function promoteAction(event: RequestEvent) {
	assertSameOrigin(event);
	const context = await requireSuperAdmin(event);
	const formData = await event.request.formData();
	const parsed = promotionSchema.safeParse({
		student_ids: formData.get('student_ids'),
		target_semester_id: formData.get('target_semester_id'),
		target_division_id: formData.get('target_division_id'),
		target_academic_year_id: formData.get('target_academic_year_id'),
		effective_date: formData.get('effective_date'),
		remarks: formData.get('remarks')
	});
	if (!parsed.success) {
		return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the promotion details.' });
	}
	const result = await context.supabase.rpc('promote_students', {
		p_student_ids: parsed.data.student_ids,
		p_target_semester_id: parsed.data.target_semester_id,
		p_target_division_id: parsed.data.target_division_id || null,
		p_target_academic_year_id: parsed.data.target_academic_year_id || null,
		p_effective_date: parsed.data.effective_date || null,
		p_remarks: parsed.data.remarks || null
	});
	if (result.error) return fail(400, { error: studentErrorMessage(result.error) });
	redirect(303, '/admin/students?success=promoted');
}

export async function transferAction(event: RequestEvent) {
	assertSameOrigin(event);
	const context = await requireSuperAdmin(event);
	const formData = await event.request.formData();
	const parsed = transferSchema.safeParse({
		student_ids: formData.get('student_ids'),
		target_college_id: formData.get('target_college_id'),
		target_branch_id: formData.get('target_branch_id'),
		target_semester_id: formData.get('target_semester_id'),
		target_division_id: formData.get('target_division_id'),
		target_academic_year_id: formData.get('target_academic_year_id'),
		effective_date: formData.get('effective_date'),
		reason: formData.get('reason')
	});
	if (!parsed.success) {
		return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the transfer details.' });
	}
	const result = await context.supabase.rpc('transfer_students', {
		p_student_ids: parsed.data.student_ids,
		p_target_college_id: parsed.data.target_college_id,
		p_target_branch_id: parsed.data.target_branch_id,
		p_target_semester_id: parsed.data.target_semester_id,
		p_target_division_id: parsed.data.target_division_id || null,
		p_target_academic_year_id: parsed.data.target_academic_year_id || null,
		p_effective_date: parsed.data.effective_date || null,
		p_reason: parsed.data.reason || null
	});
	if (result.error) return fail(400, { error: studentErrorMessage(result.error) });
	redirect(303, '/admin/students?success=transferred');
}

export async function saveAddressAction(event: RequestEvent) {
	assertSameOrigin(event);
	const context = await requireSuperAdmin(event);
	const formData = await event.request.formData();
	const id = studentId(formData.get('student_id'));
	if (!id) return fail(400, { error: 'Invalid student identifier.' });
	const record = cleanRecord({
		student_id: id,
		address_type: formData.get('address_type') || 'permanent',
		address_line_1: formData.get('address_line_1'),
		address_line_2: formData.get('address_line_2'),
		city: formData.get('city'),
		district: formData.get('district'),
		state: formData.get('state'),
		country: formData.get('country') || 'India',
		pin_code: formData.get('pin_code'),
		is_primary: formData.get('is_primary') === 'on'
	});
	if (!record.address_line_1 || !record.city || !record.state) {
		return fail(400, { error: 'Address line 1, city and state are required.' });
	}
	const result = await context.supabase
		.from('student_addresses')
		.upsert(record, { onConflict: 'student_id,address_type' });
	if (result.error) return fail(400, { error: studentErrorMessage(result.error) });
	redirect(303, `/admin/students/${id}?success=address`);
}

export async function saveGuardianAction(event: RequestEvent) {
	assertSameOrigin(event);
	const context = await requireSuperAdmin(event);
	const formData = await event.request.formData();
	const id = studentId(formData.get('student_id'));
	if (!id) return fail(400, { error: 'Invalid student identifier.' });
	const record = cleanRecord({
		student_id: id,
		relation: formData.get('relation') || 'Guardian',
		full_name: formData.get('full_name'),
		occupation: formData.get('occupation'),
		qualification: formData.get('qualification'),
		annual_income: formData.get('annual_income'),
		email: formData.get('email'),
		mobile_number: formData.get('mobile_number'),
		alternate_mobile: formData.get('alternate_mobile'),
		address: formData.get('address'),
		is_primary: formData.get('is_primary') === 'on'
	});
	if (!record.full_name || !record.mobile_number) {
		return fail(400, { error: 'Guardian name and mobile number are required.' });
	}
	const result = await context.supabase.from('student_guardians').insert(record);
	if (result.error) return fail(400, { error: studentErrorMessage(result.error) });
	redirect(303, `/admin/students/${id}?success=guardian`);
}
