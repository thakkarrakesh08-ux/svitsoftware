import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad, RequestEvent } from './$types';
import {
	handleLeaveAction,
	leaveContext,
	leaveSuccessText,
	loadEffectiveLeaveSettings,
	loadLeaveDetail
} from '../../../../../lib/server/leave';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await leaveContext(event, ['faculty', 'hod', 'principal']);
	const detail = await loadLeaveDetail(ctx, event.params.id ?? '');
	const settings = await loadEffectiveLeaveSettings(ctx, detail.application.college_id);
	return {
		...detail,
		settingsLabels: {
			firstHalf: settings.effective.first_half_name ?? 'First Half',
			secondHalf: settings.effective.second_half_name ?? 'Second Half'
		},
		successMessage: leaveSuccessText(event.url.searchParams.get('success') ?? '')
	};
};

async function act(event: RequestEvent, name: string) {
	const ctx = await leaveContext(event, ['faculty', 'hod', 'principal']);
	const result = await handleLeaveAction(ctx, name, await event.request.formData());
	const success = (result as any)?.success as string | undefined;
	if (success) redirect(303, `/faculty/leave/${event.params.id}?success=${success}`);
	return result;
}

export const actions: Actions = {
	approve: (event) => act(event, 'approve'),
	clarification: (event) => act(event, 'clarification'),
	cancel: (event) => act(event, 'cancel'),
	requestCancellation: (event) => act(event, 'requestCancellation'),
	decideCancellation: (event) => act(event, 'decideCancellation'),
	upload: (event) => act(event, 'upload'),
	amend: (event) => act(event, 'amend')
};
