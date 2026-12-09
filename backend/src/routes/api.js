import { Router } from 'express';
import { allowRoles, requireRoleAssignment } from '../middleware/auth.js';
import {
  attendanceSubmission, correctionDecision, correctionRequest, createStudent,
  createTimetable, updateStudent, studentId, updateTimetable, timetableId,
  updateFaculty, facultyId, correctionId, attendanceReportQuery, attendanceSessionsQuery,
  facultyAttendanceQuery, facultyAttendanceSubmission,
  createLessonPlan, updateLessonPlan, lessonPlanId, lessonPlanReview,
  createNotification, notificationId, notificationReceiptAction,
  assignmentQuery, createAssignment, updateAssignment, assignmentId,
  correctionListQuery, departmentQuery, timetableQuery, attendanceSessionId,
  parse, studentQuery,
} from '../validators/schemas.js';

export const api = Router();

api.get('/me', (req, res) => res.json({ user: req.user, memberships: req.memberships }));
api.use(requireRoleAssignment());

api.get('/dashboard/summary', async (req, res, next) => {
  try {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const weekday = (now.getUTCDay() + 6) % 7 + 1;
    const isFaculty = req.user.role === 'faculty';
    const isHod = req.user.role === 'hod';
    const isInstitutionManager = ['university_admin', 'principal'].includes(req.user.role);
    const client = req.supabase;

    const queries = [
      client.from('students').select('id', { count: 'exact', head: true }).eq('is_active', true),
      client.from('classes').select('id', { count: 'exact', head: true }).eq('is_active', true),
      client.from('timetables').select('id', { count: 'exact', head: true }).eq('weekday', weekday),
      client.rpc('attendance_report', { p_from: today, p_to: today, p_class_id: null }),
    ];
    if (!isFaculty) {
      queries.push(
        client.from('faculty').select('profile_id', { count: 'exact', head: true }),
      );
    }
    if (isInstitutionManager) {
      queries.push(client.from('departments').select('id', { count: 'exact', head: true }));
    }
    if (!isFaculty) {
      queries.push(client.rpc('attendance_department_summary', {
        p_from: today,
        p_to: today,
        p_department_id: isHod ? req.user.department_id : null,
      }));
    } else {
      queries.push(client.from('timetables')
        .select('id, class_id, subject_id, weekday, lecture_number, start_time, end_time, room, classes!inner(name, semester, division), subjects!inner(name, code)')
        .order('weekday').order('start_time'));
    }

    const results = await Promise.all(queries);
    const assertSuccess = (result) => {
      if (result.error) throw result.error;
      return result;
    };
    const studentCount = assertSuccess(results[0]).count ?? 0;
    const classCount = assertSuccess(results[1]).count ?? 0;
    const todayClassCount = assertSuccess(results[2]).count ?? 0;
    const reportRows = assertSuccess(results[3]).data ?? [];
    let index = 4;
    const facultyCount = isFaculty ? null : (assertSuccess(results[index++]).count ?? 0);
    const departmentCount = isInstitutionManager
      ? (assertSuccess(results[index++]).count ?? 0)
      : (isHod ? 1 : null);
    const scopedData = assertSuccess(results[index]).data ?? [];
    const attendanceByDepartment = isFaculty ? [] : scopedData;
    const reportSource = isFaculty
      ? reportRows.filter((report) => report.report_type === 'student')
      : attendanceByDepartment;
    const statusCount = (key) => reportSource.reduce((total, row) => total + Number(row[`${key}_count`] ?? 0), 0);
    const todayAttendance = {
      present: statusCount('present'),
      absent: statusCount('absent'),
      late: statusCount('late'),
      on_leave: statusCount('on_leave'),
    };
    todayAttendance.total = todayAttendance.present + todayAttendance.absent
      + todayAttendance.late + todayAttendance.on_leave;

    const schedule = isFaculty ? scopedData : [];
    res.json({
      summary: {
        date: today,
        role: req.user.role,
        departments: departmentCount,
        classes: classCount,
        students: studentCount,
        faculty: facultyCount,
        todayClasses: todayClassCount,
        assignedSubjects: isFaculty ? new Set(schedule.map((item) => item.subject_id)).size : null,
        todayAttendance,
      },
      attendanceByDepartment,
      todaySchedule: isFaculty ? schedule.filter((item) => item.weekday === weekday) : [],
    });
  } catch (error) {
    next(error);
  }
});

api.get('/departments', async (req, res, next) => {
  const { data, error } = await req.supabase.from('departments')
    .select('id, name:department_name, code:department_code').order('department_name');
  if (error) return next(error);
  res.json({ departments: data });
});

api.get('/classes', async (req, res, next) => {
  try {
    const input = parse(departmentQuery, req.query);
    let query = req.supabase.from('classes')
      .select('id, department_id, name, semester, division')
      .order('name').order('semester');
    if (input.department_id) query = query.eq('department_id', input.department_id);
    const { data, error } = await query;
    if (error) throw error;
    res.json({ classes: data });
  } catch (error) {
    next(error);
  }
});

api.get('/subjects', async (req, res, next) => {
  const { data, error } = await req.supabase.from('subjects')
    .select('id, department_id, code, name').order('name');
  if (error) return next(error);
  res.json({ subjects: data });
});

api.get('/faculty', allowRoles('university_admin', 'principal', 'hod'), async (req, res, next) => {
  try {
    const input = parse(departmentQuery, req.query);
    let roleQuery = req.supabase.from('user_roles')
      .select('user_id, department_id')
      .eq('role', 'faculty')
      .eq('is_active', true);
    if (input.department_id) roleQuery = roleQuery.eq('department_id', input.department_id);
    else if (req.user.role === 'hod') roleQuery = roleQuery.eq('department_id', req.user.department_id);
    else if (req.user.role === 'principal') roleQuery = roleQuery.eq('college_id', req.user.college_id);
    else roleQuery = roleQuery.eq('university_id', req.user.university_id);

    const { data: roleRows, error: roleError } = await roleQuery;
    if (roleError) throw roleError;
    const departmentsByUser = new Map();
    for (const membership of roleRows ?? []) {
      const departments = departmentsByUser.get(membership.user_id) ?? [];
      if (membership.department_id && !departments.includes(membership.department_id)) {
        departments.push(membership.department_id);
      }
      departmentsByUser.set(membership.user_id, departments);
    }
    const facultyIds = [...departmentsByUser.keys()];
    if (!facultyIds.length) return res.json({ faculty: [] });

    const { data, error } = await req.supabase.from('faculty')
      .select('profile_id, employee_number, profiles!inner(full_name)')
      .in('profile_id', facultyIds)
      .order('employee_number');
    if (error) throw error;
    res.json({
      faculty: data.map((member) => {
        const departmentIds = departmentsByUser.get(member.profile_id) ?? [];
        return {
          ...member,
          profiles: {
            ...member.profiles,
            department_id: departmentIds[0] ?? null,
            department_ids: departmentIds,
          },
        };
      }),
    });
  } catch (error) {
    next(error);
  }
});

api.get('/students', async (req, res, next) => {
  try {
    const input = parse(studentQuery, req.query);
    let query = req.supabase.from('students')
      .select('id, class_id, roll_number, full_name, enrollment_number, is_active')
      .eq('class_id', input.class_id).order('roll_number');
    if (input.include_inactive !== 'true' || req.user.role === 'faculty') {
      query = query.eq('is_active', true);
    }
    const { data, error } = await query;
    if (error) throw error;
    res.json({ students: data });
  } catch (error) {
    next(error);
  }
});

api.post('/students', allowRoles('university_admin', 'principal', 'hod'), async (req, res, next) => {
  try {
    const student = parse(createStudent, req.body);
    const { data, error } = await req.supabase.from('students')
      .insert(student).select('id, class_id, roll_number, full_name, enrollment_number, is_active').single();
    if (error) throw error;
    res.status(201).json({ student: data });
  } catch (error) {
    next(error);
  }
});

api.get('/timetable', async (req, res, next) => {
  try {
    const input = parse(timetableQuery, req.query);
    let query = req.supabase.from('timetables')
      .select('id, class_id, subject_id, faculty_id, weekday, lecture_number, start_time, end_time, room, classes!inner(name, semester, division), subjects!inner(name, code), faculty!inner(profiles!inner(full_name))')
      .order('weekday').order('start_time');
    if (input.class_id) query = query.eq('class_id', input.class_id);
    if (input.faculty_id) query = query.eq('faculty_id', input.faculty_id);
    const { data, error } = await query;
    if (error) throw error;
    res.json({ timetable: data });
  } catch (error) {
    next(error);
  }
});

api.post('/timetable', allowRoles('university_admin', 'principal', 'hod'), async (req, res, next) => {
  try {
    const input = parse(createTimetable, req.body);
    const { data, error } = await req.supabase.from('timetables')
      .insert(input).select('id, class_id, subject_id, faculty_id, weekday, lecture_number, start_time, end_time, room').single();
    if (error) throw error;
    res.status(201).json({ timetable: data });
  } catch (error) {
    next(error);
  }
});

api.post('/attendance/submit', allowRoles('faculty'), async (req, res, next) => {
  try {
    const input = parse(attendanceSubmission, req.body);
    const { data, error } = await req.supabase.rpc('submit_attendance', {
      p_timetable_id: input.timetable_id,
      p_attendance_date: input.attendance_date,
      p_records: input.records,
    });
    if (error) throw error;
    res.status(201).json({ attendance_session_id: data });
  } catch (error) {
    next(error);
  }
});

api.get('/attendance/sessions', async (req, res, next) => {
  try {
    const input = parse(attendanceSessionsQuery, req.query);
    let query = req.supabase.from('attendance_sessions')
      .select('id, timetable_id, attendance_date, submitted_at, submitted_by, timetables!inner(class_id, subject_id, faculty_id, lecture_number, classes!inner(name, semester, division), subjects!inner(name, code), faculty!inner(profiles!inner(full_name)))')
      .order('attendance_date', { ascending: false });
    if (input.from) query = query.gte('attendance_date', input.from);
    if (input.to) query = query.lte('attendance_date', input.to);
    if (input.timetable_id) query = query.eq('timetable_id', input.timetable_id);
    const { data, error } = await query;
    if (error) throw error;
    res.json({ sessions: data });
  } catch (error) {
    next(error);
  }
});

api.get('/attendance/sessions/:id/records', async (req, res, next) => {
  try {
    const sessionId = parse(attendanceSessionId, req.params.id);
    const { data, error } = await req.supabase.from('student_attendance')
      .select('id, student_id, status, students!inner(roll_number, full_name)')
      .eq('attendance_session_id', sessionId);
    if (error) throw error;
    res.json({ records: data });
  } catch (error) {
    next(error);
  }
});

api.get('/attendance/reports', async (req, res, next) => {
  try {
    const input = parse(attendanceReportQuery, req.query);
    const { data, error } = await req.supabase.rpc('attendance_report', {
      p_from: input.from ?? null,
      p_to: input.to ?? null,
      p_class_id: input.class_id ?? null,
    });
    if (error) throw error;
    res.json({ reports: data });
  } catch (error) {
    next(error);
  }
});

api.get('/attendance/audit', allowRoles('hod', 'principal', 'university_admin'), async (req, res, next) => {
  const { data, error } = await req.supabase.from('attendance_audit_logs')
    .select('id, original_status, modified_status, created_at, actor:profiles!attendance_audit_logs_actor_id_fkey(full_name), student_attendance!inner(students!inner(roll_number, full_name), attendance_sessions!inner(attendance_date, timetable_id, timetables!inner(class_id)))')
    .order('created_at', { ascending: false });
  if (error) return next(error);
  res.json({ audit_logs: data });
});

api.post('/attendance/corrections', allowRoles('faculty'), async (req, res, next) => {
  try {
    const input = parse(correctionRequest, req.body);
    const { data, error } = await req.supabase.rpc('request_attendance_correction', {
      p_student_attendance_id: input.student_attendance_id,
      p_requested_status: input.requested_status,
      p_reason: input.reason,
    });
    if (error) throw error;
    res.status(201).json({ correction_request_id: data });
  } catch (error) {
    next(error);
  }
});

api.get('/attendance/corrections', async (req, res, next) => {
  try {
    const input = parse(correctionListQuery, req.query);
    let query = req.supabase.from('attendance_edit_requests')
      .select('id, student_attendance_id, requested_status, reason, status, review_note, created_at, requester_id, student_attendance!inner(attendance_session_id, students!inner(roll_number, full_name), attendance_sessions!inner(attendance_date, timetable_id, timetables!inner(class_id, faculty_id)))')
      .order('created_at', { ascending: false });
    if (input.status) query = query.eq('status', input.status);
    const { data, error } = await query;
    if (error) throw error;
    res.json({ requests: data });
  } catch (error) {
    next(error);
  }
});

api.patch('/attendance/corrections/:id', allowRoles('hod', 'principal', 'university_admin'), async (req, res, next) => {
  try {
    const input = parse(correctionDecision, req.body);
    const requestId = parse(correctionId, req.params.id);
    const { data, error } = await req.supabase.rpc('review_attendance_correction', {
      p_request_id: requestId,
      p_decision: input.decision,
      p_review_note: input.review_note ?? null,
    });
    if (error) throw error;
    res.json({ request_id: data, status: input.decision });
  } catch (error) {
    next(error);
  }
});

api.patch('/students/:id', allowRoles('university_admin', 'principal', 'hod'), async (req, res, next) => {
      try {
        const id = parse(studentId, req.params.id);
        const input = parse(updateStudent, req.body);
        const { data, error } = await req.supabase.from('students').update(input)
          .eq('id', id)
          .select('id, class_id, roll_number, full_name, enrollment_number, is_active')
          .maybeSingle();
        if (error) throw error;
        if (!data) return res.status(404).json({ error: 'Student not found or inaccessible.' });
        res.json({ student: data });
      } catch (error) {
        next(error);
      }
    });

api.patch('/faculty/:id', allowRoles('university_admin', 'principal', 'hod'), async (req, res, next) => {
      try {
        const id = parse(facultyId, req.params.id);
        const input = parse(updateFaculty, req.body);
        const { data, error } = await req.supabase.from('faculty').update(input)
          .eq('profile_id', id)
          .select('profile_id, employee_number, profiles!inner(full_name, department_id)')
          .maybeSingle();
        if (error) throw error;
        if (!data) return res.status(404).json({ error: 'Faculty record not found or inaccessible.' });
        res.json({ faculty: data });
      } catch (error) {
        next(error);
      }
    });

api.get('/faculty-attendance', async (req, res, next) => {
      try {
        const input = parse(facultyAttendanceQuery, req.query);
        let query = req.supabase.from('faculty_attendance')
          .select('id, faculty_id, attendance_date, status, marked_at, profiles!faculty_attendance_faculty_id_fkey(full_name, department_id)')
          .order('attendance_date', { ascending: false });
        if (input.from) query = query.gte('attendance_date', input.from);
        if (input.to) query = query.lte('attendance_date', input.to);
        const { data, error } = await query;
        if (error) throw error;
        res.json({ attendance: data });
      } catch (error) {
        next(error);
      }
    });

api.post('/faculty-attendance', allowRoles('faculty'), async (req, res, next) => {
      try {
        const input = parse(facultyAttendanceSubmission, req.body);
        const { data, error } = await req.supabase.from('faculty_attendance')
          .insert({ ...input, faculty_id: req.user.id, marked_by: req.user.id })
          .select('id, faculty_id, attendance_date, status, marked_at')
          .single();
        if (error) throw error;
        res.status(201).json({ attendance: data });
      } catch (error) {
        next(error);
      }
    });

api.get('/lesson-plans', async (req, res, next) => {
      try {
        const { data, error } = await req.supabase.from('lesson_plans')
          .select('id, faculty_id, timetable_id, lesson_date, topic, description, teaching_methodology, learning_outcomes, status, rejection_reason, submitted_at, reviewed_by, reviewed_at, completed_at, created_at, updated_at, timetables!inner(class_id, subject_id, lecture_number, classes!inner(name, semester, division), subjects!inner(name, code))')
          .order('lesson_date', { ascending: false });
        if (error) throw error;
        res.json({ lesson_plans: data });
      } catch (error) {
        next(error);
      }
    });

api.post('/lesson-plans', allowRoles('faculty'), async (req, res, next) => {
      try {
        const input = parse(createLessonPlan, req.body);
        const { data, error } = await req.supabase.from('lesson_plans')
          .insert({ ...input, faculty_id: req.user.id })
          .select('id, faculty_id, timetable_id, lesson_date, topic, description, teaching_methodology, learning_outcomes, status, created_at, updated_at')
          .single();
        if (error) throw error;
        res.status(201).json({ lesson_plan: data });
      } catch (error) {
        next(error);
      }
    });

api.patch('/lesson-plans/:id', allowRoles('faculty'), async (req, res, next) => {
      try {
        const id = parse(lessonPlanId, req.params.id);
        const input = parse(updateLessonPlan, req.body);
        const { data, error } = await req.supabase.from('lesson_plans').update(input)
          .eq('id', id)
          .select('id, faculty_id, timetable_id, lesson_date, topic, description, teaching_methodology, learning_outcomes, status, rejection_reason, updated_at')
          .maybeSingle();
        if (error) throw error;
        if (!data) return res.status(404).json({ error: 'Lesson plan not found or is not editable.' });
        res.json({ lesson_plan: data });
      } catch (error) {
        next(error);
      }
    });

api.post('/lesson-plans/:id/submit', allowRoles('faculty'), async (req, res, next) => {
      try {
        const id = parse(lessonPlanId, req.params.id);
        const { data, error } = await req.supabase.rpc('submit_lesson_plan', { p_lesson_plan_id: id });
        if (error) throw error;
        res.json({ lesson_plan_id: data, status: 'submitted' });
      } catch (error) {
        next(error);
      }
    });

api.patch('/lesson-plans/:id/review', allowRoles('hod', 'principal', 'university_admin'), async (req, res, next) => {
      try {
        const id = parse(lessonPlanId, req.params.id);
        const input = parse(lessonPlanReview, req.body);
        const { data, error } = await req.supabase.rpc('review_lesson_plan', {
          p_lesson_plan_id: id,
          p_decision: input.decision,
          p_rejection_reason: input.rejection_reason ?? null,
        });
        if (error) throw error;
        res.json({ lesson_plan_id: data, status: input.decision });
      } catch (error) {
        next(error);
      }
    });

api.post('/lesson-plans/:id/complete', allowRoles('faculty'), async (req, res, next) => {
      try {
        const id = parse(lessonPlanId, req.params.id);
        const { data, error } = await req.supabase.rpc('complete_lesson_plan', { p_lesson_plan_id: id });
        if (error) throw error;
        res.json({ lesson_plan_id: data, status: 'completed' });
      } catch (error) {
        next(error);
      }
    });

api.get('/lesson-plans/:id/audit', async (req, res, next) => {
      try {
        const id = parse(lessonPlanId, req.params.id);
        const { data, error } = await req.supabase.from('lesson_plan_audit_logs')
          .select('id, actor_id, from_status, to_status, note, created_at, profiles!inner(full_name)')
          .eq('lesson_plan_id', id)
          .order('created_at', { ascending: false });
        if (error) throw error;
        res.json({ audit_logs: data });
      } catch (error) {
        next(error);
      }
    });

api.get('/notifications/unread-count', async (req, res, next) => {
      const { count, error } = await req.supabase.from('notification_receipts')
        .select('notification_id', { count: 'exact', head: true })
        .is('read_at', null).is('acknowledged_at', null);
      if (error) return next(error);
      res.json({ unread_count: count ?? 0 });
    });

api.get('/notifications', async (req, res, next) => {
      const { data, error } = await req.supabase.from('notifications')
        .select('id, sender_id, department_id, recipient_id, title, message, created_at, sender:profiles!notifications_sender_id_fkey(full_name), notification_receipts!inner(user_id, read_at, acknowledged_at)')
        .order('created_at', { ascending: false });
      if (error) return next(error);
      res.json({ notifications: data });
    });

    api.post('/notifications', allowRoles('hod', 'principal', 'university_admin'), async (req, res, next) => {
      try {
        const input = parse(createNotification, req.body);
        const { data, error } = await req.supabase.from('notifications')
          .insert({ ...input, sender_id: req.user.id })
          .select('id, department_id, recipient_id, title, message, created_at')
          .single();
        if (error) throw error;
        res.status(201).json({ notification: data });
      } catch (error) {
        next(error);
      }
    });

api.patch('/notifications/:id/receipt', async (req, res, next) => {
      try {
        const id = parse(notificationId, req.params.id);
        const { action } = parse(notificationReceiptAction, req.body);
        const now = new Date().toISOString();
        const changes = action === 'acknowledge'
          ? { read_at: now, acknowledged_at: now }
          : { read_at: now };
        const { data, error } = await req.supabase.from('notification_receipts').update(changes)
          .eq('notification_id', id)
          .eq('user_id', req.user.id)
          .select('notification_id, read_at, acknowledged_at')
          .maybeSingle();
        if (error) throw error;
        if (!data) return res.status(404).json({ error: 'Notification receipt not found.' });
        res.json({ receipt: data });
      } catch (error) {
        next(error);
      }
    });

api.get('/assignments', async (req, res, next) => {
      try {
        const input = parse(assignmentQuery, req.query);
        let query = req.supabase.from('assignments')
          .select('id, class_id, subject_id, faculty_id, title, description, due_at, created_at, updated_at, classes!inner(name, semester, division), subjects!inner(name, code), faculty!assignments_faculty_id_fkey(profiles!inner(full_name))')
          .order('due_at');
        if (input.class_id) query = query.eq('class_id', input.class_id);
        if (input.faculty_id) query = query.eq('faculty_id', input.faculty_id);
        const { data, error } = await query;
        if (error) throw error;
        res.json({ assignments: data });
      } catch (error) {
        next(error);
      }
    });

api.post('/assignments', allowRoles('university_admin', 'principal', 'hod', 'faculty'), async (req, res, next) => {
      try {
        const input = parse(createAssignment, req.body);
        const { data, error } = await req.supabase.from('assignments').insert(input)
          .select('id, class_id, subject_id, faculty_id, title, description, due_at, created_at, updated_at')
          .single();
        if (error) throw error;
        res.status(201).json({ assignment: data });
      } catch (error) {
        next(error);
      }
    });

api.patch('/assignments/:id', allowRoles('university_admin', 'principal', 'hod', 'faculty'), async (req, res, next) => {
      try {
        const id = parse(assignmentId, req.params.id);
        const input = parse(updateAssignment, req.body);
        const { data, error } = await req.supabase.from('assignments').update(input)
          .eq('id', id)
          .select('id, class_id, subject_id, faculty_id, title, description, due_at, updated_at')
          .maybeSingle();
        if (error) throw error;
        if (!data) return res.status(404).json({ error: 'Assignment not found or inaccessible.' });
        res.json({ assignment: data });
      } catch (error) {
        next(error);
      }
    });

api.patch('/timetable/:id', allowRoles('university_admin', 'principal', 'hod'), async (req, res, next) => {
      try {
        const id = parse(timetableId, req.params.id);
        const input = parse(updateTimetable, req.body);
        const { data, error } = await req.supabase.from('timetables').update(input)
          .eq('id', id)
          .select('id, class_id, subject_id, faculty_id, weekday, lecture_number, start_time, end_time, room')
          .maybeSingle();
        if (error) throw error;
        if (!data) return res.status(404).json({ error: 'Timetable entry not found or inaccessible.' });
        res.json({ timetable: data });
      } catch (error) {
        next(error);
      }
    });

api.delete('/timetable/:id', allowRoles('university_admin', 'principal', 'hod'), async (req, res, next) => {
      try {
        const id = parse(timetableId, req.params.id);
        const { data, error } = await req.supabase.from('timetables').delete()
          .eq('id', id).select('id').maybeSingle();
        if (error) throw error;
        if (!data) return res.status(404).json({ error: 'Timetable entry not found or inaccessible.' });
        res.status(204).end();
      } catch (error) {
        next(error);
      }
});
