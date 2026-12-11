import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	assignmentContext,
	loadAssignmentDetail,
	loadEffectiveSettings,
	loadEligibleRecipients,
	loadMasters,
	publishAssignmentById,
	saveAssignmentDraft,
	successMessageFrom
} from '../../../../../../lib/server/assignments';
import { canCreateAssignmentType } from '../../../../../../lib/shared/assignment-utils';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const ctx = await assignmentContext(event, ['principal']);
	const detail = await loadAssignmentDetail(ctx, event.params.id!);
	if (detail.assignment.status !== 'draft') {
		redirect(303, `/principal/assignments/${event.params.id}?success=published_only_drafts_can_be_edited`);
	}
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
		assignment: detail.assignment,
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
		},
		formError: event.url.searchParams.get('error') ?? undefined,
		successMessage: successMessageFrom({ success: event.url.searchParams.get('success') })
	};
};

export const actions: Actions = {
	create: async (event) => {
		const ctx = await assignmentContext(event, ['principal']);
		const formData = await event.request.formData();
		const saved = await saveAssignmentDraft(ctx, formData);
		if (!('id' in saved)) return saved;
		if (String(formData.get('intent') ?? '') === 'publish') {
			const published = await publishAssignmentById(ctx, saved.id);
			if (!('ok' in published)) {
				redirect(303, `?error=${encodeURIComponent(String((published as any).data?.error ?? 'Publish failed.'))}`);
			}
			redirect(303, `/principal/assignments/${saved.id}?success=published`);
		}
		redirect(303, `?success=draft_saved`);
	}
};
