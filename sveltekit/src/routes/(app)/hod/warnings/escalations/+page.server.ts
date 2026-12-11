import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { warnContext, loadWarningsList, loadCategories, loadSeverities, loadDepartments, isManagerRole, WARNING_STATUSES } from '../../../../../lib/server/warnings';

export const load: PageServerLoad = async (event) => {
	const context = await warnContext(event);
	if (!isManagerRole(context.role)) {
		redirect(303, '/unauthorized');
	}
	const selectedAssignment = context.roleAssignments.find((a: { id: string }) => a.id === context.selectedRoleId);
	const collegeId = context.role === 'hod' || context.role === 'principal' ? selectedAssignment?.college_id ?? undefined : undefined;
	const status = event.url.searchParams.get('status') ?? 'escalated';
	const q = event.url.searchParams.get('q') ?? '';
	const [rows, categories, severities, departments] = await Promise.all([
		loadWarningsList(context, { status, q, recipientType: 'all', category: '', severity: '', collegeId, from: '', to: '' }),
		loadCategories(context, { collegeId: collegeId ?? null, recipientType: null }),
		loadSeverities(context),
		loadDepartments(context, { collegeId })
	]);
	return {
		...rows,
		categories, severities, departments,
		role: context.role,
		university: context.university,
		collegeId,
		title: 'Escalated warnings',
		filters: { status, q, recipientType: 'all', category: '', severity: '', departmentId: '', collegeId: collegeId ?? '', from: '', to: '' },
		statuses: WARNING_STATUSES,
		recipientTypes: [
			{ value: 'all', label: 'All' },
			{ value: 'student', label: 'Students' },
			{ value: 'faculty', label: 'Faculty' }
		]
	};
};
