import { error } from '@sveltejs/kit';
import { z } from 'zod';
import type { PageServerLoad } from './$types';
import { requireSuperAdmin } from '../../../lib/server/admin';

const dashboardSchema = z.object({
	total_colleges: z.number().int().nonnegative(),
	active_colleges: z.number().int().nonnegative(),
	inactive_colleges: z.number().int().nonnegative(),
	total_departments: z.number().int().nonnegative(),
	total_programmes: z.number().int().nonnegative(),
	total_branches: z.number().int().nonnegative(),
	total_semesters: z.number().int().nonnegative(),
	total_divisions: z.number().int().nonnegative(),
	total_subjects: z.number().int().nonnegative(),
	total_faculty: z.number().int().nonnegative(),
	total_students: z.number().int().nonnegative(),
	colleges: z.array(
		z.object({
			id: z.string().uuid(),
			college_name: z.string(),
			college_code: z.string(),
			is_active: z.boolean(),
			department_count: z.number().int().nonnegative(),
			programme_count: z.number().int().nonnegative(),
			faculty_count: z.number().int().nonnegative(),
			student_count: z.number().int().nonnegative()
		})
	),
	notifications: z.array(
		z.object({
			id: z.string().uuid(),
			title: z.string(),
			message: z.string(),
			created_at: z.string()
		})
	)
});
const recentCollegesSchema = z.array(
	z.object({
		id: z.string().uuid(),
		college_name: z.string(),
		college_code: z.string(),
		city: z.string().nullable(),
		is_active: z.boolean(),
		created_at: z.string()
	})
);

export const load: PageServerLoad = async (event) => {
	const context = await requireSuperAdmin(event);
	const [summaryResult, recentlyAddedResult] = await Promise.all([
		context.supabase.rpc('university_dashboard_summary'),
		context.supabase
			.from('colleges')
			.select('id, college_name, college_code, city, is_active, created_at')
			.eq('university_id', context.university.id)
			.order('created_at', { ascending: false })
			.limit(5)
	]);
	if (summaryResult.error) error(500, `Unable to load dashboard data: ${summaryResult.error.message}`);
	if (recentlyAddedResult.error) error(503, `Unable to load recently added colleges: ${recentlyAddedResult.error.message}`);

	const result = dashboardSchema.safeParse(summaryResult.data);
	if (!result.success) error(500, 'The dashboard response did not match the expected data format.');
	const recentColleges = recentCollegesSchema.safeParse(recentlyAddedResult.data);
	if (!recentColleges.success) error(500, 'Recently added colleges have an unexpected format.');

	return {
		summary: result.data,
		recentlyAddedColleges: recentColleges.data,
		dateLabel: new Intl.DateTimeFormat('en', {
			weekday: 'long',
			month: 'long',
			day: 'numeric',
			year: 'numeric',
			timeZone: 'UTC'
		}).format(new Date())
	};
};
