import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	warnContext,
	isManagerRole,
	loadWarningDetail,
	escalateWarningAction,
	resolveWarningAction,
	cancelWarningAction,
	archiveWarningAction,
	updateWarningDetailsAction,
	addWarningRecipientsAction,
	reviewSuggestionAction
} from '../../../../../lib/server/warnings';

export const load: PageServerLoad = async (event) => {
	const context = await warnContext(event);
	if (!isManagerRole(context.role)) {
		redirect(303, '/unauthorized');
	}
	const warningId = event.params.id;
	const detail = await loadWarningDetail(context, warningId);
	if (!detail) error(404, 'Warning not found or not accessible.');
	return { ...detail, role: context.role, university: context.university, warningId };
};

export const actions: Actions = {
	escalate: async (event) => {
		const context = await warnContext(event);
		const formData = await event.request.formData();
		return escalateWarningAction(context, formData);
	},
	resolve: async (event) => {
		const context = await warnContext(event);
		const formData = await event.request.formData();
		return resolveWarningAction(context, formData);
	},
	cancel: async (event) => {
		const context = await warnContext(event);
		const formData = await event.request.formData();
		return cancelWarningAction(context, formData);
	},
	archive: async (event) => {
		const context = await warnContext(event);
		const formData = await event.request.formData();
		return archiveWarningAction(context, formData);
	},
	updateDetails: async (event) => {
		const context = await warnContext(event);
		const formData = await event.request.formData();
		return updateWarningDetailsAction(context, formData);
	},
	addRecipients: async (event) => {
		const context = await warnContext(event);
		const formData = await event.request.formData();
		return addWarningRecipientsAction(context, formData);
	},
	reviewSuggestion: async (event) => {
		const context = await warnContext(event);
		const formData = await event.request.formData();
		return reviewSuggestionAction(context, formData);
	}
};
