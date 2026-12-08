import { z } from 'zod';

const uuid = z.string().uuid();

export const studentQuery = z.object({ class_id: uuid });
export const departmentQuery = z.object({ department_id: uuid.optional() });
export const timetableQuery = z.object({
  class_id: uuid.optional(),
  faculty_id: uuid.optional(),
});
export const attendanceSessionId = uuid;
export const createStudent = z.object({
  class_id: uuid,
  roll_number: z.string().trim().min(1).max(30),
  full_name: z.string().trim().min(1).max(150),
  enrollment_number: z.string().trim().max(50).optional().nullable().transform((value) => value || null),
});

export const createTimetable = z.object({
  class_id: uuid,
  subject_id: uuid,
  faculty_id: uuid,
  weekday: z.number().int().min(1).max(7),
  lecture_number: z.number().int().positive(),
  start_time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  end_time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  room: z.string().trim().max(50).optional().nullable(),
}).refine((value) => value.start_time < value.end_time, {
  message: 'end_time must be after start_time',
  path: ['end_time'],
});

export const attendanceSubmission = z.object({
  timetable_id: uuid,
  attendance_date: z.iso.date(),
  records: z.array(z.object({
    student_id: uuid,
    status: z.enum(['present', 'absent', 'late', 'on_leave']),
  })).min(1),
});

export const correctionRequest = z.object({
  student_attendance_id: uuid,
  requested_status: z.enum(['present', 'absent', 'late', 'on_leave']),
  reason: z.string().trim().min(5).max(1000),
});

export const correctionDecision = z.object({
  decision: z.enum(['approved', 'rejected']),
  review_note: z.string().trim().max(1000).optional().nullable(),
});
export const correctionId = z.string().uuid();
export const attendanceReportQuery = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  class_id: uuid.optional(),
}).refine((value) => !value.from || !value.to || value.from <= value.to, {
  message: 'from must not be later than to',
  path: ['from'],
});
export const attendanceSessionsQuery = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  timetable_id: uuid.optional(),
}).refine((value) => !value.from || !value.to || value.from <= value.to, {
  message: 'from must not be later than to',
  path: ['from'],
});
export const correctionListQuery = z.object({
  status: z.enum(['pending', 'approved', 'rejected']).optional(),
});

export function parse(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) {
    const error = new Error(result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; '));
    error.status = 400;
    throw error;
  }
  return result.data;
}
