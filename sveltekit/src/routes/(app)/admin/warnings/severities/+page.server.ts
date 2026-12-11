import { error, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { warnContext, loadSeverities, upsertSeverity, deleteSeverityAction } from '../../../../../lib/server/warnings';

export const load: PageServerLoad = async (event) => {
	const context = await warnContext(event);
	if (context.role !== 'university_admin') {
		redirect(303, '/unauthorized');
	}
	const severities = await loadSeverities(context);
	return { severities, university: context.university, role: context.role };
};

export const actions: Actions = {
	upsert: async (event) => {
		const context = await warnContext(event);
		const formData = await event.request.formData();
		return upsertSeverity(context, formData);
	},
	remove: async (event) => {
		const context = await warnContext(event);
		const formData = await event.request.formData();
		return deleteSeverityAction(context, formData);
	}
};
