import { z } from 'zod';

// UUID validation
export const uuidSchema = z.string().uuid('Invalid UUID format');
export const optionalUuid = z.union([z.literal(''), z.string().uuid()]).optional().default('');

// Text fields
export const optionalText = (max: number) => z.string().trim().max(max).optional().default('');
export const requiredText = (max: number) => z.string().trim().min(1, 'This field is required').max(max);

// Date fields
export const optionalDate = z.union([z.literal(''), z.iso.date()]).optional().default('');
export const requiredDate = z.iso.date('Invalid date format');

// Numeric fields
export const optionalInt = z.union([z.literal(''), z.coerce.number().int()]).optional().default(0);
export const requiredInt = z.coerce.number().int().positive('Must be a positive integer');
export const optionalFloat = z.union([z.literal(''), z.coerce.number()]).optional().default(0);
export const requiredFloat = z.coerce.number().positive('Must be a positive number');

// Arrays
export const uuidArray = z.array(z.string().uuid()).default([]);
export const textArray = z.array(z.string().trim().min(1)).default([]);

// JSON
export const jsonSchema = z.record(z.unknown()).default({});

// ============================================
// Lesson Plan Template Schemas
// ============================================

export const lessonPlanTemplateConfigSchema = z.object({
  format: z.enum(['standard', 'detailed', 'outcome_based', 'custom']).default('standard'),
  sections: z.array(z.enum(['objectives', 'course_outcomes', 'programme_outcomes', 'units', 'topics', 'assessment', 'references'])).default(['objectives', 'units', 'topics']),
  unit_structure: z.object({
    required: z.boolean().default(true),
    max_units: z.number().int().positive().default(10),
    min_units: z.number().int().positive().default(1),
  }).default({ required: true, max_units: 10, min_units: 1 }),
  topic_structure: z.object({
    required: z.boolean().default(true),
    max_topics_per_unit: z.number().int().positive().default(20),
    allow_subtopics: z.boolean().default(true),
  }).default({ required: true, max_topics_per_unit: 20, allow_subtopics: true }),
  teaching_methods: z.array(z.object({
    id: z.string(),
    name: z.string(),
  })).default([]),
  teaching_aids: z.array(z.object({
    id: z.string(),
    name: z.string(),
  })).default([]),
  learning_outcomes_required: z.boolean().default(true),
  assessment_methods: z.array(z.object({
    id: z.string(),
    name: z.string(),
  })).default([]),
  lecture_duration_minutes: z.number().int().positive().default(50),
  planned_lecture_count: z.number().int().positive().default(45),
  review_workflow: z.object({
    hod_approval_required: z.boolean().default(true),
    principal_approval_required: z.boolean().default(false),
  }).default({ hod_approval_required: true, principal_approval_required: false }),
  approval_requirements: z.object({
    mandatory_fields: z.array(z.string()).default(['objectives', 'units', 'topics']),
    co_po_mapping_required: z.boolean().default(false),
  }).default({ mandatory_fields: ['objectives', 'units', 'topics'], co_po_mapping_required: false }),
  submission_deadline_days_before_start: z.number().int().nonnegative().default(7),
  academic_coverage_settings: z.object({
    calculation_method: z.enum(['topic_weight', 'lecture_count', 'hour_count']).default('topic_weight'),
    partial_credit_rules: z.record(z.number()).default({ PARTIALLY_COMPLETED: 0.5 }),
  }).default({ calculation_method: 'topic_weight', partial_credit_rules: { PARTIALLY_COMPLETED: 0.5 } }),
});

export const lessonPlanTemplateSchema = z.object({
  university_id: uuidSchema,
  college_id: optionalUuid,
  department_id: optionalUuid,
  programme_id: optionalUuid,
  subject_id: optionalUuid,
  template_name: requiredText(200),
  template_code: z.string().trim().min(1).max(50).regex(/^[A-Z][A-Z0-9._-]*$/, 'Invalid template code format'),
  description: optionalText(1000),
  configuration_json: lessonPlanTemplateConfigSchema.default({}),
  is_default: z.boolean().default(false),
  is_active: z.boolean().default(true),
});

export type LessonPlanTemplateInput = z.infer<typeof lessonPlanTemplateSchema>;
export type LessonPlanTemplateConfig = z.infer<typeof lessonPlanTemplateConfigSchema>;

// ============================================
// Lesson Plan Schemas
// ============================================

export const lessonPlanStatusEnum = z.enum([
  'DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED',
  'RETURNED_FOR_REVISION', 'RESUBMITTED', 'REJECTED', 'ARCHIVED'
]);

export const lessonPlanSchema = z.object({
  university_id: uuidSchema,
  college_id: uuidSchema,
  department_id: uuidSchema,
  branch_id: uuidSchema,
  programme_id: uuidSchema,
  academic_year_id: uuidSchema,
  semester_id: uuidSchema,
  division_id: uuidSchema,
  subject_id: uuidSchema,
  faculty_id: uuidSchema,
  faculty_subject_allocation_id: uuidSchema,
  lesson_plan_template_id: optionalUuid,
  lesson_plan_number: requiredText(50),
  title: requiredText(300),
  subject_name_snapshot: requiredText(200),
  subject_code_snapshot: requiredText(50),
  total_units: optionalInt,
  total_topics: optionalInt,
  planned_lectures: optionalInt,
  planned_hours: optionalFloat,
  status: lessonPlanStatusEnum.default('DRAFT'),
  submitted_at: z.union([z.literal(''), z.iso.datetime()]).optional().default(''),
  reviewed_by: optionalUuid,
  reviewed_at: z.union([z.literal(''), z.iso.datetime()]).optional().default(''),
  approved_at: z.union([z.literal(''), z.iso.datetime()]).optional().default(''),
  current_version: z.number().int().positive().default(1),
});

export type LessonPlanInput = z.infer<typeof lessonPlanSchema>;

// ============================================
// Lesson Plan Unit Schemas
// ============================================

export const lessonPlanUnitSchema = z.object({
  lesson_plan_id: uuidSchema,
  unit_number: z.number().int().positive('Unit number must be positive'),
  unit_title: requiredText(300),
  unit_description: optionalText(2000),
  planned_lectures: optionalInt,
  planned_hours: optionalFloat,
  unit_weightage: z.number().min(0).max(100).default(0),
  planned_start_date: optionalDate,
  planned_end_date: optionalDate,
  sequence_order: z.number().int().nonnegative().default(0),
}).refine(
  (data) => !data.planned_start_date || !data.planned_end_date || data.planned_end_date >= data.planned_start_date,
  { message: 'End date cannot be before start date', path: ['planned_end_date'] }
);

export type LessonPlanUnitInput = z.infer<typeof lessonPlanUnitSchema>;

// ============================================
// Lesson Plan Topic Schemas
// ============================================

export const topicStatusEnum = z.enum(['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'POSTPONED', 'CANCELLED']);

export const lessonPlanTopicSchema = z.object({
  lesson_plan_id: uuidSchema,
  unit_id: uuidSchema,
  topic_title: requiredText(300),
  subtopic: optionalText(300),
  topic_description: optionalText(2000),
  learning_outcomes: optionalText(2000),
  teaching_method_id: optionalUuid,
  teaching_aids: textArray,
  planned_lecture_count: z.number().int().positive().default(1),
  planned_duration_minutes: z.number().int().positive().default(50),
  planned_date: optionalDate,
  sequence_order: z.number().int().nonnegative().default(0),
  assessment_method: optionalText(200),
  reference_material: optionalText(2000),
  course_outcome_mapping: uuidArray,
  programme_outcome_mapping: uuidArray,
  status: topicStatusEnum.default('PLANNED'),
});

export type LessonPlanTopicInput = z.infer<typeof lessonPlanTopicSchema>;

// ============================================
// Lesson Plan Session Schemas
// ============================================

export const sessionStatusEnum = z.enum(['SCHEDULED', 'DELIVERED', 'POSTPONED', 'CANCELLED', 'PROXY_ASSIGNED']);

export const lessonPlanSessionSchema = z.object({
  lesson_plan_id: uuidSchema,
  unit_id: optionalUuid,
  topic_id: optionalUuid,
  timetable_entry_id: uuidSchema,
  planned_date: requiredDate,
  planned_start_time: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Invalid time format (HH:MM)'),
  planned_end_time: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Invalid time format (HH:MM)'),
  planned_duration_minutes: z.number().int().positive(),
  original_faculty_id: uuidSchema,
  assigned_faculty_id: optionalUuid,
  session_status: sessionStatusEnum.default('SCHEDULED'),
}).refine(
  (data) => data.planned_end_time > data.planned_start_time,
  { message: 'End time must be after start time', path: ['planned_end_time'] }
);

export type LessonPlanSessionInput = z.infer<typeof lessonPlanSessionSchema>;

// ============================================
// Lesson Plan Delivery Record Schemas
// ============================================

export const deliveryStatusEnum = z.enum([
  'COMPLETED', 'PARTIALLY_COMPLETED', 'POSTPONED', 'CANCELLED', 'NOT_DELIVERED'
]);

export const lessonPlanDeliverySchema = z.object({
  lesson_plan_id: uuidSchema,
  unit_id: optionalUuid,
  topic_id: optionalUuid,
  lesson_plan_session_id: optionalUuid,
  timetable_entry_id: uuidSchema,
  lecture_date: requiredDate,
  actual_start_time: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Invalid time format (HH:MM)').optional(),
  actual_end_time: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Invalid time format (HH:MM)').optional(),
  actual_duration_minutes: z.number().int().positive().optional(),
  original_faculty_id: uuidSchema,
  actual_delivering_faculty_id: uuidSchema,
  proxy_allocation_id: optionalUuid,
  delivery_status: deliveryStatusEnum.default('NOT_DELIVERED'),
  topics_covered: textArray,
  topics_not_covered: textArray,
  reason_for_deviation: optionalText(1000),
  teaching_method_used: optionalUuid,
  teaching_aids_used: textArray,
  student_engagement_notes: optionalText(2000),
  assessment_conducted: optionalText(1000),
  assignment_id: optionalUuid,
  faculty_remarks: optionalText(1000),
  submitted_at: z.iso.datetime().optional(),
  verified_by: optionalUuid,
  verified_at: z.union([z.literal(''), z.iso.datetime()]).optional().default(''),
});

export type LessonPlanDeliveryInput = z.infer<typeof lessonPlanDeliverySchema>;

// ============================================
// Lesson Plan Review Schemas
// ============================================

export const reviewStatusEnum = z.enum(['PENDING', 'APPROVED', 'RETURNED', 'REJECTED', 'CLARIFICATION_REQUESTED']);
export const reviewerRoleEnum = z.enum(['hod', 'principal', 'university_admin']);

export const lessonPlanReviewSchema = z.object({
  lesson_plan_id: uuidSchema,
  reviewer_id: uuidSchema,
  reviewer_role: reviewerRoleEnum,
  review_status: reviewStatusEnum.default('PENDING'),
  remarks: optionalText(2000),
  revision_required: z.boolean().default(false),
});

export type LessonPlanReviewInput = z.infer<typeof lessonPlanReviewSchema>;

// ============================================
// Lesson Plan Attachment Schemas
// ============================================

export const lessonPlanAttachmentSchema = z.object({
  lesson_plan_id: uuidSchema,
  topic_id: optionalUuid,
  delivery_record_id: optionalUuid,
  file_name: requiredText(255),
  storage_path: requiredText(500),
  mime_type: requiredText(100),
  file_size: z.number().int().nonnegative(),
  uploaded_by: uuidSchema,
}).refine(
  (data) => (data.topic_id !== undefined && data.delivery_record_id === undefined) ||
            (data.topic_id === undefined && data.delivery_record_id !== undefined) ||
            (data.topic_id === undefined && data.delivery_record_id === undefined),
  { message: 'Attach to either topic or delivery record, not both', path: ['topic_id'] }
);

export type LessonPlanAttachmentInput = z.infer<typeof lessonPlanAttachmentSchema>;

// ============================================
// Course Outcome Schemas
// ============================================

export const outcomeTypeEnum = z.enum(['CO', 'PO', 'PSO']);

export const courseOutcomeSchema = z.object({
  university_id: uuidSchema,
  college_id: uuidSchema,
  department_id: uuidSchema,
  programme_id: uuidSchema,
  subject_id: uuidSchema,
  outcome_code: z.string().trim().min(1).max(50).regex(/^[A-Z][A-Z0-9._-]*$/, 'Invalid outcome code format'),
  outcome_description: requiredText(1000),
  outcome_type: outcomeTypeEnum,
  is_active: z.boolean().default(true),
});

export type CourseOutcomeInput = z.infer<typeof courseOutcomeSchema>;

// ============================================
// Lesson Plan Settings Schemas
// ============================================

export const lessonPlanSettingsSchema = z.object({
  university_id: uuidSchema,
  college_id: optionalUuid,
  department_id: optionalUuid,
  academic_year_id: optionalUuid,
  setting_key: z.string().trim().min(1).max(100).regex(/^[a-z][a-z0-9_]*$/, 'Invalid setting key format'),
  setting_value: jsonSchema,
  is_active: z.boolean().default(true),
});

export type LessonPlanSettingsInput = z.infer<typeof lessonPlanSettingsSchema>;

// ============================================
// Filter and Query Schemas
// ============================================

export const lessonPlanFiltersSchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  q: z.string().trim().default(''),
  status: z.string().default('all'),
  college_id: optionalUuid,
  department_id: optionalUuid,
  programme_id: optionalUuid,
  branch_id: optionalUuid,
  academic_year_id: optionalUuid,
  semester_id: optionalUuid,
  division_id: optionalUuid,
  subject_id: optionalUuid,
  faculty_id: optionalUuid,
  template_id: optionalUuid,
  date_from: optionalDate,
  date_to: optionalDate,
});

export type LessonPlanFilters = z.infer<typeof lessonPlanFiltersSchema>;

export const deliveryFiltersSchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  q: z.string().trim().default(''),
  status: z.string().default('all'),
  college_id: optionalUuid,
  department_id: optionalUuid,
  faculty_id: optionalUuid,
  original_faculty_id: optionalUuid,
  date_from: optionalDate,
  date_to: optionalDate,
  lesson_plan_id: optionalUuid,
  verified_only: z.boolean().default(false),
});

export type DeliveryFilters = z.infer<typeof deliveryFiltersSchema>;

// ============================================
// Syllabus Coverage Calculation Method
// ============================================

export const coverageCalculationMethodEnum = z.enum(['topic_weight', 'lecture_count', 'hour_count']);

export const coverageSettingsSchema = z.object({
  calculation_method: coverageCalculationMethodEnum.default('topic_weight'),
  partial_credit_rules: z.record(z.number()).default({ PARTIALLY_COMPLETED: 0.5 }),
  include_verified_only: z.boolean().default(true),
});

export type CoverageSettings = z.infer<typeof coverageSettingsSchema>;

export const syllabusCoverageSchema = z.object({
  lesson_plan_id: uuidSchema,
  total_planned_units: z.number().int().nonnegative(),
  completed_units: z.number().int().nonnegative(),
  total_planned_topics: z.number().int().nonnegative(),
  completed_topics: z.number().int().nonnegative(),
  total_planned_lectures: z.number().int().nonnegative(),
  completed_lectures: z.number().int().nonnegative(),
  partially_completed_lectures: z.number().int().nonnegative(),
  postponed_lectures: z.number().int().nonnegative(),
  not_delivered_lectures: z.number().int().nonnegative(),
  planned_teaching_hours: z.number().nonnegative(),
  actual_delivered_hours: z.number().nonnegative(),
  remaining_topics: z.number().int().nonnegative(),
  remaining_lectures: z.number().int().nonnegative(),
  coverage_percentage: z.number().min(0).max(100),
  calculation_method: coverageCalculationMethodEnum,
});

export type SyllabusCoverage = z.infer<typeof syllabusCoverageSchema>;

// ============================================
// Form Data Parsing Helpers
// ============================================

export function parseJsonField(formData: FormData, fieldName: string, defaultValue: unknown = {}): unknown {
  const value = formData.get(fieldName);
  if (!value || typeof value !== 'string' || value.trim() === '') return defaultValue;
  try {
    return JSON.parse(value);
  } catch {
    return defaultValue;
  }
}

export function parseArrayField(formData: FormData, fieldName: string): string[] {
  const value = formData.get(fieldName);
  if (!value || typeof value !== 'string' || value.trim() === '') return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string' && v.trim() !== '') : [];
  } catch {
    return value.split(',').map(v => v.trim()).filter(Boolean);
  }
}

export function parseUuidArray(formData: FormData, fieldName: string): string[] {
  const value = formData.get(fieldName);
  if (!value || typeof value !== 'string' || value.trim() === '') return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)) : [];
  } catch {
    return value.split(',').map(v => v.trim()).filter(v => /^[0-9a-f-]{36}$/i.test(v));
  }
}

export function textField(formData: FormData, name: string): string {
  const v = formData.get(name);
  return typeof v === 'string' ? v.trim() : '';
}

export function uuidField(formData: FormData, name: string): string | null {
  const v = textField(formData, name);
  return v && /^[0-9a-f-]{36}$/i.test(v) ? v : null;
}

export function intField(formData: FormData, name: string, fallback = 0): number {
  const v = textField(formData, name);
  const n = Number(v);
  return Number.isFinite(n) && v !== '' ? n : fallback;
}

export function floatField(formData: FormData, name: string, fallback = 0): number {
  const v = textField(formData, name);
  const n = Number(v);
  return Number.isFinite(n) && v !== '' ? n : fallback;
}

export function boolField(formData: FormData, name: string): boolean {
  return formData.get(name) === 'on' || formData.get(name) === 'true';
}

export function dateField(formData: FormData, name: string): string {
  const v = textField(formData, name);
  return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
}