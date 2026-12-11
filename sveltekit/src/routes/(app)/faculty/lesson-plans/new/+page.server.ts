import { lessonPlanContext, loadLessonPlanOptions } from '#lib/server/lesson-plans';
import { redirect } from '@sveltejs/kit';

export const load = async (event) => {
  const ctx = await lessonPlanContext(event, ['faculty']);
  if (!ctx.facultyId) throw redirect(303, '/faculty/lesson-plans?error=no_faculty_profile');

  const options = await loadLessonPlanOptions(ctx);

  // Filter allocations for current faculty
  const facultyAllocations = options.allocations.filter((a: any) => a.faculty_id === ctx.facultyId && a.is_active);

  return {
    options: {
      ...options,
      allocations: facultyAllocations,
    },
    facultyId: ctx.facultyId,
  };
};

export const actions = {
  create: async (event) => {
    const { createLessonPlanAction } = await import('#lib/server/lesson-plans');
    return createLessonPlanAction(event);
  },
};