import { Router } from 'express';
import { allowRoles } from '../middleware/auth.js';
import {
  attendanceSubmission, correctionDecision, correctionRequest, createStudent,
  createTimetable, correctionId, attendanceReportQuery, attendanceSessionsQuery,
  correctionListQuery, departmentQuery, timetableQuery, attendanceSessionId,
  parse, studentQuery,
} from '../validators/schemas.js';

export const api = Router();

api.get('/me', (req, res) => res.json({ user: req.user }));

api.get('/departments', async (req, res, next) => {
  const { data, error } = await req.supabase.from('departments').select('id, name, code').order('name');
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

api.get('/faculty', allowRoles('admin', 'principal', 'hod'), async (req, res, next) => {
  const { data, error } = await req.supabase.from('faculty')
    .select('profile_id, employee_number, profiles!inner(full_name, department_id)')
    .order('employee_number');
  if (error) return next(error);
  res.json({ faculty: data });
});

api.get('/students', async (req, res, next) => {
  const { class_id } = parse(studentQuery, req.query);
  const { data, error } = await req.supabase.from('students')
    .select('id, class_id, roll_number, full_name, enrollment_number, is_active')
    .eq('class_id', class_id).eq('is_active', true).order('roll_number');
  if (error) return next(error);
  res.json({ students: data });
});

api.post('/students', allowRoles('admin', 'principal', 'hod'), async (req, res, next) => {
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

api.post('/timetable', allowRoles('admin', 'principal', 'hod'), async (req, res, next) => {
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

api.get('/attendance/audit', allowRoles('hod', 'principal', 'admin'), async (req, res, next) => {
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

api.patch('/attendance/corrections/:id', allowRoles('hod', 'principal', 'admin'), async (req, res, next) => {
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
