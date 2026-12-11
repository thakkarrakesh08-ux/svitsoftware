import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { assignmentContext, loadEffectiveSettings, loadMasters, upsertSettingsAction } from '../../../../../lib/server/assignments';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await assignmentContext(event, ['university_admin']);
	const collegeId = event.url.searchParams.get('collegeId') || null;
	const [settings, masters] = await Promise.all([loadEffectiveSettings(ctx, collegeId), loadMasters(ctx)]);
	return { settings, colleges: masters.colleges, role: ctx.role, successMessage: event.url.searchParams.get('success') === 'settings_saved' ? 'Settings saved.' : '' };
};

export const actions: Actions = {
	upsert: async (event) => {
		const ctx = await assignmentContext(event, ['university_admin']);
		const formData = await event.request.formData();
		const collegeId = String(formData.get('college_id') ?? '');
		const result = await upsertSettingsAction(ctx, formData);
		if (result && typeof result === 'object' && 'success' in result) {
			redirect(303, `/admin/assignments/settings?success=settings_saved${collegeId ? `&collegeId=${encodeURIComponent(collegeId)}` : ''}`);
		}
		return result;
	}
};
