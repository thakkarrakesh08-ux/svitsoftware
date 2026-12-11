import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	assignmentContext,
	createAndMaybePublish,
	loadEffectiveSettings,
	loadEligibleRecipients,
	loadMasters
} from '../../../../../lib/server/assignments';
import { canCreateAssignmentType } from '../../../../../lib/shared/assignment-utils';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await assignmentContext(event, ['principal']);
	const [masters, recipients, settings] = await Promise.all([
		loadMasters(ctx),
		loadEligibleRecipients(ctx, {
			q: event.url.searchParams.get('q') ?? '',
			departmentId: event.url.searchParams.get('departmentId') || undefined,
			collegeId: event.url.searchParams.get('collegeId') || undefined,
			role: event.url.searchParams.get('recipientRole') ?? undefined
		}),
		loadEffectiveSettings(ctx)
	]);
	return {
		masters,
		recipients,
		settings,
		role: ctx.role,
		allowedTypes: masters.types.filter((t: any) => canCreateAssignmentType(ctx.role ?? '', t.code)).map((t: any) => t.code),
		filters: {
			q: event.url.searchParams.get('q') ?? '',
			departmentId: event.url.searchParams.get('departmentId') ?? '',
			collegeId: event.url.searchParams.get('collegeId') ?? '',
			recipientRole: event.url.searchParams.get('recipientRole') ?? ''
		}
	};
};

export const actions: Actions = {
	create: async (event) => {
		const ctx = await assignmentContext(event, ['principal']);
		const formData = await event.request.formData();
		return createAndMaybePublish(ctx, formData, '/principal/assignments');
	}
};
