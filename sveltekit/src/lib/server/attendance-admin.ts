import { fail, redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { error } from '@sveltejs/kit';
import { z } from 'zod';
import { actionFail, formContext, isValidDateRange, textField, uuidOrNull } from './module-utils';

type Client = Awaited<ReturnType<typeof formContext>>['supabase'];

export async function loadAttendancePage(
	supabase: Client,
	universityId: string,
	filters: { from: string; to: string; class_id: string; report_type: string }
) {
	if (!isValidDateRange(filters.from, filters.to)) error(400, 'From date must be on or before To date.');
	const [sessionsResult, recordsResult, correctionsResult, reportResult, classesResult, timetablesResult] =
		await Promise.all([
			supabase
				.from('attendance_sessions')
				.select('id, attendance_date, timetable_id, submitted_by, submitted_at')
				.order('attendance_date', { ascending: false })
				.limit(100),
			supabase.from('student_attendance').select('status', { count: 'exact' }).limit(0),
			supabase
				.from('attendance_edit_requests')
				.select('*')
				.eq('status', 'pending')
				.order('created_at', { ascending: false })
				.limit(50),
			supabase.rpc('attendance_report', {
				p_from: filters.from || null,
				p_to: filters.to || null,
				p_class_id: filters.class_id || null
			}),
			supabase.from('classes').select('id, name, semester, division, department_id').order('name'),
			supabase
				.from('timetables')
				.select('id, class_id, subject_id, faculty_id, weekday, lecture_number, start_time, end_time, room')
		]);
	if (sessionsResult.error)
		throw new Error(`Unable to load attendance sessions: ${sessionsResult.error.message}`);
	if (reportResult.error) throw new Error(`Unable to load attendance report: ${reportResult.error.message}`);
	if (classesResult.error) throw classesResult.error;
	if (timetablesResult.error) throw timetablesResult.error;

	const classNames = new Map(
		(classesResult.data ?? []).map((c) => [c.id, `${c.name} · Sem ${c.semester} · Div ${c.division}`])
	);
	const timetableById = new Map((timetablesResult.data ?? []).map((t) => [t.id, t]));

	// Scope sessions to this university through their class's department.
	const departmentsResult = await supabase
		.from('departments')
		.select('id, department_name')
		.eq('university_id', universityId);
	const departmentNames = new Map((departmentsResult.data ?? []).map((d) => [d.id, d.department_name]));
	const classById = new Map((classesResult.data ?? []).map((c) => [c.id, c]));

	const sessions = ((sessionsResult.data ?? []) as Array<Record<string, unknown>>)
		.map((session) => {
			const timetable = timetableById.get(String(session.timetable_id));
			const klass = timetable ? classById.get(String(timetable.class_id)) : undefined;
			const departmentName = klass ? departmentNames.get(String(klass.department_id)) : undefined;
			return { session, timetable, klass, departmentName };
		})
		.filter((row) => row.departmentName !== undefined);

	// Status counts for the visible sessions.
	const sessionIds = sessions.map((row) => String(row.session.id));
	let statusCounts = { present: 0, absent: 0, late: 0, on_leave: 0, total: 0 };
	if (sessionIds.length) {
		const records = await supabase
			.from('student_attendance')
			.select('status')
			.in('attendance_session_id', sessionIds);
		if (!records.error) {
			for (const record of records.data ?? []) {
				statusCounts.total += 1;
				if (record.status === 'present') statusCounts.present += 1;
				else if (record.status === 'absent') statusCounts.absent += 1;
				else if (record.status === 'late') statusCounts.late += 1;
				else if (record.status === 'on_leave') statusCounts.on_leave += 1;
			}
		}
	}

	const reportRows = ((reportResult.data ?? []) as Array<Record<string, unknown>>).filter(
		(row) => !filters.report_type || filters.report_type === 'all' || row.report_type === filters.report_type
	);

	return {
		sessions: sessions.map((row) => ({
			id: String(row.session.id),
			attendance_date: String(row.session.attendance_date),
			submitted_at: row.session.submitted_at ? String(row.session.submitted_at) : null,
			class_label: row.klass
				? classNames.get(String(row.klass.id)) ?? 'Unknown class'
				: 'Unknown class',
			department_name: row.departmentName ?? null,
			lecture_number: row.timetable ? Number(row.timetable.lecture_number) : null,
			start_time: row.timetable ? String(row.timetable.start_time) : null,
			end_time: row.timetable ? String(row.timetable.end_time) : null,
			room: row.timetable?.room ? String(row.timetable.room) : null
		})),
		statusCounts,
		corrections: correctionsResult.error ? [] : (correctionsResult.data ?? []),
		correctionsError: correctionsResult.error ? correctionsResult.error.message : null,
		reportRows,
		classes: (classesResult.data ?? []).filter((c) => departmentNames.has(c.department_id)),
		timetables: timetablesResult.data ?? []
	};
}

const correctionSchema = z.object({
	decision: z.enum(['approved', 'rejected']),
	review_note: z.string().trim().max(1000).optional().default('')
});

export async function reviewCorrectionAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const id = uuidOrNull(formData.get('id'));
	const parsed = correctionSchema.safeParse({
		decision: textField(formData, 'decision'),
		review_note: textField(formData, 'review_note')
	});
	if (!id || !parsed.success) return fail(400, { error: 'Invalid correction decision.' });
	if (parsed.data.decision === 'rejected' && parsed.data.review_note.length < 5) {
		return fail(400, { error: 'A rejection note of at least 5 characters is required.' });
	}
	const result = await context.supabase.rpc('review_attendance_correction', {
		p_request_id: id,
		p_decision: parsed.data.decision,
		p_review_note: parsed.data.review_note || null
	});
	if (result.error) return actionFail(result.error);
	redirect(303, `/admin/attendance?success=correction-${parsed.data.decision}`);
}

export async function loadAttendanceSettings(
	supabase: Client,
	universityId: string
) {
	const [settingsResult, collegesResult, statusesResult] = await Promise.all([
		supabase.from('attendance_settings').select('*').eq('university_id', universityId).order('created_at', { ascending: false }),
		supabase.from('colleges').select('id, college_name').eq('university_id', universityId).order('college_name'),
		supabase.from('attendance_statuses').select('*').eq('university_id', universityId).order('display_order')
	]);
	if (settingsResult.error) {
		throw new Error(
			`Unable to load attendance settings: ${settingsResult.error.message}. Apply migrations 017 and 019.`
		);
	}
	return {
		settings: settingsResult.data ?? [],
		colleges: collegesResult.data ?? [],
		statuses: statusesResult.error ? [] : (statusesResult.data ?? []),
		statusesAvailable: !statusesResult.error
	};
}

const settingsSchema = z.object({
	college_id: z.union([z.literal(''), z.string().uuid()]).optional().default(''),
	attendance_type: z.enum(['daily', 'lecture']).optional().default('daily'),
	attendance_mode: z.enum(['manual', 'qr', 'biometric', 'face', 'other']).optional().default('manual'),
	minimum_attendance_percentage: z.coerce.number().min(0).max(100).optional().default(75),
	allow_late_submission: z.boolean().optional().default(false),
	late_submission_limit: z.union([z.literal(''), z.coerce.number().int().min(0).max(3650)]).optional().default(''),
	faculty_submission_deadline: z.string().max(10).optional().default(''),
	allow_multiple_sessions: z.boolean().optional().default(false),
	require_location_verification: z.boolean().optional().default(false),
	is_active: z.boolean().optional().default(true)
});

export async function saveAttendanceSettingAction(event: RequestEvent) {
	const context = await formContext(event);
	const formData = await event.request.formData();
	const id = uuidOrNull(formData.get('id'));
	const parsed = settingsSchema.safeParse({
		college_id: textField(formData, 'college_id'),
		attendance_type: textField(formData, 'attendance_type') || 'daily',
		attendance_mode: textField(formData, 'attendance_mode') || 'manual',
		minimum_attendance_percentage: textField(formData, 'minimum_attendance_percentage') || '75',
		allow_late_submission: formData.get('allow_late_submission') === 'on',
		late_submission_limit: textField(formData, 'late_submission_limit'),
		faculty_submission_deadline: textField(formData, 'faculty_submission_deadline'),
		allow_multiple_sessions: formData.get('allow_multiple_sessions') === 'on',
		require_location_verification: formData.get('require_location_verification') === 'on',
		is_active: formData.get('is_active') !== 'off'
	});
	if (!parsed.success) {
		return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the attendance settings.' });
	}
	const payload = {
		university_id: context.university.id,
		college_id: parsed.data.college_id || null,
		attendance_type: parsed.data.attendance_type,
		attendance_mode: parsed.data.attendance_mode,
		minimum_attendance_percentage: parsed.data.minimum_attendance_percentage,
		allow_late_submission: parsed.data.allow_late_submission,
		late_submission_limit:
			parsed.data.late_submission_limit === '' ? null : Number(parsed.data.late_submission_limit),
		faculty_submission_deadline: parsed.data.faculty_submission_deadline || null,
		allow_multiple_sessions: parsed.data.allow_multiple_sessions,
		require_location_verification: parsed.data.require_location_verification,
		is_active: parsed.data.is_active,
		updated_at: new Date().toISOString()
	};
	if (id) {
		const result = await context.supabase
			.from('attendance_settings')
			.update(payload)
			.eq('id', id)
			.eq('university_id', context.university.id)
			.select('id')
			.maybeSingle();
		if (result.error) return actionFail(result.error, 'Apply migrations 017 and 019 first.');
		if (!result.data) return fail(404, { error: 'Attendance setting not found in this university.' });
	} else {
		const result = await context.supabase
			.from('attendance_settings')
			.insert({ ...payload, created_by: context.user.id })
			.select('id')
			.maybeSingle();
		if (result.error) return actionFail(result.error, 'Apply migrations 017 and 019 first.');
	}
	redirect(303, '/settings?success=attendance-settings');
}
