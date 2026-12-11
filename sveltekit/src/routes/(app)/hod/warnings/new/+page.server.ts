import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import {
	warnContext,
	issueWarningAction,
	isManagerRole,
	loadCategories,
	loadSeverities,
	loadTemplates,
	loadStudentOptions,
	loadFacultyOptions,
	loadSettings
} from '../../../../../lib/server/warnings';

export const load: PageServerLoad = async (event) => {
	const context = await warnContext(event);
	if (!isManagerRole(context.role)) {
		redirect(303, '/unauthorized');
	}

	const selectedAssignment = context.roleAssignments.find((a) => a.id === context.selectedRoleId);
	const recipientType = (event.url.searchParams.get('t') ?? 'student') as 'student' | 'faculty';
	const departmentId = context.role === 'hod' ? selectedAssignment?.department_id ?? null : null;
	const collegeId = context.role === 'hod' || context.role === 'principal' ? selectedAssignment?.college_id ?? null : null;

	const [categories, severities, templates, students, faculty, settings] = await Promise.all([
		loadCategories(context, { collegeId, recipientType: null }),
		loadSeverities(context),
		loadTemplates(context, { language: 'en' }),
		departmentId ? loadStudentOptions(context, { collegeId, departmentId }) : Promise.resolve([]),
		departmentId ? loadFacultyOptions(context, { collegeId, departmentId }) : Promise.resolve([]),
		loadSettings(context)
	]);

	return {
		role: context.role,
		recipientType,
		departmentId,
		collegeId,
		categories,
		severities,
		templates,
		students,
		faculty,
		settings,
		university: context.university
	};
};

export const actions = {
	issue: async (event) => {
		const context = await warnContext(event);
		const formData = await event.request.formData();
		return issueWarningAction(context, formData);
	}
};
