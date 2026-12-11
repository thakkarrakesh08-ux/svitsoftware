import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	warnContext, isManagerRole, loadWarningDetail, addWarningRecipientsAction,
	loadStudentOptions, loadFacultyOptions
} from '../../../../../../lib/server/warnings';

export const load: PageServerLoad = async (event) => {
	const context = await warnContext(event);
	if (!isManagerRole(context.role)) {
		redirect(303, '/unauthorized');
	}
	const warningId = event.params.id;
	const detail = await loadWarningDetail(context, warningId);
	if (!detail) error(404, 'Warning not found or not accessible.');
	const collegeId = detail.warning.college_id ?? null;
	const departmentId = detail.warning.department_id ?? null;
	const [students, faculty] = await Promise.all([
		(collegeId || departmentId) ? loadStudentOptions(context, { collegeId, departmentId }) : Promise.resolve([]),
		(collegeId || departmentId) ? loadFacultyOptions(context, { collegeId, departmentId }) : Promise.resolve([])
	]);
	return { ...detail, students, faculty };
};

export const actions: Actions = {
	addRecipients: async (event) => {
		const context = await warnContext(event);
		const formData = await event.request.formData();
		return addWarningRecipientsAction(context, formData);
	}
};
