import type { PageServerLoad, Actions, RequestEvent } from './$types';
import { fail } from '@sveltejs/kit';
import { notifContext, loadAnnouncementDetail, handleAnnouncementTransition } from '#lib/server/notifications';

export const load: PageServerLoad = async (event) => {
	const ctx = await notifContext(event, ['university_admin']);
	return loadAnnouncementDetail(ctx, event.params.id);
};
export const actions: Actions = {
	transition: async (event: RequestEvent) => {
		const ctx = await notifContext(event, ['university_admin']);
		return handleAnnouncementTransition(ctx, event.params.id, await event.request.formData());
	},
	acknowledge: async (event: RequestEvent) => {
		const ctx = await notifContext(event, ['university_admin']);
		const { data: notif } = await ctx.supabase
			.from('notifications')
			.select('id')
			.eq('user_id', ctx.user.id)
			.eq('announcement_id', event.params.id)
			.maybeSingle();
		if (!notif) return fail(400, { error: 'No notification found for this announcement.' });
		const { data, error: err } = await ctx.supabase.rpc('notif_acknowledge', { p_notification_id: notif.id });
		if (err) return fail(400, { error: err.message });
		if (!data) return fail(400, { error: 'Already acknowledged or acknowledgement is not required.' });
		return { success: 'Acknowledgement recorded' };
	}
};
