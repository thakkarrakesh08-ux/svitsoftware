import type { Actions, PageServerLoad } from './$types';
import { assignmentContext, loadEffectiveSettings, loadMasters, upsertSettingsAction } from '../../../../../lib/server/assignments';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await assignmentContext(event, ['principal']);
	const [settings, masters] = await Promise.all([loadEffectiveSettings(ctx), loadMasters(ctx)]);
	return { settings, colleges: masters.colleges, role: ctx.role, successMessage: event.url.searchParams.get('success') === 'settings_saved' ? 'Settings saved.' : '' };
};

export const actions: Actions = {
	upsert: async (event) => {
		const ctx = await assignmentContext(event, ['principal']);
		const result = await upsertSettingsAction(ctx, await event.request.formData());
		if (result && typeof result === 'object' && 'success' in result) {
			const { redirect } = await import('@sveltejs/kit');
			redirect(303, '/principal/assignments/settings?success=settings_saved');
		}
		return result;
	}
};
