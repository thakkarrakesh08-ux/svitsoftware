import { z } from 'zod';

const uuid = z.string().uuid();

export const studentQuery = z.object({
  class_id: uuid,
  include_inactive: z.enum(['true', 'false']).optional(),
});
export const departmentQuery = z.object({ department_id: uuid.optional() });
export const timetableQuery = z.object({
  class_id: uuid.optional(),
  faculty_id: uuid.optional(),
});
export const attendanceSessionId = uuid;
const studentFields = {
  class_id: uuid,
  roll_number: z.string().trim().min(1).max(30),
  full_name: z.string().trim().min(1).max(150),
  enrollment_number: z.string().trim().max(50).nullable().transform((value) => value || null).optional(),
};
export const createStudent = z.object(studentFields);
export const updateStudent = z.object({
  class_id: uuid.optional(),
  roll_number: studentFields.roll_number.optional(),
  full_name: studentFields.full_name.optional(),
  enrollment_number: z.string().trim().max(50).nullable().transform((value) => value || null).optional(),
  is_active: z.boolean().optional(),
}).refine((value) => Object.keys(value).length > 0, {
  message: 'At least one student field must be provided',
});

const timetableFields = {
  class_id: uuid,
  subject_id: uuid,
  faculty_id: uuid,
  weekday: z.number().int().min(1).max(7),
  lecture_number: z.number().int().positive(),
  start_time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  end_time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  room: z.string().trim().max(50).optional().nullable(),
};
const timetableTimeOrder = (value) => value.start_time < value.end_time;
export const createTimetable = z.object(timetableFields).refine(timetableTimeOrder, {
  message: 'end_time must be after start_time',
  path: ['end_time'],
});
export const updateTimetable = z.object({
  class_id: uuid.optional(),
  subject_id: uuid.optional(),
  faculty_id: uuid.optional(),
  weekday: z.number().int().min(1).max(7).optional(),
  lecture_number: z.number().int().positive().optional(),
  start_time: timetableFields.start_time.optional(),
  end_time: timetableFields.end_time.optional(),
  room: timetableFields.room,
}).refine((value) => Object.keys(value).length > 0, {
  message: 'At least one timetable field must be provided',
}).refine((value) => !value.start_time || !value.end_time || timetableTimeOrder(value), {
  message: 'end_time must be after start_time',
  path: ['end_time'],
});
export const studentId = uuid;
export const timetableId = uuid;
export const facultyId = uuid;
export const updateFaculty = z.object({
  employee_number: z.string().trim().min(1).max(50),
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
export const facultyAttendanceQuery = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
}).refine((value) => !value.from || !value.to || value.from <= value.to, {
  message: 'from must not be later than to',
  path: ['from'],
});
export const facultyAttendanceSubmission = z.object({
  attendance_date: z.iso.date(),
  status: z.enum(['present', 'absent', 'on_leave']),
});
const lessonPlanContent = {
  topic: z.string().trim().min(1).max(200),
  description: z.string().trim().max(4000),
  teaching_methodology: z.string().trim().max(2000),
  learning_outcomes: z.string().trim().max(2000),
};
export const createLessonPlan = z.object({
  timetable_id: uuid,
  lesson_date: z.iso.date(),
  topic: lessonPlanContent.topic,
  description: lessonPlanContent.description.optional().default(''),
  teaching_methodology: lessonPlanContent.teaching_methodology.optional().default(''),
  learning_outcomes: lessonPlanContent.learning_outcomes.optional().default(''),
});
export const updateLessonPlan = z.object({
  topic: lessonPlanContent.topic.optional(),
  description: lessonPlanContent.description.optional(),
  teaching_methodology: lessonPlanContent.teaching_methodology.optional(),
  learning_outcomes: lessonPlanContent.learning_outcomes.optional(),
}).refine((value) => Object.keys(value).length > 0, {
  message: 'At least one lesson plan field must be provided',
});
export const lessonPlanId = uuid;
export const lessonPlanReview = z.object({
  decision: z.enum(['approved', 'rejected']),
  rejection_reason: z.string().trim().max(1000).optional().nullable(),
}).refine((value) => value.decision !== 'rejected' || (value.rejection_reason?.length ?? 0) >= 5, {
  message: 'A rejection reason of at least five characters is required',
  path: ['rejection_reason'],
});
export const createNotification = z.object({
  department_id: uuid,
  recipient_id: uuid.optional().nullable(),
  title: z.string().trim().min(1).max(160),
  message: z.string().trim().min(1).max(4000),
});
export const notificationId = uuid;
export const notificationReceiptAction = z.object({
  action: z.enum(['read', 'acknowledge']),
});
export const assignmentQuery = z.object({
  class_id: uuid.optional(),
  faculty_id: uuid.optional(),
});
const assignmentFields = {
  class_id: uuid,
  subject_id: uuid,
  faculty_id: uuid,
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(4000).optional().default(''),
  due_at: z.iso.datetime(),
};
export const createAssignment = z.object(assignmentFields);
export const updateAssignment = z.object({
  class_id: uuid.optional(),
  subject_id: uuid.optional(),
  faculty_id: uuid.optional(),
  title: assignmentFields.title.optional(),
  description: z.string().trim().max(4000).optional(),
  due_at: assignmentFields.due_at.optional(),
}).refine((value) => Object.keys(value).length > 0, {
  message: 'At least one assignment field must be provided',
});
export const assignmentId = uuid;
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
