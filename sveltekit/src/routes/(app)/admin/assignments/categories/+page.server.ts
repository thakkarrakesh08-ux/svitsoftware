import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { assignmentContext, loadMasters, masterAction, type MasterKind } from '../../../../../lib/server/assignments';

const KIND: MasterKind = 'categories';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await assignmentContext(event, ['university_admin']);
	return { masters: await loadMasters(ctx), role: ctx.role, successMessage: event.url.searchParams.get('success') ?? '' };
};

async function act(event: Parameters<Actions[keyof Actions]>[0]) {
	const ctx = await assignmentContext(event, ['university_admin']);
	const formData = await event.request.formData();
	const result = await masterAction(ctx, KIND, formData);
	if (result && typeof result === 'object' && 'success' in result) {
		const { redirect } = await import('@sveltejs/kit');
		redirect(303, `?success=${encodeURIComponent(String(result.success))}`);
	}
	return result ?? fail(400, { error: 'Action failed.' });
}

export const actions: Actions = { create: act, update: act, toggle: act, remove: act };
