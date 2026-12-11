import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	acknowledgeAction,
	assignmentContext,
	commentAction,
	loadAssignmentDetail,
	loadEligibleRecipients,
	progressAction,
	startWorkAction,
	submitWorkAction
} from '../../../../../lib/server/assignments';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await assignmentContext(event, ['faculty', 'hod', 'principal']);
	const detail = await loadAssignmentDetail(ctx, event.params.id!);
	const people = ctx.role === 'faculty' ? await loadEligibleRecipients(ctx, {}).catch(() => []) : [];
	const managers = people.filter((p) => p.role === 'hod' || p.role === 'principal');
	return {
		...detail,
		managers,
		myRecipient: detail.recipients.find((r: any) => r.recipient_user_id === ctx.user.id) ?? null,
		successMessage: event.url.searchParams.get('success') ?? ''
	};
};

async function act(event: Parameters<Actions[keyof Actions]>[0], name: string) {
	const ctx = await assignmentContext(event, ['faculty', 'hod', 'principal']);
	const formData = await event.request.formData();
	let result: any;
	if (name === 'acknowledge') result = await acknowledgeAction(ctx, formData);
	else if (name === 'start') result = await startWorkAction(ctx, formData);
	else if (name === 'progress') result = await progressAction(ctx, formData);
	else if (name === 'saveDraft') result = await submitWorkAction(ctx, formData, false);
	else if (name === 'submit') result = await submitWorkAction(ctx, formData, true);
	else if (name === 'comment') result = await commentAction(ctx, formData);
	else return result;
	if (result && typeof result === 'object' && 'success' in result) {
		redirect(303, `?success=${encodeURIComponent(String(result.success))}`);
	}
	return result;
}

export const actions: Actions = {
	acknowledge: (event) => act(event, 'acknowledge'),
	start: (event) => act(event, 'start'),
	progress: (event) => act(event, 'progress'),
	saveDraft: (event) => act(event, 'saveDraft'),
	submit: (event) => act(event, 'submit'),
	comment: (event) => act(event, 'comment')
};
