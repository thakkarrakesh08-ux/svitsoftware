import { fail, redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { actionFail, formContext, textField, uuidOrNull } from './module-utils';

const MIGRATION_HINT =
	'This module needs migration 202612100019_phase10_warnings_leave_proxy.sql. Apply it in the Supabase SQL Editor, then reload.';

export const WARNING_STATUSES = ['issued', 'acknowledged', 'responded', 'resolved', 'expired'] as const;
export const LEAVE_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'] as const;
export const PROXY_STATUSES = ['proposed', 'approved', 'rejected', 'completed', 'cancelled'] as const;

export type SubjectOption = { id: string; label: string; code: string | null; type: 'student' | 'faculty' | 'user' };

export async function loadSubjectOptions(
	supabase: Awaited<ReturnType<typeof formContext>>['supabase'],
	universityId: string
): Promise<SubjectOption[]> {
	const [students, faculty, profiles] = await Promise.all([
		supabase
			.from('students')
			.select('id, full_name, student_code, roll_number')
			.eq('university_id', universityId)
			.order('full_name')
			.limit(500),
		supabase
			.from('faculty_profiles')
			.select('id, full_name, first_name, last_name, employee_code')
			.eq('university_id', universityId)
			.order('full_name')
			.limit(500),
		supabase.from('profiles').select('id, full_name, email').order('full_name').limit(500)
	]);
	const options: SubjectOption[] = [];
	for (const s of students.data ?? []) {
		options.push({
			id: s.id,
			label: `${s.full_name} (${s.student_code ?? s.roll_number ?? ''})`,
			code: s.student_code ?? s.roll_number ?? null,
			type: 'student'
		});
	}
	for (const f of faculty.data ?? []) {
		const name = f.full_name ?? `${f.first_name} ${f.last_name ?? ''}`.trim();
		options.push({ id: f.id, label: `${name} (${f.employee_code ?? ''})`, code: f.employee_code ?? null, type: 'faculty' });
	}
	for (const p of profiles.data ?? []) {
		options.push({ id: p.id, label: `${p.full_name} (${p.email ?? ''})`, code: p.email ?? null, type: 'user' });
	}
	return options;
}

export async function loadColleges(
	supabase: Awaited<ReturnType<typeof formContext>>['supabase'],
	universityId: string
) {
	const result = await supabase
		.from('colleges')
		.select('id, college_name')
		.eq('university_id', universityId)
		.order('college_name');
	if (result.error) throw result.error;
	return result.data ?? [];
}

// ---------------- Warnings ----------------

export async function loadWarnings(
	supabase: Awaited<ReturnType<typeof formContext>>['supabase'],
	universityId: string,
	status: string,
	q: string
) {
	let query = supabase
		.from('warnings')
		.select('*', { count: 'exact' })
		.eq('university_id', universityId);
	if (status && status !== 'all') query = query.eq('status', status);
	const search = q.replace(/[(),]/g, ' ').trim();
	if (search) {
		const p = `%${search}%`;
		query = query.or([`title.ilike.${p}`, `subject_name.ilike.${p}`, `reason.ilike.${p}`].join(','));
	}
	const result = await query.order('issued_at', { ascending: false }).limit(200);
	if (result.error) {
		throw new Error(`Unable to load warnings: ${result.error.message}. ${MIGRATION_HINT}`);
	}
	return { rows: result.data ?? [], total: result.count ?? 0 };
}

export async function createWarningAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const subject = textField(formData, 'subject_id');
	const [subjectType, subjectId] = subject ? subject.split(':') : ['', ''];
	const subjectName = textField(formData, 'subject_name');
	const title = textField(formData, 'title');
	const reason = textField(formData, 'reason');
	const parsed = z
		.object({
			subject_type: z.enum(['student', 'faculty', 'user']),
			title: z.string().trim().min(1).max(200),
			reason: z.string().trim().min(5, 'Reason must be at least 5 characters.'),
			category: z.string().trim().max(60).optional().default('general'),
			severity: z.enum(['low', 'medium', 'high', 'critical']).optional().default('medium'),
			respond_by: z.union([z.literal(''), z.iso.date()]).optional().default('')
		})
		.safeParse({
			subject_type: subjectType,
			title,
			reason,
			category: textField(formData, 'category') || 'general',
			severity: textField(formData, 'severity') || 'medium',
			respond_by: textField(formData, 'respond_by')
		});
	if (!parsed.success || !subjectName) {
		return fail(400, { error: parsed.success ? 'Select a subject and enter their name.' : parsed.error.issues[0]?.message ?? 'Check the warning details.' });
	}
	if (subjectId && !/^[0-9a-f-]{36}$/i.test(subjectId)) {
		return fail(400, { error: 'Invalid subject selection.' });
	}
	const result = await context.supabase
		.from('warnings')
		.insert({
			university_id: context.university.id,
			college_id: uuidOrNull(formData.get('college_id')),
			subject_type: parsed.data.subject_type,
			subject_id: subjectId || null,
			subject_name: subjectName,
			category: parsed.data.category,
			severity: parsed.data.severity,
			title: parsed.data.title,
			reason: parsed.data.reason,
			respond_by: parsed.data.respond_by || null,
			issued_by: context.user.id
		})
		.select('id')
		.maybeSingle();
	if (result.error) return actionFail(result.error, MIGRATION_HINT);
	redirect(303, '/admin/warnings?success=issued');
}

export async function updateWarningStatusAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const id = uuidOrNull(formData.get('id'));
	const status = textField(formData, 'status');
	if (!id || !(WARNING_STATUSES as readonly string[]).includes(status)) {
		return fail(400, { error: 'Invalid warning status.' });
	}
	const patch: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
	if (status === 'acknowledged') {
		patch.acknowledged_at = new Date().toISOString();
		patch.acknowledged_by = context.user.id;
	}
	if (status === 'resolved') {
		patch.resolved_at = new Date().toISOString();
		patch.resolved_by = context.user.id;
		patch.resolution_note = textField(formData, 'resolution_note') || null;
	}
	const result = await context.supabase
		.from('warnings')
		.update(patch)
		.eq('id', id)
		.eq('university_id', context.university.id)
		.select('id')
		.maybeSingle();
	if (result.error) return actionFail(result.error, MIGRATION_HINT);
	if (!result.data) return fail(404, { error: 'Warning not found in this university.' });
	redirect(303, '/admin/warnings?success=updated');
}

export async function deleteWarningAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const id = uuidOrNull(formData.get('id'));
	if (!id) return fail(400, { error: 'Invalid warning.' });
	const result = await context.supabase
		.from('warnings')
		.delete()
		.eq('id', id)
		.eq('university_id', context.university.id)
		.select('id')
		.maybeSingle();
	if (result.error) return actionFail(result.error, MIGRATION_HINT);
	if (!result.data) return fail(404, { error: 'Warning not found in this university.' });
	redirect(303, '/admin/warnings?success=deleted');
}

// ---------------- Leave ----------------

export async function loadLeave(
	supabase: Awaited<ReturnType<typeof formContext>>['supabase'],
	universityId: string,
	status: string
) {
	let query = supabase
		.from('leave_requests')
		.select('*', { count: 'exact' })
		.eq('university_id', universityId);
	if (status && status !== 'all') query = query.eq('status', status);
	const result = await query.order('from_date', { ascending: false }).limit(200);
	if (result.error) {
		throw new Error(`Unable to load leave requests: ${result.error.message}. ${MIGRATION_HINT}`);
	}
	return { rows: result.data ?? [], total: result.count ?? 0 };
}

export async function createLeaveAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const applicant = textField(formData, 'applicant_id');
	const [applicantType, applicantId] = applicant ? applicant.split(':') : ['', ''];
	const applicantName = textField(formData, 'applicant_name');
	const parsed = z
		.object({
			applicant_type: z.enum(['faculty', 'student', 'user']),
			leave_type: z.string().trim().min(1).max(80),
			from_date: z.iso.date(),
			to_date: z.iso.date(),
			reason: z.string().trim().min(5, 'Reason must be at least 5 characters.')
		})
		.safeParse({
			applicant_type: applicantType,
			leave_type: textField(formData, 'leave_type') || 'Casual Leave',
			from_date: textField(formData, 'from_date'),
			to_date: textField(formData, 'to_date'),
			reason: textField(formData, 'reason')
		});
	if (!parsed.success || !applicantName) {
		return fail(400, { error: parsed.success ? 'Select an applicant and enter their name.' : parsed.error.issues[0]?.message ?? 'Check the leave details.' });
	}
	if (parsed.data.to_date < parsed.data.from_date) {
		return fail(400, { error: 'End date must be on or after the start date.' });
	}
	const result = await context.supabase
		.from('leave_requests')
		.insert({
			university_id: context.university.id,
			college_id: uuidOrNull(formData.get('college_id')),
			applicant_type: parsed.data.applicant_type,
			applicant_id: applicantId && /^[0-9a-f-]{36}$/i.test(applicantId) ? applicantId : null,
			applicant_name: applicantName,
			leave_type: parsed.data.leave_type,
			from_date: parsed.data.from_date,
			to_date: parsed.data.to_date,
			is_half_day: formData.get('is_half_day') === 'on',
			reason: parsed.data.reason,
			applied_by: context.user.id
		})
		.select('id')
		.maybeSingle();
	if (result.error) return actionFail(result.error, MIGRATION_HINT);
	redirect(303, '/admin/leave?success=applied');
}

export async function reviewLeaveAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const id = uuidOrNull(formData.get('id'));
	const status = textField(formData, 'status');
	if (!id || !(LEAVE_STATUSES as readonly string[]).includes(status) || status === 'pending') {
		return fail(400, { error: 'Invalid leave decision.' });
	}
	const result = await context.supabase
		.from('leave_requests')
		.update({
			status,
			reviewed_by: context.user.id,
			reviewed_at: new Date().toISOString(),
			review_remarks: textField(formData, 'review_remarks') || null,
			updated_at: new Date().toISOString()
		})
		.eq('id', id)
		.eq('university_id', context.university.id)
		.select('id')
		.maybeSingle();
	if (result.error) return actionFail(result.error, MIGRATION_HINT);
	if (!result.data) return fail(404, { error: 'Leave request not found in this university.' });
	redirect(303, `/admin/leave?success=${status}`);
}

// ---------------- Proxy ----------------

export async function loadProxy(
	supabase: Awaited<ReturnType<typeof formContext>>['supabase'],
	universityId: string,
	status: string
) {
	let query = supabase
		.from('proxy_allocations')
		.select('*', { count: 'exact' })
		.eq('university_id', universityId);
	if (status && status !== 'all') query = query.eq('status', status);
	const result = await query.order('allocation_date', { ascending: false }).limit(200);
	if (result.error) {
		throw new Error(`Unable to load proxy allocations: ${result.error.message}. ${MIGRATION_HINT}`);
	}
	return { rows: result.data ?? [], total: result.count ?? 0 };
}

export async function createProxyAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const parsed = z
		.object({
			allocation_date: z.iso.date(),
			original_faculty_name: z.string().trim().min(1).max(160),
			proxy_faculty_name: z.string().trim().min(1).max(160),
			reason: z.string().trim().min(5, 'Reason must be at least 5 characters.')
		})
		.safeParse({
			allocation_date: textField(formData, 'allocation_date'),
			original_faculty_name: textField(formData, 'original_faculty_name'),
			proxy_faculty_name: textField(formData, 'proxy_faculty_name'),
			reason: textField(formData, 'reason')
		});
	if (!parsed.success) {
		return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the proxy details.' });
	}
	const originalSelect = textField(formData, 'original_faculty_id');
	const proxySelect = textField(formData, 'proxy_faculty_id');
	const result = await context.supabase
		.from('proxy_allocations')
		.insert({
			university_id: context.university.id,
			college_id: uuidOrNull(formData.get('college_id')),
			allocation_date: parsed.data.allocation_date,
			period_label: textField(formData, 'period_label') || null,
			class_label: textField(formData, 'class_label') || null,
			subject_label: textField(formData, 'subject_label') || null,
			original_faculty_id: uuidOrNull(originalSelect),
			original_faculty_name: parsed.data.original_faculty_name,
			proxy_faculty_id: uuidOrNull(proxySelect),
			proxy_faculty_name: parsed.data.proxy_faculty_name,
			reason: parsed.data.reason,
			remarks: textField(formData, 'remarks') || null,
			allocated_by: context.user.id
		})
		.select('id')
		.maybeSingle();
	if (result.error) return actionFail(result.error, MIGRATION_HINT);
	redirect(303, '/admin/proxy?success=allocated');
}

export async function reviewProxyAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const id = uuidOrNull(formData.get('id'));
	const status = textField(formData, 'status');
	if (!id || !(PROXY_STATUSES as readonly string[]).includes(status) || status === 'proposed') {
		return fail(400, { error: 'Invalid proxy status.' });
	}
	const patch: Record<string, unknown> = {
		status,
		review_remarks: textField(formData, 'review_remarks') || null,
		updated_at: new Date().toISOString()
	};
	if (status === 'approved') {
		patch.approved_by = context.user.id;
		patch.approved_at = new Date().toISOString();
	}
	const result = await context.supabase
		.from('proxy_allocations')
		.update(patch)
		.eq('id', id)
		.eq('university_id', context.university.id)
		.select('id')
		.maybeSingle();
	if (result.error) return actionFail(result.error, MIGRATION_HINT);
	if (!result.data) return fail(404, { error: 'Proxy allocation not found in this university.' });
	redirect(303, `/admin/proxy?success=${status}`);
}
