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

export const userQuery = z.object({
  search: z.string().trim().optional(),
  college_id: uuid.optional(),
  department_id: uuid.optional(),
  role_code: z.string().optional(),
  account_status: z.enum(['invited', 'active', 'inactive', 'suspended', 'archived']).optional(),
  page: z.string().regex(/^\d+$/).optional().transform((value) => value ? parseInt(value, 10) : 1).default(1),
  limit: z.string().regex(/^\d+$/).optional().transform((value) => value ? parseInt(value, 10) : 20).default(20),
});

const userBaseFields = {
  full_name: z.string().trim().min(1).max(150),
  display_name: z.string().trim().max(150).optional().nullable(),
  email: z.string().email().max(255),
  mobile_number: z.string().trim().max(20).optional().nullable(),
  profile_photo: z.string().url().optional().nullable(),
  employee_code: z.string().trim().max(50).optional().nullable(),
  student_code: z.string().trim().max(50).optional().nullable(),
  designation: z.string().trim().max(100).optional().nullable(),
  account_status: z.enum(['invited', 'active', 'inactive', 'suspended', 'archived']).optional(),
  must_change_password: z.boolean().optional(),
  college_id: uuid.optional().nullable(),
  department_id: uuid.optional().nullable(),
  role_code: z.string().trim().min(1).max(32),
};

export const createUser = z.object(userBaseFields);
export const updateUser = z.object({
  ...Object.fromEntries(
    Object.entries(userBaseFields).map(([key, schema]) => [key, schema.optional()])
  ),
}).refine((value) => Object.keys(value).length > 0, {
  message: 'At least one user field must be provided',
});

export const roleQuery = z.object({
  search: z.string().trim().optional(),
  is_system_role: z.enum(['true', 'false']).optional(),
  is_active: z.enum(['true', 'false']).optional(),
});

export const createRole = z.object({
  role_code: z.string().trim().min(1).max(32).regex(/^[a-z][a-z0-9_]{1,31}$/),
  role_name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).optional().nullable(),
  is_system_role: z.boolean().default(false),
  college_id: uuid.optional().nullable(),
});

export const updateRole = z.object({
  role_name: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(500).optional().nullable(),
  is_system_role: z.boolean().optional(),
  is_active: z.boolean().optional(),
  college_id: uuid.optional().nullable(),
}).refine((value) => Object.keys(value).length > 0, {
  message: 'At least one role field must be provided',
});

export const roleId = uuid;

export const permissionQuery = z.object({
  search: z.string().trim().optional(),
  module_name: z.string().optional(),
  is_active: z.enum(['true', 'false']).optional(),
});

export const permissionId = uuid;

export const rolePermissionUpdate = z.object({
  role_id: uuid,
  permissions: z.array(z.object({
    permission_id: uuid,
    is_allowed: z.boolean(),
  })).min(1),
});

export const userPermissionOverride = z.object({
  user_id: uuid,
  college_id: uuid.optional().nullable(),
  permission_id: uuid,
  is_allowed: z.boolean(),
  reason: z.string().trim().max(500).optional().nullable(),
  valid_from: z.iso.datetime().optional().nullable(),
  valid_until: z.iso.datetime().optional().nullable(),
});

export const userInvitationCreate = z.object({
  email: z.string().email().max(255),
  full_name: z.string().trim().min(1).max(150),
  role_id: uuid,
  college_id: uuid.optional().nullable(),
  department_id: uuid.optional().nullable(),
});

export const userInvitationId = uuid;

export const userActivityQuery = z.object({
  actor_id: uuid.optional(),
  entity_type: z.string().optional(),
  action: z.string().optional(),
  college_id: uuid.optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  page: z.string().regex(/^\d+$/).optional().transform((value) => value ? parseInt(value, 10) : 1).default(1),
  limit: z.string().regex(/^\d+$/).optional().transform((value) => value ? parseInt(value, 10) : 50).default(50),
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
