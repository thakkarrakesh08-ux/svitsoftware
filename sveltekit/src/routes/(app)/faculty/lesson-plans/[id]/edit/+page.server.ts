import { lessonPlanContext, getLessonPlan, loadLessonPlanOptions, loadTeachingMethods, loadTeachingAids, loadCourseOutcomes } from '#lib/server/lesson-plans';
import { error } from '@sveltejs/kit';

export const load = async (event) => {
  const ctx = await lessonPlanContext(event, ['faculty', 'hod', 'principal', 'university_admin']);
  const id = event.params.id;

  const plan = await getLessonPlan(ctx, id);

  if (ctx.role === 'faculty' && plan.faculty_id !== ctx.facultyId) {
    throw error(403, 'Not authorized');
  }
  if (ctx.role === 'hod' && plan.department_id !== ctx.departmentId) {
    throw error(403, 'Not authorized');
  }
  if (ctx.role === 'principal' && plan.college_id !== ctx.collegeId) {
    throw error(403, 'Not authorized');
  }

  // Only faculty can edit draft/rejected/returned plans
  if (ctx.role === 'faculty' && !['DRAFT', 'REJECTED', 'RETURNED_FOR_REVISION'].includes(plan.status)) {
    throw error(403, 'Cannot edit approved or submitted lesson plan');
  }

  const [options, teachingMethods, teachingAids, courseOutcomes] = await Promise.all([
    loadLessonPlanOptions(ctx),
    loadTeachingMethods(ctx),
    loadTeachingAids(ctx),
    loadCourseOutcomes(ctx, plan.subject_id),
  ]);

  return { plan, options, teachingMethods, teachingAids, courseOutcomes, userRole: ctx.role };
};

export const actions = {
  update: async (event) => {
    const { updateLessonPlanAction } = await import('#lib/server/lesson-plans');
    return updateLessonPlanAction(event);
  },
  addUnit: async (event) => {
    const { createLessonPlanUnitAction } = await import('#lib/server/lesson-plans');
    return createLessonPlanUnitAction(event);
  },
  updateUnit: async (event) => {
    const { updateLessonPlanUnitAction } = await import('#lib/server/lesson-plans');
    return updateLessonPlanUnitAction(event);
  },
  deleteUnit: async (event) => {
    const { deleteLessonPlanUnitAction } = await import('#lib/server/lesson-plans');
    return deleteLessonPlanUnitAction(event);
  },
  addTopic: async (event) => {
    const { createLessonPlanTopicAction } = await import('#lib/server/lesson-plans');
    return createLessonPlanTopicAction(event);
  },
  updateTopic: async (event) => {
    const { updateLessonPlanTopicAction } = await import('#lib/server/lesson-plans');
    return updateLessonPlanTopicAction(event);
  },
  deleteTopic: async (event) => {
    const { deleteLessonPlanTopicAction } = await import('#lib/server/lesson-plans');
    return deleteLessonPlanTopicAction(event);
  },
  createSession: async (event) => {
    const { createLessonPlanSessionAction } = await import('#lib/server/lesson-plans');
    return createLessonPlanSessionAction(event);
  },
  bulkCreateSessions: async (event) => {
    const { bulkCreateLessonPlanSessionsAction } = await import('#lib/server/lesson-plans');
    return bulkCreateLessonPlanSessionsAction(event);
  },
};