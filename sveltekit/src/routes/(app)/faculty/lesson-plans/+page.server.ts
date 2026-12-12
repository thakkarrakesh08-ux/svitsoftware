import { lessonPlanContext, listLessonPlans, loadLessonPlanOptions } from '#lib/server/lesson-plans';
import { lessonPlanFiltersSchema } from '#lib/shared/lesson-plan-schemas';
import { redirect } from '@sveltejs/kit';

export const load = async (event) => {
  const ctx = await lessonPlanContext(event, ['faculty']);
  const url = new URL(event.request.url);
  
  const filters = lessonPlanFiltersSchema.parse({
    page: url.searchParams.get('page') ?? undefined,
    pageSize: 20,
    q: url.searchParams.get('q') ?? '',
    status: url.searchParams.get('status') ?? 'all',
    college_id: ctx.collegeId ?? '',
    department_id: ctx.departmentId ?? '',
    date_from: url.searchParams.get('date_from') ?? undefined,
    date_to: url.searchParams.get('date_to') ?? undefined,
  });

  const [plans, options] = await Promise.all([
    listLessonPlans(ctx, filters),
    loadLessonPlanOptions(ctx),
  ]);

  return {
    plans,
    options,
    filters,
    userRole: ctx.role,
  };
};