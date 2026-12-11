import { error, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	warnContext, isRecipientRole, loadWarningDetail, acknowledgeWarningAction, replyToWarningAction, markViewedAction
} from '../../../../../lib/server/warnings';

export const load: PageServerLoad = async (event) => {
	const context = await warnContext(event);
	if (!isRecipientRole(context.role)) {
		redirect(303, '/unauthorized');
	}
	const warningId = event.params.id;
	const detail = await loadWarningDetail(context, warningId);
	if (!detail) error(404, 'Warning not found or not accessible.');
	const recipient = detail.recipients.find((r: { recipient_profile_id: string | null }) => r.recipient_profile_id === context.user.id);
	if (!recipient) error(403, 'You are not a recipient of this warning.');
	await markViewedAction(context, recipient.id).catch(() => {});
	return { ...detail, myRecipient: recipient };
};

export const actions: Actions = {
	acknowledge: async (event) => {
		const context = await warnContext(event);
		const formData = await event.request.formData();
		return acknowledgeWarningAction(context, formData);
	},
	reply: async (event) => {
		const context = await warnContext(event);
		const formData = await event.request.formData();
		return replyToWarningAction(context, formData);
	}
};
