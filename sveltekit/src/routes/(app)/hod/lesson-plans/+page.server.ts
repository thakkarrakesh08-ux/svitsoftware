import { lessonPlanContext, listLessonPlans, loadLessonPlanOptions } from '#lib/server/lesson-plans';

export const load = async (event) => {
  const ctx = await lessonPlanContext(event, ['hod', 'principal', 'university_admin']);
  const url = new URL(event.request.url);

  const filters = {
    page: parseInt(url.searchParams.get('page') || '1'),
    pageSize: 20,
    q: url.searchParams.get('q') || '',
    status: url.searchParams.get('status') || 'all',
    department_id: ctx.departmentId,
    date_from: url.searchParams.get('date_from') || undefined,
    date_to: url.searchParams.get('date_to') || undefined,
  };

  // For HOD, also show pending review plans
  if (url.pathname.includes('/pending')) {
    filters.status = 'SUBMITTED,UNDER_REVIEW,RESUBMITTED';
  }

  const [plans, options] = await Promise.all([
    listLessonPlans(ctx, filters),
    loadLessonPlanOptions(ctx),
  ]);

  return {
    plans,
    options,
    filters,
    userRole: ctx.role,
    isPending: url.pathname.includes('/pending'),
  };
};