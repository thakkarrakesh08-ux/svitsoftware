import type { PageServerLoad } from './$types';
import { assignmentContext, loadEffectiveSettings, loadMasters } from '../../../../../lib/server/assignments';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await assignmentContext(event, ['hod']);
	const [settings, masters] = await Promise.all([loadEffectiveSettings(ctx), loadMasters(ctx)]);
	return { settings, masters, role: ctx.role };
};
