import { error, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	warnContext, isManagerRole, loadWarningDetail, updateWarningDetailsAction
} from '../../../../../../lib/server/warnings';

export const load: PageServerLoad = async (event) => {
	const context = await warnContext(event);
	if (!isManagerRole(context.role)) {
		redirect(303, '/unauthorized');
	}
	const warningId = event.params.id;
	const detail = await loadWarningDetail(context, warningId);
	if (!detail) error(404, 'Warning not found or not accessible.');
	if (['resolved', 'cancelled', 'archived'].includes(detail.warning.status)) {
		redirect(303, `/hod/warnings/${warningId}`);
	}
	return { ...detail };
};

export const actions: Actions = {
	updateDetails: async (event) => {
		const context = await warnContext(event);
		const formData = await event.request.formData();
		return updateWarningDetailsAction(context, formData);
	}
};
