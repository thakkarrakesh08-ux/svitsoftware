import { lessonPlanContext, getLessonPlan } from '#lib/server/lesson-plans';
import { error } from '@sveltejs/kit';

export const load = async (event) => {
  const ctx = await lessonPlanContext(event, ['faculty', 'hod', 'principal', 'university_admin']);
  const id = event.params.id;

  const plan = await getLessonPlan(ctx, id);

  // Check access permissions
  if (ctx.role === 'faculty' && plan.faculty_id !== ctx.facultyId) {
    throw error(403, 'Not authorized to view this lesson plan');
  }
  if (ctx.role === 'hod' && plan.department_id !== ctx.departmentId) {
    throw error(403, 'Not authorized to view this lesson plan');
  }
  if (ctx.role === 'principal' && plan.college_id !== ctx.collegeId) {
    throw error(403, 'Not authorized to view this lesson plan');
  }

  return { plan, userRole: ctx.role, facultyId: ctx.facultyId };
};