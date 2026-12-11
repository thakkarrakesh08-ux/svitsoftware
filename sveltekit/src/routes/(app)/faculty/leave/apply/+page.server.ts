import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	handleLeaveAction,
	leaveContext,
	loadLeaveMasters
} from '../../../../../lib/server/leave';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await leaveContext(event, ['faculty', 'hod', 'principal']);
	const masters = await loadLeaveMasters(ctx);
	const today = new Date().toISOString().slice(0, 10);
	return {
		types: masters.applicableTypes,
		settings: masters.settings.effective,
		holidays: masters.holidays.filter((h: any) => h.is_active && h.holiday_date >= today).slice(0, 15),
		hasFacultyProfile: !!ctx.faculty
	};
};

export const actions: Actions = {
	preview: async (event) => {
		const ctx = await leaveContext(event, ['faculty', 'hod', 'principal']);
		return handleLeaveAction(ctx, 'preview', await event.request.formData());
	},
	submit: async (event) => {
		const ctx = await leaveContext(event, ['faculty', 'hod', 'principal']);
		const result = await handleLeaveAction(ctx, 'submit', await event.request.formData());
		const applicationId = (result as any)?.applicationId as string | undefined;
		if (applicationId) redirect(303, `/faculty/leave/${applicationId}?success=submitted`);
		return result;
	}
};
