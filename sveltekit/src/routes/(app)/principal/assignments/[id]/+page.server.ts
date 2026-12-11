import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	assignmentContext,
	handleAssignmentAction,
	loadAssignmentDetail,
	publishAssignmentById,
	successMessageFrom
} from '../../../../../lib/server/assignments';

const ROLES = ['principal', 'university_admin'];

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await assignmentContext(event, ROLES);
	const detail = await loadAssignmentDetail(ctx, event.params.id!);
	return {
		...detail,
		role: ctx.role,
		successMessage: successMessageFrom({ success: event.url.searchParams.get('success') })
	};
};

async function act(event: Parameters<Actions[keyof Actions]>[0], name: string) {
	const ctx = await assignmentContext(event, ROLES);
	const formData = await event.request.formData();
	if (name === 'publish') {
		const published = await publishAssignmentById(ctx, event.params.id!);
		if (!('ok' in published)) return published;
		redirect(303, `?success=published`);
	}
	const result = await handleAssignmentAction(ctx, name, formData);
	if (result && typeof result === 'object' && 'success' in result) {
		redirect(303, `?success=${encodeURIComponent(String(result.success))}`);
	}
	return result ?? fail(400, { error: 'Action failed.' });
}

export const actions: Actions = {
	publish: (event) => act(event, 'publish'),
	review: (event) => act(event, 'review'),
	extendAssignment: (event) => act(event, 'extendAssignment'),
	extendRecipient: (event) => act(event, 'extendRecipient'),
	cancel: (event) => act(event, 'cancel'),
	remind: (event) => act(event, 'remind'),
	escalate: (event) => act(event, 'escalate'),
	resolveEscalation: (event) => act(event, 'resolveEscalation'),
	comment: (event) => act(event, 'comment'),
	instructions: (event) => act(event, 'instructions'),
	suggestions: (event) => act(event, 'suggestions')
};
