import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireSuperAdmin } from '../../../../lib/server/admin';
import { loadAttendancePage, reviewCorrectionAction } from '../../../../lib/server/attendance-admin';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await requireSuperAdmin(event);
	const params = event.url.searchParams;
	const today = new Date().toISOString().slice(0, 10);
	const filters = {
		from: params.get('from') ?? today,
		to: params.get('to') ?? today,
		class_id: params.get('class_id') ?? '',
		report_type: params.get('report_type') ?? 'all'
	};
	try {
		const data = await loadAttendancePage(context.supabase, context.university.id, filters);
		return { ...data, filters, university: context.university };
	} catch (cause) {
		if (cause && typeof cause === 'object' && 'status' in cause) throw cause;
		error(503, cause instanceof Error ? cause.message : 'Unable to load attendance.');
	}
};

export const actions: Actions = {
	reviewCorrection: reviewCorrectionAction
};
