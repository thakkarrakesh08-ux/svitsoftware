import { error, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import type { PageServerLoad } from './$types';
import { loadPortalContext } from '../../../../lib/server/admin';

const departmentSchema = z.object({
	id: z.string().uuid(),
	department_name: z.string(),
	college_id: z.string().uuid()
});
const idRowSchema = z.object({ id: z.string().uuid() });
const facultyRowSchema = z.object({
	id: z.string().uuid(),
	profile_id: z.string().uuid().nullable()
});
const facultyAssignmentSchema = z.object({ faculty_id: z.string().uuid() });
const attendanceSessionSchema = z.object({
	total_students: z.number().int().nonnegative(),
	present_count: z.number().int().nonnegative(),
	submitted_at: z.string().nullable()
});
const facultyAttendanceSchema = z.object({
	faculty_id: z.string().uuid(),
	status: z.enum(['present', 'absent', 'on_leave'])
});
const eventSchema = z.object({
	id: z.string().uuid(),
	event_title: z.string(),
	start_date: z.string(),
	end_date: z.string(),
	event_priority: z.string()
});
const proxySchema = z.object({
	id: z.string().uuid(),
	proxy_date: z.string(),
	start_time: z.string(),
	end_time: z.string(),
	requirement_status: z.string(),
	reason_details: z.string()
});

type CountResult = { count: number | null; error: { message: string } | null } | null;

function countOf(result: CountResult, label: string) {
	if (!result) return null;
	if (result.error) error(503, `Unable to load ${label}: ${result.error.message}`);
	return result.count ?? 0;
}

function parsedRows<T>(data: unknown, schema: z.ZodType<T>, label: string) {
	const result = z.array(schema).safeParse(data);
	if (!result.success) error(503, `${label} have an unexpected data format.`);
	return result.data;
}

async function hasPermission(
	context: Awaited<ReturnType<typeof loadPortalContext>>,
	code: string,
	collegeId: string
) {
	const result = await context.supabase.rpc('user_has_permission', {
		p_user_id: context.user.id,
		p_permission_code: code,
		p_college_id: collegeId
	});
	if (result.error) error(503, `Unable to verify ${code}: ${result.error.message}`);
	return result.data === true;
}

export const load: PageServerLoad = async (event) => {
	const context = await loadPortalContext(event);
	if (context.role !== 'hod') redirect(303, '/unauthorized');
	const assignment = context.roleAssignments.find((role) => role.id === context.selectedRoleId);
	if (!assignment?.department_id || !assignment.college_id) redirect(303, '/unauthorized');

	const departmentResult = await context.supabase
		.from('departments')
		.select('id, department_name, college_id')
		.eq('id', assignment.department_id)
		.eq('college_id', assignment.college_id)
		.eq('university_id', context.university.id)
		.maybeSingle();
	if (departmentResult.error) error(503, `Unable to load the assigned department: ${departmentResult.error.message}`);
	const department = departmentSchema.safeParse(departmentResult.data);
	if (!department.success || !department.data) redirect(303, '/unauthorized');

	const permissionEntries = [
		['faculty', 'department.faculty.view'],
		['students', 'department.students.view'],
		['attendance', 'attendance.monitor'],
		['corrections', 'attendance.correction.approve'],
		['studentWarnings', 'warning.student.view'],
		['facultyWarnings', 'warning.faculty.view'],
		['assignments', 'assignment.monitor'],
		['lessonPlans', 'lesson_plan.approve'],
		['leave', 'faculty.leave.review'],
		['proxy', 'proxy.manage'],
		['calendar', 'academic_calendar.view']
	] as const;
	const permissionResults = await Promise.all([
		hasPermission(context, 'department.dashboard.view', assignment.college_id),
		...permissionEntries.map(([, code]) => hasPermission(context, code, assignment.college_id))
	]);
	if (!permissionResults[0]) redirect(303, '/unauthorized');
	const permissions = Object.fromEntries(
		permissionEntries.map(([key], index) => [key, permissionResults[index + 1]])
	);
	const today = new Date().toISOString().slice(0, 10);
	const thirtyDaysAgo = new Date(Date.now() - 29 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

	const [facultyResult, facultyAssignmentsResult, studentCountResult, divisionResult, pendingAssignmentsResult,
		overdueAssignmentsResult, pendingCorrectionsResult, activeStudentWarningsResult,
		activeFacultyWarningsResult, pendingLessonPlansResult, pendingLeaveResult,
		activeProxyResult, calendarResult] = await Promise.all([
		permissions.faculty || permissions.attendance
			? context.supabase.from('faculty_profiles')
				.select('id, profile_id', { count: 'exact' })
				.eq('university_id', context.university.id)
				.eq('college_id', assignment.college_id)
				.eq('primary_department_id', assignment.department_id)
				.eq('employment_status', 'Active')
				.range(0, 9999)
			: Promise.resolve(null),
		permissions.faculty || permissions.attendance
			? context.supabase.from('faculty_department_assignments').select('faculty_id', { count: 'exact' })
				.eq('university_id', context.university.id).eq('college_id', assignment.college_id)
				.eq('department_id', assignment.department_id).eq('is_active', true)
				.lte('effective_from', today).or(`effective_to.is.null,effective_to.gte.${today}`)
				.range(0, 9999)
			: Promise.resolve(null),
		permissions.students
			? context.supabase.from('students').select('id', { count: 'exact', head: true })
				.eq('university_id', context.university.id).eq('college_id', assignment.college_id)
				.eq('department_id', assignment.department_id).eq('status', 'active')
			: Promise.resolve(null),
		permissions.attendance
			? context.supabase.from('divisions').select('id')
				.eq('university_id', context.university.id).eq('college_id', assignment.college_id)
				.eq('department_id', assignment.department_id).eq('is_active', true)
			: Promise.resolve(null),
		permissions.assignments
			? context.supabase.from('assignment_recipients').select('id', { count: 'exact', head: true })
				.eq('university_id', context.university.id).eq('college_id', assignment.college_id)
				.eq('department_id', assignment.department_id)
				.in('recipient_status', ['assigned', 'pending', 'not_submitted', 'scheduled', 'acknowledged', 'in_progress', 'overdue', 'returned_for_revision', 'more_information_required'])
			: Promise.resolve(null),
		permissions.assignments
			? context.supabase.from('assignment_recipients').select('id', { count: 'exact', head: true })
				.eq('university_id', context.university.id).eq('college_id', assignment.college_id)
				.eq('department_id', assignment.department_id).eq('is_overdue', true)
			: Promise.resolve(null),
		permissions.corrections
			? context.supabase.from('attendance_correction_requests').select('id', { count: 'exact', head: true })
				.eq('university_id', context.university.id).eq('college_id', assignment.college_id)
				.eq('department_id', assignment.department_id).not('submitted_at', 'is', null)
				.is('reviewed_at', null).is('applied_at', null)
			: Promise.resolve(null),
		permissions.studentWarnings
			? context.supabase.from('warning_recipients').select('id', { count: 'exact', head: true })
				.eq('university_id', context.university.id).eq('college_id', assignment.college_id)
				.eq('department_id', assignment.department_id).eq('recipient_type', 'student')
				.in('status', ['pending', 'viewed', 'acknowledged', 'replied'])
			: Promise.resolve(null),
		permissions.facultyWarnings
			? context.supabase.from('warning_recipients').select('id', { count: 'exact', head: true })
				.eq('university_id', context.university.id).eq('college_id', assignment.college_id)
				.eq('department_id', assignment.department_id).eq('recipient_type', 'faculty')
				.in('status', ['pending', 'viewed', 'acknowledged', 'replied'])
			: Promise.resolve(null),
		permissions.lessonPlans
			? context.supabase.from('lesson_plans').select('id', { count: 'exact', head: true })
				.eq('university_id', context.university.id).eq('college_id', assignment.college_id)
				.eq('department_id', assignment.department_id)
				.in('status', ['SUBMITTED', 'UNDER_REVIEW', 'RESUBMITTED'])
			: Promise.resolve(null),
		permissions.leave
			? context.supabase.from('leave_requests').select('id', { count: 'exact', head: true })
				.eq('university_id', context.university.id).eq('college_id', assignment.college_id)
				.eq('department_id', assignment.department_id).eq('applicant_type', 'faculty').eq('status', 'pending')
			: Promise.resolve(null),
		permissions.proxy
			? context.supabase.from('proxy_requirements')
				.select('id, proxy_date, start_time, end_time, requirement_status, reason_details')
				.eq('university_id', context.university.id).eq('college_id', assignment.college_id)
				.eq('department_id', assignment.department_id).gte('proxy_date', today)
				.in('requirement_status', ['Required', 'Suggested', 'Pending Approval', 'Assigned', 'Awaiting Acceptance', 'Accepted', 'Unresolved'])
				.order('proxy_date').order('start_time').limit(5)
			: Promise.resolve(null),
		permissions.calendar
			? context.supabase.from('academic_calendar_events')
				.select('id, event_title, start_date, end_date, event_priority')
				.eq('university_id', context.university.id).eq('college_id', assignment.college_id)
				.eq('department_id', assignment.department_id).eq('event_status', 'published')
				.gte('end_date', today).order('start_date').limit(5)
			: Promise.resolve(null)
	]);

	let facultyRows: z.infer<typeof facultyRowSchema>[] = [];
	if (facultyResult) {
		if (facultyResult.error) error(503, `Unable to load department faculty: ${facultyResult.error.message}`);
		facultyRows = parsedRows(facultyResult.data, facultyRowSchema, 'Department faculty');
		if (facultyResult.count !== null && facultyResult.count > facultyRows.length) {
			error(503, 'Department faculty records exceed the dashboard query limit.');
		}
	}
	if (facultyAssignmentsResult) {
		if (facultyAssignmentsResult.error) error(503, `Unable to load department faculty assignments: ${facultyAssignmentsResult.error.message}`);
		const assignments = parsedRows(facultyAssignmentsResult.data, facultyAssignmentSchema, 'Faculty assignments');
		if (facultyAssignmentsResult.count !== null && facultyAssignmentsResult.count > assignments.length) {
			error(503, 'Department faculty assignments exceed the dashboard query limit.');
		}
		const assignedFacultyIds = assignments
			.map((row) => row.faculty_id);
		const missingFacultyIds = assignedFacultyIds.filter((id) => !facultyRows.some((faculty) => faculty.id === id));
		if (missingFacultyIds.length) {
			const assignedFacultyResult = await context.supabase.from('faculty_profiles')
				.select('id, profile_id', { count: 'exact' }).in('id', missingFacultyIds)
				.eq('university_id', context.university.id).eq('college_id', assignment.college_id)
				.eq('employment_status', 'Active').range(0, 9999);
			if (assignedFacultyResult.error) error(503, `Unable to load assigned department faculty: ${assignedFacultyResult.error.message}`);
			const assignedFacultyRows = parsedRows(assignedFacultyResult.data, facultyRowSchema, 'Assigned department faculty');
			if (assignedFacultyResult.count !== null && assignedFacultyResult.count > assignedFacultyRows.length) {
				error(503, 'Assigned department faculty exceed the dashboard query limit.');
			}
			facultyRows = [...facultyRows, ...assignedFacultyRows];
		}
	}
	let attendance = { submittedSessions: 0, totalSessions: 0, studentPercentage: 0, facultyPresent: 0, facultyAbsent: 0, facultyOnLeave: 0 };
	if (permissions.attendance) {
		if (divisionResult?.error) error(503, `Unable to load department divisions: ${divisionResult.error.message}`);
		const divisionIds = parsedRows(divisionResult?.data, idRowSchema, 'Department divisions').map((row) => row.id);
		if (divisionIds.length) {
			const sessionsResult = await context.supabase.from('attendance_sessions')
				.select('total_students, present_count, submitted_at', { count: 'exact' })
				.in('division_id', divisionIds).gte('attendance_date', thirtyDaysAgo).lte('attendance_date', today)
				.range(0, 9999);
			if (sessionsResult.error) error(503, `Unable to load department attendance: ${sessionsResult.error.message}`);
			const sessions = parsedRows(sessionsResult.data, attendanceSessionSchema, 'Attendance sessions');
			if (sessionsResult.count !== null && sessionsResult.count > sessions.length) {
				error(503, 'Attendance history is too large to calculate a complete department dashboard summary.');
			}
			const totalStudents = sessions.reduce((sum, row) => sum + row.total_students, 0);
			const presentStudents = sessions.reduce((sum, row) => sum + row.present_count, 0);
			attendance = {
				...attendance,
				submittedSessions: sessions.filter((row) => row.submitted_at !== null).length,
				totalSessions: sessions.length,
				studentPercentage: totalStudents ? Math.round((presentStudents / totalStudents) * 100) : 0
			};
		}
		const profileIds = facultyRows.flatMap((row) => row.profile_id ? [row.profile_id] : []);
		if (profileIds.length) {
			const facultyAttendanceResult = await context.supabase.from('faculty_attendance')
				.select('faculty_id, status').in('faculty_id', profileIds).eq('attendance_date', today);
			if (facultyAttendanceResult.error) error(503, `Unable to load faculty attendance: ${facultyAttendanceResult.error.message}`);
			const records = parsedRows(facultyAttendanceResult.data, facultyAttendanceSchema, 'Faculty attendance');
			attendance.facultyPresent = records.filter((row) => row.status === 'present').length;
			attendance.facultyAbsent = records.filter((row) => row.status === 'absent').length;
			attendance.facultyOnLeave = records.filter((row) => row.status === 'on_leave').length;
		}
	}

	const activeProxy = activeProxyResult
		? parsedRows(activeProxyResult.data, proxySchema, 'Proxy requirements')
		: [];
	if (activeProxyResult?.error) error(503, `Unable to load proxy requirements: ${activeProxyResult.error.message}`);
	const calendar = calendarResult ? parsedRows(calendarResult.data, eventSchema, 'Academic calendar events') : [];
	if (calendarResult?.error) error(503, `Unable to load academic calendar events: ${calendarResult.error.message}`);

	return {
		department: department.data,
		permissions: {
			...permissions,
			faculty: permissions.faculty,
			attendance: permissions.attendance,
			students: permissions.students
		},
		metrics: {
			faculty: permissions.faculty ? facultyRows.length : null,
			students: countOf(studentCountResult, 'department students'),
			attendance,
			pendingAssignments: countOf(pendingAssignmentsResult, 'pending assignments'),
			overdueAssignments: countOf(overdueAssignmentsResult, 'overdue assignments'),
			pendingCorrections: countOf(pendingCorrectionsResult, 'attendance corrections'),
			activeWarnings:
				(countOf(activeStudentWarningsResult, 'student warnings') ?? 0) +
				(countOf(activeFacultyWarningsResult, 'faculty warnings') ?? 0),
			pendingLessonPlans: countOf(pendingLessonPlansResult, 'pending lesson plans'),
			pendingLeave: countOf(pendingLeaveResult, 'faculty leave requests'),
			activeProxy,
			calendar
		},
		dateLabel: new Intl.DateTimeFormat('en', {
			weekday: 'long',
			month: 'long',
			day: 'numeric',
			year: 'numeric',
			timeZone: 'UTC'
		}).format(new Date())
	};
};
