import { lessonPlanContext, getLessonPlan } from '#lib/server/lesson-plans';
import { error } from '@sveltejs/kit';

export const load = async (event) => {
  const ctx = await lessonPlanContext(event, ['hod', 'principal', 'university_admin']);
  const id = event.params.id;

  const plan = await getLessonPlan(ctx, id);

  if (ctx.role === 'hod' && plan.department_id !== ctx.departmentId) {
    throw error(403, 'Not authorized');
  }
  if (ctx.role === 'principal' && plan.college_id !== ctx.collegeId) {
    throw error(403, 'Not authorized');
  }

  return { plan, userRole: ctx.role };
};

export const actions = {
  review: async (event) => {
    const { reviewLessonPlanAction } = await import('#lib/server/lesson-plans');
    return reviewLessonPlanAction(event);
  },
};