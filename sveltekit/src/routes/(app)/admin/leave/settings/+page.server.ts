import type { Actions, PageServerLoad, RequestEvent } from './$types';
import {
	handleLeaveAction,
	leaveContext,
	loadEffectiveLeaveSettings,
	loadLeaveMasters
} from '../../../../../lib/server/leave';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await leaveContext(event, ['university_admin']);
	const collegeParam = event.url.searchParams.get('college');
	const override = collegeParam === null ? undefined : collegeParam || null;
	const [settings, masters] = await Promise.all([
		loadEffectiveLeaveSettings(ctx, override),
		loadLeaveMasters(ctx)
	]);
	return {
		rows: settings.rows,
		effective: settings.effective,
		selectedCollegeId: settings.selectedCollegeId,
		colleges: masters.colleges
	};
};

async function act(event: RequestEvent) {
	const ctx = await leaveContext(event, ['university_admin']);
	return handleLeaveAction(ctx, 'settings', await event.request.formData());
}

export const actions: Actions = {
	settings: (event) => act(event)
};
