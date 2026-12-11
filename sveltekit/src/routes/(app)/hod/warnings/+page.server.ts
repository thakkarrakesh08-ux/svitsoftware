import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { warnContext } from '../../../../lib/server/warnings';
import { loadWarningsList, loadCategories, loadSeverities, loadDepartments, loadColleges, isManagerRole, WARNING_STATUSES } from '../../../../lib/server/warnings';

export const load: PageServerLoad = async (event) => {
	const context = await warnContext(event);
	if (!isManagerRole(context.role)) {
		redirect(303, '/unauthorized');
	}

	const selectedAssignment = context.roleAssignments.find((a) => a.id === context.selectedRoleId);
	const collegeId = context.role === 'hod' || context.role === 'principal' ? selectedAssignment?.college_id ?? undefined : undefined;

	const status = event.url.searchParams.get('status') ?? 'all';
	const q = event.url.searchParams.get('q') ?? '';
	const recipientType = event.url.searchParams.get('recipientType') ?? 'all';
	const category = event.url.searchParams.get('category') ?? '';
	const severity = event.url.searchParams.get('severity') ?? '';
	const departmentId = event.url.searchParams.get('departmentId') || undefined;
	const from = event.url.searchParams.get('from') ?? '';
	const to = event.url.searchParams.get('to') ?? '';

	const [rows, categories, severities, departments] = await Promise.all([
		loadWarningsList(context, { status, q, recipientType, category, severity, departmentId, collegeId, from, to }),
		loadCategories(context, { collegeId: collegeId ?? null, recipientType: null }),
		loadSeverities(context),
		loadDepartments(context, { collegeId })
	]);

	return {
		...rows,
		categories,
		severities,
		departments,
		role: context.role,
		university: context.university,
		collegeId,
		filters: { status, q, recipientType, category, severity, departmentId: departmentId ?? '', collegeId: collegeId ?? '', from, to },
		statuses: WARNING_STATUSES,
		recipientTypes: [
			{ value: 'all', label: 'All' },
			{ value: 'student', label: 'Students' },
			{ value: 'faculty', label: 'Faculty' }
		]
	};
};
