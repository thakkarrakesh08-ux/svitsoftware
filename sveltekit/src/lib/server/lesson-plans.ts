import { error, fail } from '@sveltejs/kit';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { RequestEvent } from '@sveltejs/kit';
import {
  lessonPlanTemplateSchema,
  lessonPlanSchema,
  lessonPlanUnitSchema,
  lessonPlanTopicSchema,
  lessonPlanSessionSchema,
  lessonPlanDeliverySchema,
  lessonPlanReviewSchema,
  lessonPlanAttachmentSchema,
  courseOutcomeSchema,
  lessonPlanSettingsSchema,
  lessonPlanFiltersSchema,
  deliveryFiltersSchema,
  type LessonPlanTemplateInput,
  type LessonPlanInput,
  type LessonPlanUnitInput,
  type LessonPlanTopicInput,
  type LessonPlanSessionInput,
  type LessonPlanDeliveryInput,
  type LessonPlanReviewInput,
  type LessonPlanAttachmentInput,
  type CourseOutcomeInput,
  type LessonPlanSettingsInput,
  type LessonPlanFilters,
  type DeliveryFilters,
  type SyllabusCoverage,
  textField,
  uuidField,
  intField,
  floatField,
  boolField,
  dateField,
  parseJsonField,
  parseArrayField,
  parseUuidArray,
} from '#lib/shared/lesson-plan-schemas';

export const LESSON_PLAN_MIGRATION_HINT =
  'This module needs migration 202612110025_phase14_lesson_plan_management.sql. Apply it in the Supabase SQL Editor, then reload.';

function friendlyRpcError(message: string): string {
  if (/does not exist|schema cache|could not find the function/i.test(message)) return LESSON_PLAN_MIGRATION_HINT;
  return message;
}

function rpcFail(err: { message: string }) {
  return fail(400, { error: friendlyRpcError(err.message) });
}

// ============================================
// Context Helpers
// ============================================

export type LessonPlanContext = {
  supabase: SupabaseClient;
  user: { id: string };
  university: { id: string };
  role: string | null;
  collegeId: string | null;
  departmentId: string | null;
  isAdmin: boolean;
  isManager: boolean;
  facultyId: string | null;
};

export async function lessonPlanContext(
  event: RequestEvent,
  allowedRoles?: string[]
): Promise<LessonPlanContext> {
  const supabase = event.locals.supabase;

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw error(401, 'Unauthorized');

  // Get user's active role assignment
  const { data: roles } = await supabase
    .from('user_roles')
    .select('role, university_id, college_id, department_id, is_active')
    .eq('user_id', user.id)
    .eq('is_active', true)
    .order('created_at', { ascending: false })
    .limit(1);

  const activeRole = roles?.[0];
  if (!activeRole) throw error(403, 'No active role assignment');

  if (allowedRoles && !allowedRoles.includes(activeRole.role)) {
    throw error(403, 'Insufficient permissions');
  }

  // Get faculty profile if faculty role
  let facultyId: string | null = null;
  if (activeRole.role === 'faculty') {
    const { data: faculty } = await supabase
      .from('faculty_profiles')
      .select('id')
      .eq('profile_id', user.id)
      .eq('university_id', activeRole.university_id)
      .maybeSingle();
    facultyId = faculty?.id ?? null;
  }

  return {
    supabase,
    user: { id: user.id },
    university: { id: activeRole.university_id },
    role: activeRole.role,
    collegeId: activeRole.college_id,
    departmentId: activeRole.department_id,
    isAdmin: activeRole.role === 'university_admin',
    isManager: ['university_admin', 'principal', 'hod'].includes(activeRole.role),
    facultyId,
  };
}

// ============================================
// Template Functions
// ============================================

export async function loadLessonPlanTemplates(
  ctx: LessonPlanContext,
  filters: { college_id?: string; department_id?: string; programme_id?: string; subject_id?: string } = {}
) {
  let query = ctx.supabase
    .from('lesson_plan_templates')
    .select('*')
    .eq('university_id', ctx.university.id)
    .eq('is_active', true)
    .order('created_at', { ascending: false });

  if (filters.college_id) query = query.eq('college_id', filters.college_id);
  if (filters.department_id) query = query.eq('department_id', filters.department_id);
  if (filters.programme_id) query = query.eq('programme_id', filters.programme_id);
  if (filters.subject_id) query = query.eq('subject_id', filters.subject_id);

  // Scope by role
  if (ctx.role === 'principal' && ctx.collegeId) {
    query = query.or(`college_id.eq.${ctx.collegeId},college_id.is.null`);
  } else if (ctx.role === 'hod' && ctx.collegeId && ctx.departmentId) {
    query = query.or(`college_id.eq.${ctx.collegeId},college_id.is.null`).eq('department_id', ctx.departmentId);
  }

  const { data, error: err } = await query;
  if (err) throw new Error(`Unable to load templates: ${err.message}. ${LESSON_PLAN_MIGRATION_HINT}`);
  return data ?? [];
}

export async function getLessonPlanTemplate(
  ctx: LessonPlanContext,
  id: string
) {
  const { data, error: err } = await ctx.supabase
    .from('lesson_plan_templates')
    .select('*')
    .eq('id', id)
    .eq('university_id', ctx.university.id)
    .maybeSingle();
  if (err) throw new Error(`Unable to load template: ${err.message}. ${LESSON_PLAN_MIGRATION_HINT}`);
  return data;
}

export async function createLessonPlanTemplateAction(event: RequestEvent) {
  const ctx = await lessonPlanContext(event, ['university_admin', 'principal']);
  const formData = await event.request.formData();

  const parsed = lessonPlanTemplateSchema.safeParse({
    university_id: ctx.university.id,
    college_id: uuidField(formData, 'college_id') || ctx.collegeId,
    department_id: uuidField(formData, 'department_id'),
    programme_id: uuidField(formData, 'programme_id'),
    subject_id: uuidField(formData, 'subject_id'),
    template_name: textField(formData, 'template_name'),
    template_code: textField(formData, 'template_code').toUpperCase(),
    description: textField(formData, 'description'),
    configuration_json: parseJsonField(formData, 'configuration_json'),
    is_default: boolField(formData, 'is_default'),
    is_active: boolField(formData, 'is_active'),
  });

  if (!parsed.success) {
    return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid template data' });
  }

  const { data, error: err } = await ctx.supabase
    .from('lesson_plan_templates')
    .insert({ ...parsed.data, created_by: ctx.user.id, updated_by: ctx.user.id })
    .select('id')
    .maybeSingle();

  if (err) return rpcFail(err);
  if (!data) return fail(500, { error: 'Template created but no ID returned' });

  return { success: true, id: data.id };
}

export async function updateLessonPlanTemplateAction(event: RequestEvent) {
  const ctx = await lessonPlanContext(event, ['university_admin', 'principal']);
  const formData = await event.request.formData();
  const id = uuidField(formData, 'id');
  if (!id) return fail(400, { error: 'Invalid template ID' });

  const parsed = lessonPlanTemplateSchema.partial().safeParse({
    college_id: uuidField(formData, 'college_id'),
    department_id: uuidField(formData, 'department_id'),
    programme_id: uuidField(formData, 'programme_id'),
    subject_id: uuidField(formData, 'subject_id'),
    template_name: textField(formData, 'template_name') || undefined,
    template_code: textField(formData, 'template_code')?.toUpperCase() || undefined,
    description: textField(formData, 'description') || undefined,
    configuration_json: parseJsonField(formData, 'configuration_json') || undefined,
    is_default: boolField(formData, 'is_default'),
    is_active: boolField(formData, 'is_active'),
  });

  if (!parsed.success) {
    return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid template data' });
  }

  const { data, error: err } = await ctx.supabase
    .from('lesson_plan_templates')
    .update({ ...parsed.data, updated_by: ctx.user.id })
    .eq('id', id)
    .eq('university_id', ctx.university.id)
    .select('id')
    .maybeSingle();

  if (err) return rpcFail(err);
  if (!data) return fail(404, { error: 'Template not found' });

  return { success: true, id: data.id };
}

// ============================================
// Lesson Plan Functions
// ============================================

export async function loadLessonPlanOptions(ctx: LessonPlanContext) {
  type TemplateRow = { id: string; template_name: string; template_code: string; college_id: string | null; department_id: string | null; programme_id: string | null; subject_id: string | null; is_active: boolean };
  const [colleges, departments, programmes, branches, semesters, years, subjects, faculty, allocations, templates] = await Promise.all([
    ctx.supabase.from('colleges').select('id, college_name, college_code, is_active').eq('university_id', ctx.university.id).order('college_name'),
    ctx.supabase.from('departments').select('id, department_name, department_code, college_id, is_active').eq('university_id', ctx.university.id).order('department_name'),
    ctx.supabase.from('programmes').select('id, programme_name, programme_code, college_id, is_active').eq('university_id', ctx.university.id).order('programme_name'),
    ctx.supabase.from('branches').select('id, branch_name, branch_code, college_id, department_id, programme_id, is_active').eq('university_id', ctx.university.id).order('branch_name'),
    ctx.supabase.from('semesters').select('id, semester_name, semester_number, branch_id, is_active').eq('university_id', ctx.university.id).order('semester_number'),
    ctx.supabase.from('academic_years').select('id, year_name, college_id, is_active, is_current').eq('university_id', ctx.university.id).order('start_date', { ascending: false }),
    ctx.supabase.from('subjects').select('id, subject_name, subject_code, college_id, department_id, is_active').eq('university_id', ctx.university.id).order('subject_name'),
    ctx.supabase.from('faculty_profiles').select('id, full_name, employee_code, college_id, primary_department_id, employment_status').eq('university_id', ctx.university.id).eq('employment_status', 'Active').order('full_name'),
    ctx.supabase.from('faculty_subject_allocations').select('id, faculty_id, academic_year_id, department_id, branch_id, semester_id, division_id, subject_id, allocation_type, is_active, college_id').eq('university_id', ctx.university.id).eq('is_active', true),
    ctx.supabase.from('lesson_plan_templates').select('id, template_name, template_code, college_id, department_id, programme_id, subject_id, is_active').eq('university_id', ctx.university.id).eq('is_active', true),
  ]);

  for (const r of [colleges, departments, programmes, branches, semesters, years, subjects, faculty, allocations, templates]) {
    if (r.error) throw new Error(`Unable to load options: ${r.error.message}. ${LESSON_PLAN_MIGRATION_HINT}`);
  }

  // Scope by role
  let scopedDepartments = departments.data ?? [];
  let scopedProgrammes = programmes.data ?? [];
  let scopedBranches = branches.data ?? [];
  let scopedSubjects = subjects.data ?? [];
  let scopedFaculty = faculty.data ?? [];
  let scopedAllocations = allocations.data ?? [];
  let scopedTemplates = templates.data ?? [];

  if (ctx.role === 'principal' && ctx.collegeId) {
    scopedDepartments = scopedDepartments.filter(d => d.college_id === ctx.collegeId);
    scopedProgrammes = scopedProgrammes.filter(p => p.college_id === ctx.collegeId);
    scopedBranches = scopedBranches.filter(b => b.college_id === ctx.collegeId);
    scopedSubjects = scopedSubjects.filter(s => s.college_id === ctx.collegeId);
    scopedFaculty = scopedFaculty.filter(f => f.college_id === ctx.collegeId);
    scopedAllocations = scopedAllocations.filter(a => a.college_id === ctx.collegeId);
    scopedTemplates = scopedTemplates.filter(t => !t.college_id || t.college_id === ctx.collegeId);
  } else if (ctx.role === 'hod' && ctx.collegeId && ctx.departmentId) {
    scopedDepartments = scopedDepartments.filter(d => d.id === ctx.departmentId);
    scopedProgrammes = scopedProgrammes; // programmes are college-level
    scopedBranches = scopedBranches.filter(b => b.department_id === ctx.departmentId && b.college_id === ctx.collegeId);
    scopedSubjects = scopedSubjects.filter(s => s.department_id === ctx.departmentId && s.college_id === ctx.collegeId);
    scopedFaculty = scopedFaculty.filter(f => f.primary_department_id === ctx.departmentId && f.college_id === ctx.collegeId);
    scopedAllocations = scopedAllocations.filter(a => a.department_id === ctx.departmentId && a.college_id === ctx.collegeId);
    scopedTemplates = scopedTemplates.filter(t => (!t.college_id || t.college_id === ctx.collegeId) && (!t.department_id || t.department_id === ctx.departmentId));
  } else if (ctx.role === 'faculty' && ctx.facultyId) {
    scopedFaculty = scopedFaculty.filter(f => f.id === ctx.facultyId);
    scopedAllocations = scopedAllocations.filter(a => a.faculty_id === ctx.facultyId);
  }

  return {
    colleges: colleges.data ?? [],
    departments: scopedDepartments,
    programmes: scopedProgrammes,
    branches: scopedBranches,
    semesters: semesters.data ?? [],
    academicYears: years.data ?? [],
    subjects: scopedSubjects,
    faculty: scopedFaculty,
    allocations: scopedAllocations,
    templates: scopedTemplates,
  };
}

export async function listLessonPlans(ctx: LessonPlanContext, filters: LessonPlanFilters) {
  const pageSize = Math.min(Math.max(filters.pageSize, 1), 100);
  const page = Math.max(filters.page, 1);

  let query = ctx.supabase
    .from('lesson_plans')
    .select(`
      *,
      faculty:faculty_profiles!lesson_plans_faculty_id_fkey(id, full_name, employee_code),
      subject:subjects!lesson_plans_subject_id_fkey(id, subject_name, subject_code),
      branch:branches!lesson_plans_branch_id_fkey(id, branch_name, branch_code),
      semester:semesters!lesson_plans_semester_id_fkey(id, semester_name, semester_number),
      division:divisions!lesson_plans_division_id_fkey(id, division_name, division_code),
      academic_year:academic_years!lesson_plans_academic_year_id_fkey(id, year_name),
      template:lesson_plan_templates!lesson_plans_lesson_plan_template_id_fkey(id, template_name)
    `, { count: 'exact' })
    .eq('university_id', ctx.university.id)
    .order('created_at', { ascending: false });

  // Role-based scoping
  if (ctx.role === 'faculty' && ctx.facultyId) {
    query = query.eq('faculty_id', ctx.facultyId);
  } else if (ctx.role === 'hod' && ctx.departmentId) {
    query = query.eq('department_id', ctx.departmentId);
  } else if (ctx.role === 'principal' && ctx.collegeId) {
    query = query.eq('college_id', ctx.collegeId);
  }

  // Filters
  if (filters.status && filters.status !== 'all') query = query.eq('status', filters.status);
  if (filters.college_id) query = query.eq('college_id', filters.college_id);
  if (filters.department_id) query = query.eq('department_id', filters.department_id);
  if (filters.programme_id) query = query.eq('programme_id', filters.programme_id);
  if (filters.branch_id) query = query.eq('branch_id', filters.branch_id);
  if (filters.academic_year_id) query = query.eq('academic_year_id', filters.academic_year_id);
  if (filters.semester_id) query = query.eq('semester_id', filters.semester_id);
  if (filters.division_id) query = query.eq('division_id', filters.division_id);
  if (filters.subject_id) query = query.eq('subject_id', filters.subject_id);
  if (filters.faculty_id) query = query.eq('faculty_id', filters.faculty_id);
  if (filters.template_id) query = query.eq('lesson_plan_template_id', filters.template_id);
  if (filters.date_from) query = query.gte('created_at', filters.date_from);
  if (filters.date_to) query = query.lte('created_at', filters.date_to);
  if (filters.q) {
    const search = `%${filters.q.replace(/[(),%]/g, ' ').trim()}%`;
    query = query.or(`title.ilike.${search},lesson_plan_number.ilike.${search},subject_name_snapshot.ilike.${search}`);
  }

  const from = (page - 1) * pageSize;
  const { data, error: err, count } = await query.range(from, from + pageSize - 1);

  if (err) throw new Error(`Unable to load lesson plans: ${err.message}. ${LESSON_PLAN_MIGRATION_HINT}`);

  const totalRows = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));

  return {
    rows: data ?? [],
    filters,
    totalRows,
    page,
    pageSize,
    totalPages,
  };
}

export async function getLessonPlan(ctx: LessonPlanContext, id: string) {
  const { data, error: err } = await ctx.supabase
    .from('lesson_plans')
    .select(`
      *,
      faculty:faculty_profiles!lesson_plans_faculty_id_fkey(id, full_name, employee_code, official_email),
      subject:subjects!lesson_plans_subject_id_fkey(id, subject_name, subject_code, credits, lecture_hours, tutorial_hours, practical_hours),
      branch:branches!lesson_plans_branch_id_fkey(id, branch_name, branch_code),
      semester:semesters!lesson_plans_semester_id_fkey(id, semester_name, semester_number),
      division:divisions!lesson_plans_division_id_fkey(id, division_name, division_code, capacity),
      academic_year:academic_years!lesson_plans_academic_year_id_fkey(id, year_name, start_date, end_date),
      template:lesson_plan_templates!lesson_plans_lesson_plan_template_id_fkey(id, template_name, template_code, configuration_json),
      allocation:faculty_subject_allocations!lesson_plans_faculty_subject_allocation_id_fkey(id, allocation_type)
    `)
    .eq('id', id)
    .eq('university_id', ctx.university.id)
    .maybeSingle();

  if (err) throw new Error(`Unable to load lesson plan: ${err.message}. ${LESSON_PLAN_MIGRATION_HINT}`);
  if (!data) throw error(404, 'Lesson plan not found');

  // Load units and topics
  const [{ data: units }, { data: topics }, { data: sessions }, { data: deliveries }, { data: reviews }, { data: attachments }, { data: events }] = await Promise.all([
    ctx.supabase.from('lesson_plan_units').select('*').eq('lesson_plan_id', id).order('sequence_order'),
    ctx.supabase.from('lesson_plan_topics').select('*').eq('lesson_plan_id', id).order('unit_id, sequence_order'),
    ctx.supabase.from('lesson_plan_sessions').select('*, timetable_entry:timetable_entries!lesson_plan_sessions_timetable_entry_id_fkey(*, working_day:working_days!timetable_entries_day_id_fkey(day_name, day_code), time_slot:time_slots!timetable_entries_time_slot_id_fkey(slot_name, start_time, end_time), room:rooms!timetable_entries_room_id_fkey(room_name, room_code))').eq('lesson_plan_id', id).order('planned_date, planned_start_time'),
    ctx.supabase.from('lesson_plan_delivery_records').select('*, proxy:proxy_allocations!lesson_plan_delivery_records_proxy_allocation_id_fkey(id, allocation_number, allocation_status), assignment:assignments!lesson_plan_delivery_records_assignment_id_fkey(id, title)').eq('lesson_plan_id', id).order('lecture_date, actual_start_time'),
    ctx.supabase.from('lesson_plan_reviews').select('*, reviewer:profiles!lesson_plan_reviews_reviewer_id_fkey(full_name, email)').eq('lesson_plan_id', id).order('reviewed_at', { ascending: false }),
    ctx.supabase.from('lesson_plan_attachments').select('*').eq('lesson_plan_id', id).order('created_at', { ascending: false }),
    ctx.supabase.from('lesson_plan_events').select('*, performed_by_user:profiles!lesson_plan_events_performed_by_fkey(full_name, email)').eq('lesson_plan_id', id).order('performed_at', { ascending: false }).limit(100),
  ]);

  return {
    ...data,
    units: units ?? [],
    topics: topics ?? [],
    sessions: sessions ?? [],
    deliveries: deliveries ?? [],
    reviews: reviews ?? [],
    attachments: attachments ?? [],
    events: events ?? [],
  };
}

export async function createLessonPlanAction(event: RequestEvent) {
  const ctx = await lessonPlanContext(event, ['faculty']);
  if (!ctx.facultyId) return fail(403, { error: 'Faculty profile not found' });

  const formData = await event.request.formData();

  const parsed = lessonPlanSchema.safeParse({
    university_id: ctx.university.id,
    college_id: uuidField(formData, 'college_id') || ctx.collegeId,
    department_id: uuidField(formData, 'department_id') || ctx.departmentId,
    branch_id: uuidField(formData, 'branch_id'),
    programme_id: uuidField(formData, 'programme_id'),
    academic_year_id: uuidField(formData, 'academic_year_id'),
    semester_id: uuidField(formData, 'semester_id'),
    division_id: uuidField(formData, 'division_id'),
    subject_id: uuidField(formData, 'subject_id'),
    faculty_id: ctx.facultyId,
    faculty_subject_allocation_id: uuidField(formData, 'faculty_subject_allocation_id'),
    lesson_plan_template_id: uuidField(formData, 'lesson_plan_template_id'),
    lesson_plan_number: textField(formData, 'lesson_plan_number'),
    title: textField(formData, 'title'),
    subject_name_snapshot: textField(formData, 'subject_name_snapshot'),
    subject_code_snapshot: textField(formData, 'subject_code_snapshot'),
    total_units: intField(formData, 'total_units'),
    total_topics: intField(formData, 'total_topics'),
    planned_lectures: intField(formData, 'planned_lectures'),
    planned_hours: floatField(formData, 'planned_hours'),
    status: 'DRAFT',
  });

  if (!parsed.success) {
    return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid lesson plan data' });
  }

  const { data, error: err } = await ctx.supabase
    .from('lesson_plans')
    .insert({ ...parsed.data, created_by: ctx.user.id, updated_by: ctx.user.id })
    .select('id')
    .maybeSingle();

  if (err) return rpcFail(err);
  if (!data) return fail(500, { error: 'Lesson plan created but no ID returned' });

  // Log event
  await ctx.supabase.rpc('log_lesson_plan_event', {
    p_lesson_plan_id: data.id,
    p_event_type: 'CREATED',
    p_new_value: parsed.data,
    p_remarks: 'Lesson plan created',
  });

  return { success: true, id: data.id };
}

export async function updateLessonPlanAction(event: RequestEvent) {
  const ctx = await lessonPlanContext(event, ['faculty', 'hod', 'principal', 'university_admin']);
  const formData = await event.request.formData();
  const id = uuidField(formData, 'id');
  if (!id) return fail(400, { error: 'Invalid lesson plan ID' });

  // Get existing plan to check permissions
  const { data: existing } = await ctx.supabase
    .from('lesson_plans')
    .select('faculty_id, status, college_id, department_id')
    .eq('id', id)
    .eq('university_id', ctx.university.id)
    .maybeSingle();

  if (!existing) return fail(404, { error: 'Lesson plan not found' });

  // Faculty can only edit own draft/rejected/returned plans
  if (ctx.role === 'faculty') {
    if (existing.faculty_id !== ctx.facultyId) return fail(403, { error: 'Not your lesson plan' });
    if (!['DRAFT', 'REJECTED', 'RETURNED_FOR_REVISION'].includes(existing.status)) {
      return fail(403, { error: 'Cannot edit approved or submitted lesson plan' });
    }
  }

  const parsed = lessonPlanSchema.partial().safeParse({
    title: textField(formData, 'title') || undefined,
    total_units: intField(formData, 'total_units') || undefined,
    total_topics: intField(formData, 'total_topics') || undefined,
    planned_lectures: intField(formData, 'planned_lectures') || undefined,
    planned_hours: floatField(formData, 'planned_hours') || undefined,
    lesson_plan_template_id: uuidField(formData, 'lesson_plan_template_id') || undefined,
  });

  if (!parsed.success) {
    return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid lesson plan data' });
  }

  const { data, error: err } = await ctx.supabase
    .from('lesson_plans')
    .update({ ...parsed.data, updated_by: ctx.user.id })
    .eq('id', id)
    .eq('university_id', ctx.university.id)
    .select('id')
    .maybeSingle();

  if (err) return rpcFail(err);
  if (!data) return fail(404, { error: 'Lesson plan not found' });

  // Log event
  await ctx.supabase.rpc('log_lesson_plan_event', {
    p_lesson_plan_id: id,
    p_event_type: 'UPDATED',
    p_new_value: parsed.data,
    p_remarks: 'Lesson plan updated',
  });

  return { success: true, id: data.id };
}

export async function submitLessonPlanAction(event: RequestEvent) {
  const ctx = await lessonPlanContext(event, ['faculty']);
  const formData = await event.request.formData();
  const id = uuidField(formData, 'id');
  if (!id) return fail(400, { error: 'Invalid lesson plan ID' });

  const { data: existing } = await ctx.supabase
    .from('lesson_plans')
    .select('faculty_id, status')
    .eq('id', id)
    .eq('university_id', ctx.university.id)
    .maybeSingle();

  if (!existing) return fail(404, { error: 'Lesson plan not found' });
  if (existing.faculty_id !== ctx.facultyId) return fail(403, { error: 'Not your lesson plan' });
  if (!['DRAFT', 'REJECTED', 'RETURNED_FOR_REVISION'].includes(existing.status)) {
    return fail(403, { error: 'Only draft or rejected lesson plans can be submitted' });
  }

  // Validate mandatory fields based on template or default settings
  const { data: plan } = await ctx.supabase
    .from('lesson_plans')
    .select('*, template:lesson_plan_templates!lesson_plans_lesson_plan_template_id_fkey(configuration_json)')
    .eq('id', id)
    .maybeSingle();

  if (plan?.template?.configuration_json) {
    const config = plan.template.configuration_json as Record<string, unknown>;
    const mandatoryFields = (config.approval_requirements as Record<string, unknown>)?.mandatory_fields as string[] ?? ['objectives', 'units', 'topics'];

    // Check units
    if (mandatoryFields.includes('units')) {
      const { count } = await ctx.supabase
        .from('lesson_plan_units')
        .select('id', { count: 'exact', head: true })
        .eq('lesson_plan_id', id);
      if (!count || count === 0) {
        return fail(400, { error: 'At least one unit is required' });
      }
    }

    // Check topics
    if (mandatoryFields.includes('topics')) {
      const { count } = await ctx.supabase
        .from('lesson_plan_topics')
        .select('id', { count: 'exact', head: true })
        .eq('lesson_plan_id', id);
      if (!count || count === 0) {
        return fail(400, { error: 'At least one topic is required' });
      }
    }
  }

  const { data, error: err } = await ctx.supabase
    .from('lesson_plans')
    .update({
      status: 'SUBMITTED',
      submitted_at: new Date().toISOString(),
      reviewed_by: null,
      reviewed_at: null,
      updated_by: ctx.user.id,
    })
    .eq('id', id)
    .eq('university_id', ctx.university.id)
    .select('id')
    .maybeSingle();

  if (err) return rpcFail(err);
  if (!data) return fail(500, { error: 'Failed to submit lesson plan' });

  // Log event
  await ctx.supabase.rpc('log_lesson_plan_event', {
    p_lesson_plan_id: id,
    p_event_type: 'SUBMITTED',
    p_old_value: { status: existing.status },
    p_new_value: { status: 'SUBMITTED' },
    p_remarks: 'Lesson plan submitted for HOD review',
  });

  return { success: true, id: data.id };
}

export async function reviewLessonPlanAction(event: RequestEvent) {
  const ctx = await lessonPlanContext(event, ['hod', 'principal', 'university_admin']);
  const formData = await event.request.formData();
  const id = uuidField(formData, 'id');
  const decision = textField(formData, 'decision'); // APPROVED, RETURNED_FOR_REVISION, REJECTED
  const remarks = textField(formData, 'remarks');
  const revisionRequired = boolField(formData, 'revision_required');

  if (!id) return fail(400, { error: 'Invalid lesson plan ID' });
  if (!['APPROVED', 'RETURNED_FOR_REVISION', 'REJECTED'].includes(decision)) {
    return fail(400, { error: 'Invalid decision' });
  }
  if ((decision === 'RETURNED_FOR_REVISION' || decision === 'REJECTED') && !remarks.trim()) {
    return fail(400, { error: 'Remarks are required for rejection or return' });
  }

  const { data: existing } = await ctx.supabase
    .from('lesson_plans')
    .select('status, department_id, college_id')
    .eq('id', id)
    .eq('university_id', ctx.university.id)
    .maybeSingle();

  if (!existing) return fail(404, { error: 'Lesson plan not found' });
  if (existing.status !== 'SUBMITTED' && existing.status !== 'UNDER_REVIEW' && existing.status !== 'RESUBMITTED') {
    return fail(403, { error: 'Lesson plan is not in a reviewable state' });
  }

  // Check department/college scope
  if (ctx.role === 'hod' && existing.department_id !== ctx.departmentId) {
    return fail(403, { error: 'Not your department' });
  }
  if (ctx.role === 'principal' && existing.college_id !== ctx.collegeId) {
    return fail(403, { error: 'Not your college' });
  }

  const now = new Date().toISOString();
  const updates: Record<string, unknown> = {
    status: decision,
    reviewed_by: ctx.user.id,
    reviewed_at: now,
    updated_by: ctx.user.id,
  };

  if (decision === 'APPROVED') {
    updates.approved_at = now;
  }

  const { data, error: err } = await ctx.supabase
    .from('lesson_plans')
    .update(updates)
    .eq('id', id)
    .eq('university_id', ctx.university.id)
    .select('id')
    .maybeSingle();

  if (err) return rpcFail(err);
  if (!data) return fail(500, { error: 'Failed to review lesson plan' });

  // Create review record
  await ctx.supabase.from('lesson_plan_reviews').insert({
    lesson_plan_id: id,
    reviewer_id: ctx.user.id,
    reviewer_role: ctx.role!,
    review_status: decision === 'APPROVED' ? 'APPROVED' : decision === 'RETURNED_FOR_REVISION' ? 'RETURNED' : 'REJECTED',
    remarks: remarks || null,
    revision_required: revisionRequired,
  });

  // Log event
  await ctx.supabase.rpc('log_lesson_plan_event', {
    p_lesson_plan_id: id,
    p_event_type: 'REVIEWED',
    p_old_value: { status: existing.status },
    p_new_value: { status: decision, remarks, revision_required: revisionRequired },
    p_remarks: `Lesson plan ${decision.toLowerCase().replace('_', ' ')}`,
  });

  return { success: true, id: data.id };
}

// ============================================
// Unit Functions
// ============================================

export async function createLessonPlanUnitAction(event: RequestEvent) {
  const ctx = await lessonPlanContext(event, ['faculty', 'hod', 'principal', 'university_admin']);
  const formData = await event.request.formData();
  const lessonPlanId = uuidField(formData, 'lesson_plan_id');
  if (!lessonPlanId) return fail(400, { error: 'Invalid lesson plan ID' });

  // Check permissions
  const { data: plan } = await ctx.supabase
    .from('lesson_plans')
    .select('faculty_id, status, department_id, college_id')
    .eq('id', lessonPlanId)
    .eq('university_id', ctx.university.id)
    .maybeSingle();

  if (!plan) return fail(404, { error: 'Lesson plan not found' });
  if (ctx.role === 'faculty' && plan.faculty_id !== ctx.facultyId) return fail(403, { error: 'Not your lesson plan' });
  if (ctx.role === 'faculty' && !['DRAFT', 'REJECTED', 'RETURNED_FOR_REVISION'].includes(plan.status)) {
    return fail(403, { error: 'Cannot modify approved lesson plan' });
  }
  if (ctx.role === 'hod' && plan.department_id !== ctx.departmentId) return fail(403, { error: 'Not your department' });
  if (ctx.role === 'principal' && plan.college_id !== ctx.collegeId) return fail(403, { error: 'Not your college' });

  const parsed = lessonPlanUnitSchema.safeParse({
    lesson_plan_id: lessonPlanId,
    unit_number: intField(formData, 'unit_number'),
    unit_title: textField(formData, 'unit_title'),
    unit_description: textField(formData, 'unit_description'),
    planned_lectures: intField(formData, 'planned_lectures'),
    planned_hours: floatField(formData, 'planned_hours'),
    unit_weightage: floatField(formData, 'unit_weightage'),
    planned_start_date: dateField(formData, 'planned_start_date') || null,
    planned_end_date: dateField(formData, 'planned_end_date') || null,
    sequence_order: intField(formData, 'sequence_order'),
  });

  if (!parsed.success) {
    return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid unit data' });
  }

  const { data, error: err } = await ctx.supabase
    .from('lesson_plan_units')
    .insert(parsed.data)
    .select('id')
    .maybeSingle();

  if (err) return rpcFail(err);
  if (!data) return fail(500, { error: 'Unit created but no ID returned' });

  // Update lesson plan totals
  await updateLessonPlanTotals(ctx.supabase, lessonPlanId);

  // Log event
  await ctx.supabase.rpc('log_lesson_plan_event', {
    p_lesson_plan_id: lessonPlanId,
    p_event_type: 'UNIT_ADDED',
    p_new_value: parsed.data,
    p_remarks: `Unit ${parsed.data.unit_number} added`,
  });

  return { success: true, id: data.id };
}

export async function updateLessonPlanUnitAction(event: RequestEvent) {
  const ctx = await lessonPlanContext(event, ['faculty', 'hod', 'principal', 'university_admin']);
  const formData = await event.request.formData();
  const id = uuidField(formData, 'id');
  const lessonPlanId = uuidField(formData, 'lesson_plan_id');
  if (!id || !lessonPlanId) return fail(400, { error: 'Invalid IDs' });

  // Check permissions (similar to create)
  const { data: plan } = await ctx.supabase
    .from('lesson_plans')
    .select('faculty_id, status, department_id, college_id')
    .eq('id', lessonPlanId)
    .eq('university_id', ctx.university.id)
    .maybeSingle();

  if (!plan) return fail(404, { error: 'Lesson plan not found' });
  if (ctx.role === 'faculty' && plan.faculty_id !== ctx.facultyId) return fail(403, { error: 'Not your lesson plan' });
  if (ctx.role === 'faculty' && !['DRAFT', 'REJECTED', 'RETURNED_FOR_REVISION'].includes(plan.status)) {
    return fail(403, { error: 'Cannot modify approved lesson plan' });
  }
  if (ctx.role === 'hod' && plan.department_id !== ctx.departmentId) return fail(403, { error: 'Not your department' });
  if (ctx.role === 'principal' && plan.college_id !== ctx.collegeId) return fail(403, { error: 'Not your college' });

  const parsed = lessonPlanUnitSchema.partial().safeParse({
    unit_number: intField(formData, 'unit_number') || undefined,
    unit_title: textField(formData, 'unit_title') || undefined,
    unit_description: textField(formData, 'unit_description') || undefined,
    planned_lectures: intField(formData, 'planned_lectures') || undefined,
    planned_hours: floatField(formData, 'planned_hours') || undefined,
    unit_weightage: floatField(formData, 'unit_weightage') || undefined,
    planned_start_date: dateField(formData, 'planned_start_date') || undefined,
    planned_end_date: dateField(formData, 'planned_end_date') || undefined,
    sequence_order: intField(formData, 'sequence_order') || undefined,
  });

  if (!parsed.success) {
    return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid unit data' });
  }

  const { data, error: err } = await ctx.supabase
    .from('lesson_plan_units')
    .update(parsed.data)
    .eq('id', id)
    .eq('lesson_plan_id', lessonPlanId)
    .select('id')
    .maybeSingle();

  if (err) return rpcFail(err);
  if (!data) return fail(404, { error: 'Unit not found' });

  await updateLessonPlanTotals(ctx.supabase, lessonPlanId);

  return { success: true, id: data.id };
}

export async function deleteLessonPlanUnitAction(event: RequestEvent) {
  const ctx = await lessonPlanContext(event, ['faculty', 'hod', 'principal', 'university_admin']);
  const formData = await event.request.formData();
  const id = uuidField(formData, 'id');
  const lessonPlanId = uuidField(formData, 'lesson_plan_id');
  if (!id || !lessonPlanId) return fail(400, { error: 'Invalid IDs' });

  // Check permissions
  const { data: plan } = await ctx.supabase
    .from('lesson_plans')
    .select('faculty_id, status, department_id, college_id')
    .eq('id', lessonPlanId)
    .eq('university_id', ctx.university.id)
    .maybeSingle();

  if (!plan) return fail(404, { error: 'Lesson plan not found' });
  if (ctx.role === 'faculty' && plan.faculty_id !== ctx.facultyId) return fail(403, { error: 'Not your lesson plan' });
  if (ctx.role === 'faculty' && !['DRAFT', 'REJECTED', 'RETURNED_FOR_REVISION'].includes(plan.status)) {
    return fail(403, { error: 'Cannot modify approved lesson plan' });
  }
  if (ctx.role === 'hod' && plan.department_id !== ctx.departmentId) return fail(403, { error: 'Not your department' });
  if (ctx.role === 'principal' && plan.college_id !== ctx.collegeId) return fail(403, { error: 'Not your college' });

  // Check if unit has topics
  const { count } = await ctx.supabase
    .from('lesson_plan_topics')
    .select('id', { count: 'exact', head: true })
    .eq('unit_id', id);
  if (count && count > 0) {
    return fail(400, { error: 'Cannot delete unit with topics. Delete topics first.' });
  }

  const { error: err } = await ctx.supabase
    .from('lesson_plan_units')
    .delete()
    .eq('id', id)
    .eq('lesson_plan_id', lessonPlanId);

  if (err) return rpcFail(err);

  await updateLessonPlanTotals(ctx.supabase, lessonPlanId);

  return { success: true };
}

// ============================================
// Topic Functions
// ============================================

export async function createLessonPlanTopicAction(event: RequestEvent) {
  const ctx = await lessonPlanContext(event, ['faculty', 'hod', 'principal', 'university_admin']);
  const formData = await event.request.formData();
  const lessonPlanId = uuidField(formData, 'lesson_plan_id');
  if (!lessonPlanId) return fail(400, { error: 'Invalid lesson plan ID' });

  // Check permissions (similar to unit)
  const { data: plan } = await ctx.supabase
    .from('lesson_plans')
    .select('faculty_id, status, department_id, college_id')
    .eq('id', lessonPlanId)
    .eq('university_id', ctx.university.id)
    .maybeSingle();

  if (!plan) return fail(404, { error: 'Lesson plan not found' });
  if (ctx.role === 'faculty' && plan.faculty_id !== ctx.facultyId) return fail(403, { error: 'Not your lesson plan' });
  if (ctx.role === 'faculty' && !['DRAFT', 'REJECTED', 'RETURNED_FOR_REVISION'].includes(plan.status)) {
    return fail(403, { error: 'Cannot modify approved lesson plan' });
  }
  if (ctx.role === 'hod' && plan.department_id !== ctx.departmentId) return fail(403, { error: 'Not your department' });
  if (ctx.role === 'principal' && plan.college_id !== ctx.collegeId) return fail(403, { error: 'Not your college' });

  const parsed = lessonPlanTopicSchema.safeParse({
    lesson_plan_id: lessonPlanId,
    unit_id: uuidField(formData, 'unit_id'),
    topic_title: textField(formData, 'topic_title'),
    subtopic: textField(formData, 'subtopic'),
    topic_description: textField(formData, 'topic_description'),
    learning_outcomes: textField(formData, 'learning_outcomes'),
    teaching_method_id: uuidField(formData, 'teaching_method_id'),
    teaching_aids: parseUuidArray(formData, 'teaching_aids'),
    planned_lecture_count: intField(formData, 'planned_lecture_count', 1),
    planned_duration_minutes: intField(formData, 'planned_duration_minutes', 50),
    planned_date: dateField(formData, 'planned_date') || null,
    sequence_order: intField(formData, 'sequence_order'),
    assessment_method: textField(formData, 'assessment_method'),
    reference_material: textField(formData, 'reference_material'),
    course_outcome_mapping: parseUuidArray(formData, 'course_outcome_mapping'),
    programme_outcome_mapping: parseUuidArray(formData, 'programme_outcome_mapping'),
    status: 'PLANNED',
  });

  if (!parsed.success) {
    return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid topic data' });
  }

  const { data, error: err } = await ctx.supabase
    .from('lesson_plan_topics')
    .insert(parsed.data)
    .select('id')
    .maybeSingle();

  if (err) return rpcFail(err);
  if (!data) return fail(500, { error: 'Topic created but no ID returned' });

  await updateLessonPlanTotals(ctx.supabase, lessonPlanId);

  return { success: true, id: data.id };
}

export async function updateLessonPlanTopicAction(event: RequestEvent) {
  const ctx = await lessonPlanContext(event, ['faculty', 'hod', 'principal', 'university_admin']);
  const formData = await event.request.formData();
  const id = uuidField(formData, 'id');
  const lessonPlanId = uuidField(formData, 'lesson_plan_id');
  if (!id || !lessonPlanId) return fail(400, { error: 'Invalid IDs' });

  // Check permissions
  const { data: plan } = await ctx.supabase
    .from('lesson_plans')
    .select('faculty_id, status, department_id, college_id')
    .eq('id', lessonPlanId)
    .eq('university_id', ctx.university.id)
    .maybeSingle();

  if (!plan) return fail(404, { error: 'Lesson plan not found' });
  if (ctx.role === 'faculty' && plan.faculty_id !== ctx.facultyId) return fail(403, { error: 'Not your lesson plan' });
  if (ctx.role === 'faculty' && !['DRAFT', 'REJECTED', 'RETURNED_FOR_REVISION'].includes(plan.status)) {
    return fail(403, { error: 'Cannot modify approved lesson plan' });
  }
  if (ctx.role === 'hod' && plan.department_id !== ctx.departmentId) return fail(403, { error: 'Not your department' });
  if (ctx.role === 'principal' && plan.college_id !== ctx.collegeId) return fail(403, { error: 'Not your college' });

  const parsed = lessonPlanTopicSchema.partial().safeParse({
    unit_id: uuidField(formData, 'unit_id') || undefined,
    topic_title: textField(formData, 'topic_title') || undefined,
    subtopic: textField(formData, 'subtopic') || undefined,
    topic_description: textField(formData, 'topic_description') || undefined,
    learning_outcomes: textField(formData, 'learning_outcomes') || undefined,
    teaching_method_id: uuidField(formData, 'teaching_method_id') || undefined,
    teaching_aids: parseUuidArray(formData, 'teaching_aids') || undefined,
    planned_lecture_count: intField(formData, 'planned_lecture_count') || undefined,
    planned_duration_minutes: intField(formData, 'planned_duration_minutes') || undefined,
    planned_date: dateField(formData, 'planned_date') || undefined,
    sequence_order: intField(formData, 'sequence_order') || undefined,
    assessment_method: textField(formData, 'assessment_method') || undefined,
    reference_material: textField(formData, 'reference_material') || undefined,
    course_outcome_mapping: parseUuidArray(formData, 'course_outcome_mapping') || undefined,
    programme_outcome_mapping: parseUuidArray(formData, 'programme_outcome_mapping') || undefined,
    status: textField(formData, 'status') || undefined,
  });

  if (!parsed.success) {
    return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid topic data' });
  }

  const { data, error: err } = await ctx.supabase
    .from('lesson_plan_topics')
    .update(parsed.data)
    .eq('id', id)
    .eq('lesson_plan_id', lessonPlanId)
    .select('id')
    .maybeSingle();

  if (err) return rpcFail(err);
  if (!data) return fail(404, { error: 'Topic not found' });

  await updateLessonPlanTotals(ctx.supabase, lessonPlanId);

  return { success: true, id: data.id };
}

export async function deleteLessonPlanTopicAction(event: RequestEvent) {
  const ctx = await lessonPlanContext(event, ['faculty', 'hod', 'principal', 'university_admin']);
  const formData = await event.request.formData();
  const id = uuidField(formData, 'id');
  const lessonPlanId = uuidField(formData, 'lesson_plan_id');
  if (!id || !lessonPlanId) return fail(400, { error: 'Invalid IDs' });

  // Check permissions
  const { data: plan } = await ctx.supabase
    .from('lesson_plans')
    .select('faculty_id, status, department_id, college_id')
    .eq('id', lessonPlanId)
    .eq('university_id', ctx.university.id)
    .maybeSingle();

  if (!plan) return fail(404, { error: 'Lesson plan not found' });
  if (ctx.role === 'faculty' && plan.faculty_id !== ctx.facultyId) return fail(403, { error: 'Not your lesson plan' });
  if (ctx.role === 'faculty' && !['DRAFT', 'REJECTED', 'RETURNED_FOR_REVISION'].includes(plan.status)) {
    return fail(403, { error: 'Cannot modify approved lesson plan' });
  }
  if (ctx.role === 'hod' && plan.department_id !== ctx.departmentId) return fail(403, { error: 'Not your department' });
  if (ctx.role === 'principal' && plan.college_id !== ctx.collegeId) return fail(403, { error: 'Not your college' });

  const { error: err } = await ctx.supabase
    .from('lesson_plan_topics')
    .delete()
    .eq('id', id)
    .eq('lesson_plan_id', lessonPlanId);

  if (err) return rpcFail(err);

  await updateLessonPlanTotals(ctx.supabase, lessonPlanId);

  return { success: true };
}

// ============================================
// Session (Timetable Mapping) Functions
// ============================================

export async function loadTimetableEntriesForLessonPlan(ctx: LessonPlanContext, lessonPlanId: string) {
  const { data: plan } = await ctx.supabase
    .from('lesson_plans')
    .select('faculty_id, subject_id, division_id, academic_year_id, branch_id, semester_id')
    .eq('id', lessonPlanId)
    .eq('university_id', ctx.university.id)
    .maybeSingle();

  if (!plan) return [];

  // Get published timetable version
  const { data: version } = await ctx.supabase
    .from('timetable_versions')
    .select('id')
    .eq('academic_year_id', plan.academic_year_id)
    .eq('branch_id', plan.branch_id)
    .eq('semester_id', plan.semester_id)
    .eq('division_id', plan.division_id)
    .ilike('status', '%publish%')
    .order('version_number', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!version) return [];

  // Get timetable entries for this faculty, subject, division
  let query = ctx.supabase
    .from('timetable_entries')
    .select(`
      *,
      working_day:working_days!timetable_entries_day_id_fkey(id, day_name, day_code, day_order),
      time_slot:time_slots!timetable_entries_time_slot_id_fkey(id, slot_name, start_time, end_time),
      room:rooms!timetable_entries_room_id_fkey(id, room_name, room_code)
    `)
    .eq('timetable_version_id', version.id)
    .eq('faculty_id', plan.faculty_id)
    .eq('subject_id', plan.subject_id)
    .eq('division_id', plan.division_id)
    .order('working_day(day_order)')
    .order('time_slot(display_order)');

  const { data, error: err } = await query;
  if (err) throw new Error(`Unable to load timetable entries: ${err.message}`);

  // Get already mapped sessions
  const { data: sessions } = await ctx.supabase
    .from('lesson_plan_sessions')
    .select('timetable_entry_id, planned_date')
    .eq('lesson_plan_id', lessonPlanId);

  const mapped = new Set((sessions ?? []).map(s => `${s.timetable_entry_id}|${s.planned_date}`));

  return (data ?? []).map(entry => ({
    ...entry,
    is_mapped: mapped.has(`${entry.id}|${entry.effective_from || ''}`),
  }));
}

export async function createLessonPlanSessionAction(event: RequestEvent) {
  const ctx = await lessonPlanContext(event, ['faculty', 'hod', 'principal', 'university_admin']);
  const formData = await event.request.formData();
  const lessonPlanId = uuidField(formData, 'lesson_plan_id');
  if (!lessonPlanId) return fail(400, { error: 'Invalid lesson plan ID' });

  // Check permissions
  const { data: plan } = await ctx.supabase
    .from('lesson_plans')
    .select('faculty_id, status, department_id, college_id')
    .eq('id', lessonPlanId)
    .eq('university_id', ctx.university.id)
    .maybeSingle();

  if (!plan) return fail(404, { error: 'Lesson plan not found' });
  if (ctx.role === 'faculty' && plan.faculty_id !== ctx.facultyId) return fail(403, { error: 'Not your lesson plan' });
  if (ctx.role === 'faculty' && plan.status !== 'APPROVED' && plan.status !== 'DRAFT') {
    return fail(403, { error: 'Can only map sessions for draft or approved lesson plans' });
  }
  if (ctx.role === 'hod' && plan.department_id !== ctx.departmentId) return fail(403, { error: 'Not your department' });
  if (ctx.role === 'principal' && plan.college_id !== ctx.collegeId) return fail(403, { error: 'Not your college' });

  const parsed = lessonPlanSessionSchema.safeParse({
    lesson_plan_id: lessonPlanId,
    unit_id: uuidField(formData, 'unit_id'),
    topic_id: uuidField(formData, 'topic_id'),
    timetable_entry_id: uuidField(formData, 'timetable_entry_id'),
    planned_date: dateField(formData, 'planned_date'),
    planned_start_time: textField(formData, 'planned_start_time'),
    planned_end_time: textField(formData, 'planned_end_time'),
    planned_duration_minutes: intField(formData, 'planned_duration_minutes'),
    original_faculty_id: plan.faculty_id,
    assigned_faculty_id: uuidField(formData, 'assigned_faculty_id') || plan.faculty_id,
    session_status: 'SCHEDULED',
  });

  if (!parsed.success) {
    return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid session data' });
  }

  const { data, error: err } = await ctx.supabase
    .from('lesson_plan_sessions')
    .insert(parsed.data)
    .select('id')
    .maybeSingle();

  if (err) return rpcFail(err);
  if (!data) return fail(500, { error: 'Session created but no ID returned' });

  return { success: true, id: data.id };
}

export async function bulkCreateLessonPlanSessionsAction(event: RequestEvent) {
  const ctx = await lessonPlanContext(event, ['faculty', 'hod', 'principal', 'university_admin']);
  const formData = await event.request.formData();
  const lessonPlanId = uuidField(formData, 'lesson_plan_id');
  const mappings = parseJsonField(formData, 'mappings') as Array<{
    timetable_entry_id: string;
    planned_date: string;
    unit_id?: string;
    topic_id?: string;
  }>;

  if (!lessonPlanId) return fail(400, { error: 'Invalid lesson plan ID' });
  if (!Array.isArray(mappings) || mappings.length === 0) {
    return fail(400, { error: 'No mappings provided' });
  }

  // Check permissions
  const { data: plan } = await ctx.supabase
    .from('lesson_plans')
    .select('faculty_id, status, department_id, college_id')
    .eq('id', lessonPlanId)
    .eq('university_id', ctx.university.id)
    .maybeSingle();

  if (!plan) return fail(404, { error: 'Lesson plan not found' });
  if (ctx.role === 'faculty' && plan.faculty_id !== ctx.facultyId) return fail(403, { error: 'Not your lesson plan' });
  if (ctx.role === 'faculty' && plan.status !== 'APPROVED' && plan.status !== 'DRAFT') {
    return fail(403, { error: 'Can only map sessions for draft or approved lesson plans' });
  }
  if (ctx.role === 'hod' && plan.department_id !== ctx.departmentId) return fail(403, { error: 'Not your department' });
  if (ctx.role === 'principal' && plan.college_id !== ctx.collegeId) return fail(403, { error: 'Not your college' });

  // Get timetable entries to populate times
  const entryIds = mappings.map(m => m.timetable_entry_id).filter(Boolean);
  const { data: entries } = await ctx.supabase
    .from('timetable_entries')
    .select('id, start_time, end_time')
    .in('id', entryIds);

  const entryMap = new Map((entries ?? []).map(e => [e.id, e]));

  const sessions = mappings.map(m => {
    const entry = entryMap.get(m.timetable_entry_id);
    return {
      lesson_plan_id: lessonPlanId,
      unit_id: m.unit_id || null,
      topic_id: m.topic_id || null,
      timetable_entry_id: m.timetable_entry_id,
      planned_date: m.planned_date,
      planned_start_time: entry?.start_time || '09:00',
      planned_end_time: entry?.end_time || '10:00',
      planned_duration_minutes: entry
        ? Math.round((new Date(`1970-01-01T${entry.end_time}`).getTime() - new Date(`1970-01-01T${entry.start_time}`).getTime()) / 60000)
        : 50,
      original_faculty_id: plan.faculty_id,
      assigned_faculty_id: plan.faculty_id,
      session_status: 'SCHEDULED' as const,
    };
  });

  const { data, error: err } = await ctx.supabase
    .from('lesson_plan_sessions')
    .insert(sessions)
    .select('id');

  if (err) return rpcFail(err);

  return { success: true, count: data?.length ?? 0 };
}

// ============================================
// Delivery Record Functions
// ============================================

export async function loadTodaysScheduledDeliveries(ctx: LessonPlanContext, facultyId?: string) {
  const targetFacultyId = facultyId ?? ctx.facultyId;
  if (!targetFacultyId) return [];

  const today = new Date().toISOString().split('T')[0];

  // Get today's timetable entries for this faculty
  const { data: entries, error: err } = await ctx.supabase
    .from('timetable_entries')
    .select(`
      *,
      working_day:working_days!timetable_entries_day_id_fkey(day_name, day_code),
      time_slot:time_slots!timetable_entries_time_slot_id_fkey(slot_name, start_time, end_time),
      subject:subjects!timetable_entries_subject_id_fkey(subject_name, subject_code),
      division:divisions!timetable_entries_division_id_fkey(division_name, division_code),
      room:rooms!timetable_entries_room_id_fkey(room_name, room_code),
      timetable_version:timetable_versions!timetable_entries_timetable_version_id_fkey(academic_year_id, branch_id, semester_id, status)
    `)
    .eq('faculty_id', targetFacultyId)
    .eq('university_id', ctx.university.id)
    .order('time_slot(display_order)');

  if (err) throw new Error(`Unable to load timetable: ${err.message}`);

  // Filter for today's day code
  const dayCode = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date().getDay()];
  const todaysEntries = (entries ?? []).filter(e =>
    e.working_day?.day_code?.toLowerCase() === dayCode &&
    (e.effective_from === null || e.effective_from <= today) &&
    (e.effective_to === null || e.effective_to >= today) &&
    e.timetable_version?.status?.toLowerCase().includes('publish')
  );

  // Get lesson plan sessions for these entries
  const entryIds = todaysEntries.map(e => e.id);
  if (entryIds.length === 0) return [];

  const { data: sessions } = await ctx.supabase
    .from('lesson_plan_sessions')
    .select(`
      *,
      unit:lesson_plan_units!lesson_plan_sessions_unit_id_fkey(unit_number, unit_title),
      topic:lesson_plan_topics!lesson_plan_sessions_topic_id_fkey(topic_title, subtopic),
      lesson_plan:lesson_plans!lesson_plan_sessions_lesson_plan_id_fkey(id, title, status)
    `)
    .in('timetable_entry_id', entryIds)
    .eq('planned_date', today);

  const sessionMap = new Map((sessions ?? []).map(s => [s.timetable_entry_id, s]));

  // Get delivery records for today
  const { data: deliveries } = await ctx.supabase
    .from('lesson_plan_delivery_records')
    .select('*')
    .eq('actual_delivering_faculty_id', targetFacultyId)
    .eq('lecture_date', today)
    .in('timetable_entry_id', entryIds);

  const deliveryMap = new Map((deliveries ?? []).map(d => [`${d.timetable_entry_id}|${d.lecture_date}`, d]));

  return todaysEntries.map(entry => {
    const session = sessionMap.get(entry.id);
    const delivery = deliveryMap.get(`${entry.id}|${today}`);
    return {
      timetableEntry: entry,
      session,
      delivery,
      canRecord: !delivery && session && session.lesson_plan?.status === 'APPROVED',
      canEdit: delivery && !delivery.verified_at && delivery.actual_delivering_faculty_id === targetFacultyId,
    };
  });
}

export async function createDeliveryRecordAction(event: RequestEvent) {
  const ctx = await lessonPlanContext(event, ['faculty']);
  if (!ctx.facultyId) return fail(403, { error: 'Faculty profile not found' });

  const formData = await event.request.formData();
  const lessonPlanId = uuidField(formData, 'lesson_plan_id');
  const timetableEntryId = uuidField(formData, 'timetable_entry_id');
  const lectureDate = dateField(formData, 'lecture_date');

  if (!lessonPlanId || !timetableEntryId || !lectureDate) {
    return fail(400, { error: 'Missing required fields' });
  }

  // Verify lesson plan is approved
  const { data: plan } = await ctx.supabase
    .from('lesson_plans')
    .select('status, faculty_id')
    .eq('id', lessonPlanId)
    .eq('university_id', ctx.university.id)
    .maybeSingle();

  if (!plan) return fail(404, { error: 'Lesson plan not found' });
  if (plan.faculty_id !== ctx.facultyId) return fail(403, { error: 'Not your lesson plan' });
  if (plan.status !== 'APPROVED') {
    return fail(403, { error: 'Can only record delivery for approved lesson plans' });
  }

  // Check for existing delivery
  const { data: existing } = await ctx.supabase
    .from('lesson_plan_delivery_records')
    .select('id')
    .eq('timetable_entry_id', timetableEntryId)
    .eq('lecture_date', lectureDate)
    .eq('actual_delivering_faculty_id', ctx.facultyId)
    .maybeSingle();

  if (existing) return fail(400, { error: 'Delivery record already exists for this session' });

  // Get session if exists
  const { data: session } = await ctx.supabase
    .from('lesson_plan_sessions')
    .select('id, unit_id, topic_id')
    .eq('lesson_plan_id', lessonPlanId)
    .eq('timetable_entry_id', timetableEntryId)
    .eq('planned_date', lectureDate)
    .maybeSingle();

  // Check if proxy allocation
  const proxyAllocationId = uuidField(formData, 'proxy_allocation_id');
  let actualDeliveringFacultyId = ctx.facultyId;

  if (proxyAllocationId) {
    const { data: proxy } = await ctx.supabase
      .from('proxy_allocations')
      .select('proxy_faculty_id, original_faculty_id, allocation_status')
      .eq('id', proxyAllocationId)
      .maybeSingle();

    if (!proxy) return fail(400, { error: 'Proxy allocation not found' });
    if (proxy.proxy_faculty_id !== ctx.facultyId) return fail(403, { error: 'Not your proxy allocation' });
    if (proxy.original_faculty_id !== plan.faculty_id) return fail(400, { error: 'Proxy allocation faculty mismatch' });
    if (!['Accepted', 'Completed'].includes(proxy.allocation_status)) {
      return fail(400, { error: 'Proxy allocation must be accepted or completed' });
    }
    actualDeliveringFacultyId = ctx.facultyId;
  }

  const parsed = lessonPlanDeliverySchema.safeParse({
    lesson_plan_id: lessonPlanId,
    unit_id: session?.unit_id || uuidField(formData, 'unit_id'),
    topic_id: session?.topic_id || uuidField(formData, 'topic_id'),
    lesson_plan_session_id: session?.id || uuidField(formData, 'lesson_plan_session_id'),
    timetable_entry_id: timetableEntryId,
    lecture_date: lectureDate,
    actual_start_time: textField(formData, 'actual_start_time') || null,
    actual_end_time: textField(formData, 'actual_end_time') || null,
    actual_duration_minutes: intField(formData, 'actual_duration_minutes') || null,
    original_faculty_id: plan.faculty_id,
    actual_delivering_faculty_id: actualDeliveringFacultyId,
    proxy_allocation_id: proxyAllocationId,
    delivery_status: textField(formData, 'delivery_status') || 'NOT_DELIVERED',
    topics_covered: parseArrayField(formData, 'topics_covered'),
    topics_not_covered: parseArrayField(formData, 'topics_not_covered'),
    reason_for_deviation: textField(formData, 'reason_for_deviation'),
    teaching_method_used: uuidField(formData, 'teaching_method_used'),
    teaching_aids_used: parseUuidArray(formData, 'teaching_aids_used'),
    student_engagement_notes: textField(formData, 'student_engagement_notes'),
    assessment_conducted: textField(formData, 'assessment_conducted'),
    assignment_id: uuidField(formData, 'assignment_id'),
    faculty_remarks: textField(formData, 'faculty_remarks'),
  });

  if (!parsed.success) {
    return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid delivery data' });
  }

  // Validate POSTPONED/CANCELLED requires reason
  if (['POSTPONED', 'CANCELLED'].includes(parsed.data.delivery_status) && !parsed.data.reason_for_deviation.trim()) {
    return fail(400, { error: 'Reason is required for postponed or cancelled lectures' });
  }

  const { data, error: err } = await ctx.supabase
    .from('lesson_plan_delivery_records')
    .insert({ ...parsed.data, created_by: ctx.user.id, submitted_at: new Date().toISOString() })
    .select('id')
    .maybeSingle();

  if (err) return rpcFail(err);
  if (!data) return fail(500, { error: 'Delivery record created but no ID returned' });

  // If proxy, update proxy allocation status
  if (proxyAllocationId) {
    await ctx.supabase
      .from('proxy_allocations')
      .update({ allocation_status: 'Completed', completed_at: new Date().toISOString() })
      .eq('id', proxyAllocationId);
  }

  // Log event
  await ctx.supabase.rpc('log_lesson_plan_event', {
    p_lesson_plan_id: lessonPlanId,
    p_event_type: 'DELIVERY_RECORDED',
    p_new_value: { delivery_status: parsed.data.delivery_status, lecture_date: lectureDate },
    p_remarks: `Lecture delivery recorded: ${parsed.data.delivery_status}`,
  });

  return { success: true, id: data.id };
}

export async function updateDeliveryRecordAction(event: RequestEvent) {
  const ctx = await lessonPlanContext(event, ['faculty', 'hod', 'principal', 'university_admin']);
  const formData = await event.request.formData();
  const id = uuidField(formData, 'id');
  if (!id) return fail(400, { error: 'Invalid delivery record ID' });

  // Get existing record
  const { data: existing } = await ctx.supabase
    .from('lesson_plan_delivery_records')
    .select(`
      *,
      lesson_plan:lesson_plans!lesson_plan_delivery_records_lesson_plan_id_fkey(faculty_id, status, department_id, college_id)
    `)
    .eq('id', id)
    .maybeSingle();

  if (!existing) return fail(404, { error: 'Delivery record not found' });
  if (existing.verified_at) return fail(403, { error: 'Cannot modify verified delivery record' });

  // Faculty can only edit own unverified records
  if (ctx.role === 'faculty' && existing.actual_delivering_faculty_id !== ctx.facultyId) {
    return fail(403, { error: 'Not your delivery record' });
  }

  // HOD/Principal can edit unverified records in their scope
  if (ctx.role === 'hod' && existing.lesson_plan?.department_id !== ctx.departmentId) {
    return fail(403, { error: 'Not your department' });
  }
  if (ctx.role === 'principal' && existing.lesson_plan?.college_id !== ctx.collegeId) {
    return fail(403, { error: 'Not your college' });
  }

  const parsed = lessonPlanDeliverySchema.partial().safeParse({
    delivery_status: textField(formData, 'delivery_status') || undefined,
    actual_start_time: textField(formData, 'actual_start_time') || undefined,
    actual_end_time: textField(formData, 'actual_end_time') || undefined,
    actual_duration_minutes: intField(formData, 'actual_duration_minutes') || undefined,
    topics_covered: parseArrayField(formData, 'topics_covered') || undefined,
    topics_not_covered: parseArrayField(formData, 'topics_not_covered') || undefined,
    reason_for_deviation: textField(formData, 'reason_for_deviation') || undefined,
    teaching_method_used: uuidField(formData, 'teaching_method_used') || undefined,
    teaching_aids_used: parseUuidArray(formData, 'teaching_aids_used') || undefined,
    student_engagement_notes: textField(formData, 'student_engagement_notes') || undefined,
    assessment_conducted: textField(formData, 'assessment_conducted') || undefined,
    assignment_id: uuidField(formData, 'assignment_id') || undefined,
    faculty_remarks: textField(formData, 'faculty_remarks') || undefined,
  });

  if (!parsed.success) {
    return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid delivery data' });
  }

  // Validate POSTPONED/CANCELLED requires reason
  if (['POSTPONED', 'CANCELLED'].includes(parsed.data.delivery_status ?? '') && !parsed.data.reason_for_deviation?.trim()) {
    return fail(400, { error: 'Reason is required for postponed or cancelled lectures' });
  }

  const { data, error: err } = await ctx.supabase
    .from('lesson_plan_delivery_records')
    .update({ ...parsed.data, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('id')
    .maybeSingle();

  if (err) return rpcFail(err);
  if (!data) return fail(404, { error: 'Delivery record not found' });

  // Log event
  await ctx.supabase.rpc('log_lesson_plan_event', {
    p_lesson_plan_id: existing.lesson_plan_id,
    p_event_type: 'DELIVERY_UPDATED',
    p_new_value: parsed.data,
    p_remarks: 'Delivery record updated',
  });

  return { success: true, id: data.id };
}

export async function verifyDeliveryRecordAction(event: RequestEvent) {
  const ctx = await lessonPlanContext(event, ['hod', 'principal', 'university_admin']);
  const formData = await event.request.formData();
  const id = uuidField(formData, 'id');
  if (!id) return fail(400, { error: 'Invalid delivery record ID' });

  const { data: existing } = await ctx.supabase
    .from('lesson_plan_delivery_records')
    .select(`
      *,
      lesson_plan:lesson_plans!lesson_plan_delivery_records_lesson_plan_id_fkey(department_id, college_id)
    `)
    .eq('id', id)
    .maybeSingle();

  if (!existing) return fail(404, { error: 'Delivery record not found' });
  if (existing.verified_at) return fail(400, { error: 'Already verified' });

  // Scope check
  if (ctx.role === 'hod' && existing.lesson_plan?.department_id !== ctx.departmentId) {
    return fail(403, { error: 'Not your department' });
  }
  if (ctx.role === 'principal' && existing.lesson_plan?.college_id !== ctx.collegeId) {
    return fail(403, { error: 'Not your college' });
  }

  const { data, error: err } = await ctx.supabase
    .from('lesson_plan_delivery_records')
    .update({
      verified_by: ctx.user.id,
      verified_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select('id')
    .maybeSingle();

  if (err) return rpcFail(err);
  if (!data) return fail(500, { error: 'Failed to verify delivery record' });

  // Log event
  await ctx.supabase.rpc('log_lesson_plan_event', {
    p_lesson_plan_id: existing.lesson_plan_id,
    p_event_type: 'DELIVERY_VERIFIED',
    p_new_value: { verified_by: ctx.user.id },
    p_remarks: 'Delivery record verified',
  });

  return { success: true, id: data.id };
}

// ============================================
// Helper Functions
// ============================================

async function updateLessonPlanTotals(supabase: SupabaseClient, lessonPlanId: string) {
  // Count units and topics
  const [{ count: unitsCount }, { count: topicsCount }, { data: units }, { data: topics }] = await Promise.all([
    supabase.from('lesson_plan_units').select('id', { count: 'exact', head: true }).eq('lesson_plan_id', lessonPlanId),
    supabase.from('lesson_plan_topics').select('id', { count: 'exact', head: true }).eq('lesson_plan_id', lessonPlanId),
    supabase.from('lesson_plan_units').select('planned_lectures, planned_hours').eq('lesson_plan_id', lessonPlanId),
    supabase.from('lesson_plan_topics').select('planned_lecture_count, planned_duration_minutes').eq('lesson_plan_id', lessonPlanId),
  ]);

  const totalLectures = (units ?? []).reduce((sum, u) => sum + (u.planned_lectures || 0), 0) +
    (topics ?? []).reduce((sum, t) => sum + (t.planned_lecture_count || 0), 0);

  const totalHours = (units ?? []).reduce((sum, u) => sum + (u.planned_hours || 0), 0) +
    (topics ?? []).reduce((sum, t) => sum + (t.planned_duration_minutes || 0) / 60, 0);

  await supabase
    .from('lesson_plans')
    .update({
      total_units: unitsCount ?? 0,
      total_topics: topicsCount ?? 0,
      planned_lectures: totalLectures,
      planned_hours: Math.round(totalHours * 100) / 100,
    })
    .eq('id', lessonPlanId);
}

// ============================================
// Teaching Methods & Aids
// ============================================

export async function loadTeachingMethods(ctx: LessonPlanContext) {
  let query = ctx.supabase
    .from('teaching_methods')
    .select('*')
    .eq('university_id', ctx.university.id)
    .eq('is_active', true)
    .order('display_order');

  if (ctx.collegeId) {
    query = query.or(`college_id.is.null,college_id.eq.${ctx.collegeId}`);
  }

  const { data, error: err } = await query;
  if (err) throw new Error(`Unable to load teaching methods: ${err.message}. ${LESSON_PLAN_MIGRATION_HINT}`);
  return data ?? [];
}

export async function loadTeachingAids(ctx: LessonPlanContext) {
  let query = ctx.supabase
    .from('teaching_aids')
    .select('*')
    .eq('university_id', ctx.university.id)
    .eq('is_active', true)
    .order('display_order');

  if (ctx.collegeId) {
    query = query.or(`college_id.is.null,college_id.eq.${ctx.collegeId}`);
  }

  const { data, error: err } = await query;
  if (err) throw new Error(`Unable to load teaching aids: ${err.message}. ${LESSON_PLAN_MIGRATION_HINT}`);
  return data ?? [];
}

// ============================================
// Course Outcomes
// ============================================

export async function loadCourseOutcomes(ctx: LessonPlanContext, subjectId: string) {
  const { data, error: err } = await ctx.supabase
    .from('course_outcomes')
    .select('*')
    .eq('subject_id', subjectId)
    .eq('is_active', true)
    .order('outcome_type')
    .order('outcome_code');

  if (err) throw new Error(`Unable to load course outcomes: ${err.message}. ${LESSON_PLAN_MIGRATION_HINT}`);
  return data ?? [];
}

export async function createCourseOutcomeAction(event: RequestEvent) {
  const ctx = await lessonPlanContext(event, ['university_admin', 'principal', 'hod']);
  const formData = await event.request.formData();

  const parsed = courseOutcomeSchema.safeParse({
    university_id: ctx.university.id,
    college_id: uuidField(formData, 'college_id') || ctx.collegeId,
    department_id: uuidField(formData, 'department_id') || ctx.departmentId,
    programme_id: uuidField(formData, 'programme_id'),
    subject_id: uuidField(formData, 'subject_id'),
    outcome_code: textField(formData, 'outcome_code').toUpperCase(),
    outcome_description: textField(formData, 'outcome_description'),
    outcome_type: textField(formData, 'outcome_type'),
    is_active: true,
  });

  if (!parsed.success) {
    return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid outcome data' });
  }

  const { data, error: err } = await ctx.supabase
    .from('course_outcomes')
    .insert({ ...parsed.data, created_by: ctx.user.id })
    .select('id')
    .maybeSingle();

  if (err) return rpcFail(err);
  if (!data) return fail(500, { error: 'Outcome created but no ID returned' });

  return { success: true, id: data.id };
}

// ============================================
// Settings
// ============================================

export async function loadLessonPlanSettings(ctx: LessonPlanContext) {
  const { data, error: err } = await ctx.supabase
    .from('lesson_plan_settings')
    .select('*')
    .eq('university_id', ctx.university.id)
    .eq('is_active', true);

  if (err) throw new Error(`Unable to load settings: ${err.message}. ${LESSON_PLAN_MIGRATION_HINT}`);

  // Get effective settings for current scope
  const { data: effective } = await ctx.supabase
    .rpc('get_effective_lesson_plan_settings', {
      p_university_id: ctx.university.id,
      p_college_id: ctx.collegeId,
      p_department_id: ctx.departmentId,
      p_academic_year_id: null, // Could be passed from context
    });

  return {
    all: data ?? [],
    effective: effective ?? {},
  };
}

// ============================================
// Syllabus Coverage Calculation
// ============================================

export async function calculateSyllabusCoverage(
  ctx: LessonPlanContext,
  lessonPlanId: string
): Promise<SyllabusCoverage> {
  const { data: plan } = await ctx.supabase
    .from('lesson_plans')
    .select('*, template:lesson_plan_templates!lesson_plans_lesson_plan_template_id_fkey(configuration_json)')
    .eq('id', lessonPlanId)
    .eq('university_id', ctx.university.id)
    .maybeSingle();

  if (!plan) throw error(404, 'Lesson plan not found');

  const config = (plan.template?.configuration_json as Record<string, unknown>)?.academic_coverage_settings as Record<string, unknown> ?? {};
  const calculationMethod = (config.calculation_method as string) || 'topic_weight';
  const partialCredit = (config.partial_credit_rules as Record<string, number>) ?? { PARTIALLY_COMPLETED: 0.5 };

  // Get units with weightage
  const { data: units } = await ctx.supabase
    .from('lesson_plan_units')
    .select('id, unit_weightage, planned_lectures, planned_hours')
    .eq('lesson_plan_id', lessonPlanId);

  // Get topics
  const { data: topics } = await ctx.supabase
    .from('lesson_plan_topics')
    .select('id, unit_id, status, planned_lecture_count, planned_duration_minutes')
    .eq('lesson_plan_id', lessonPlanId);

  // Get verified delivery records
  const { data: deliveries } = await ctx.supabase
    .from('lesson_plan_delivery_records')
    .select('topic_id, delivery_status, actual_duration_minutes')
    .eq('lesson_plan_id', lessonPlanId)
    .eq('verified_at', null); // Include all for calculation, filter later if needed

  // Calculate based on method
  let coveragePercentage = 0;

  if (calculationMethod === 'topic_weight') {
    // Weight by unit_weightage and topic completion
    let totalWeight = 0;
    let completedWeight = 0;

    for (const unit of units ?? []) {
      const unitWeight = unit.unit_weightage || (100 / (units?.length || 1));
      totalWeight += unitWeight;

      const unitTopics = (topics ?? []).filter(t => t.unit_id === unit.id);
      if (unitTopics.length === 0) continue;

      let unitCompleted = 0;
      for (const topic of unitTopics) {
        const topicDeliveries = (deliveries ?? []).filter(d => d.topic_id === topic.id);
        const hasCompleted = topicDeliveries.some(d => d.delivery_status === 'COMPLETED');
        const hasPartial = topicDeliveries.some(d => d.delivery_status === 'PARTIALLY_COMPLETED');

        if (hasCompleted) {
          unitCompleted += 1;
        } else if (hasPartial) {
          unitCompleted += partialCredit.PARTIALLY_COMPLETED || 0.5;
        }
      }

      completedWeight += unitWeight * (unitCompleted / unitTopics.length);
    }

    coveragePercentage = totalWeight > 0 ? (completedWeight / totalWeight) * 100 : 0;
  } else if (calculationMethod === 'lecture_count') {
    const totalLectures = plan.planned_lectures || 0;
    let completedLectures = 0;

    for (const delivery of deliveries ?? []) {
      if (delivery.delivery_status === 'COMPLETED') completedLectures += 1;
      else if (delivery.delivery_status === 'PARTIALLY_COMPLETED') completedLectures += partialCredit.PARTIALLY_COMPLETED || 0.5;
    }

    coveragePercentage = totalLectures > 0 ? (completedLectures / totalLectures) * 100 : 0;
  } else { // hour_count
    const totalHours = plan.planned_hours || 0;
    let completedHours = 0;

    for (const delivery of deliveries ?? []) {
      if (delivery.delivery_status === 'COMPLETED') completedHours += delivery.actual_duration_minutes || 0;
      else if (delivery.delivery_status === 'PARTIALLY_COMPLETED') {
        completedHours += (delivery.actual_duration_minutes || 0) * (partialCredit.PARTIALLY_COMPLETED || 0.5);
      }
    }

    coveragePercentage = totalHours > 0 ? (completedHours / (totalHours * 60)) * 100 : 0;
  }

  // Count statistics
  const completedUnits = (units ?? []).filter(u => {
    const unitTopics = (topics ?? []).filter(t => t.unit_id === u.id);
    return unitTopics.length > 0 && unitTopics.every(t => (deliveries ?? []).some(d => d.topic_id === t.id && d.delivery_status === 'COMPLETED'));
  }).length;

  const completedTopics = (topics ?? []).filter(t => (deliveries ?? []).some(d => d.topic_id === t.id && d.delivery_status === 'COMPLETED')).length;
  const partiallyCompletedTopics = (topics ?? []).filter(t => (deliveries ?? []).some(d => d.topic_id === t.id && d.delivery_status === 'PARTIALLY_COMPLETED')).length;

  const completedLectures = (deliveries ?? []).filter(d => d.delivery_status === 'COMPLETED').length;
  const partiallyCompletedLectures = (deliveries ?? []).filter(d => d.delivery_status === 'PARTIALLY_COMPLETED').length;
  const postponedLectures = (deliveries ?? []).filter(d => d.delivery_status === 'POSTPONED').length;
  const notDeliveredLectures = (deliveries ?? []).filter(d => d.delivery_status === 'NOT_DELIVERED').length;

  const actualDeliveredHours = (deliveries ?? []).reduce((sum, d) => sum + (d.actual_duration_minutes || 0), 0) / 60;

  return {
    lesson_plan_id: lessonPlanId,
    total_planned_units: units?.length || 0,
    completed_units: completedUnits,
    total_planned_topics: topics?.length || 0,
    completed_topics: completedTopics,
    total_planned_lectures: plan.planned_lectures || 0,
    completed_lectures: completedLectures,
    partially_completed_lectures: partiallyCompletedLectures,
    postponed_lectures: postponedLectures,
    not_delivered_lectures: notDeliveredLectures,
    planned_teaching_hours: plan.planned_hours || 0,
    actual_delivered_hours: Math.round(actualDeliveredHours * 100) / 100,
    remaining_topics: (topics?.length || 0) - completedTopics,
    remaining_lectures: (plan.planned_lectures || 0) - completedLectures - partiallyCompletedLectures - postponedLectures,
    coverage_percentage: Math.round(coveragePercentage * 100) / 100,
    calculation_method: calculationMethod as 'topic_weight' | 'lecture_count' | 'hour_count',
  };
}

export async function calculateDepartmentCoverage(
  ctx: LessonPlanContext,
  departmentId: string,
  academicYearId: string,
  semesterId?: string
) {
  // Get all approved lesson plans in department
  let query = ctx.supabase
    .from('lesson_plans')
    .select('id')
    .eq('university_id', ctx.university.id)
    .eq('department_id', departmentId)
    .eq('academic_year_id', academicYearId)
    .eq('status', 'APPROVED');

  if (semesterId) query = query.eq('semester_id', semesterId);

  const { data: plans } = await query;
  if (!plans || plans.length === 0) {
    return {
      total_plans: 0,
      average_coverage: 0,
      plans_coverage: [],
    };
  }

  const coverages = await Promise.all(
    plans.map(p => calculateSyllabusCoverage(ctx, p.id))
  );

  const averageCoverage = coverages.reduce((sum, c) => sum + c.coverage_percentage, 0) / coverages.length;

  return {
    total_plans: plans.length,
    average_coverage: Math.round(averageCoverage * 100) / 100,
    plans_coverage: coverages,
  };
}