import { error } from '@sveltejs/kit';
import { z } from 'zod';
import type { Actions, PageServerLoad } from './$types';
import { requireSuperAdmin } from '../../../lib/server/admin';
import { deleteUniversityAction, saveUniversityAction } from '../../../lib/server/university-actions';
import { signedLogoUrl } from '../../../lib/server/college-management';

const auditRowsSchema = z.array(
	z.object({
		id: z.string().uuid(),
		entity_type: z.string(),
		entity_id: z.string().uuid(),
		action: z.enum(['INSERT', 'UPDATE', 'DELETE']),
		actor_id: z.string().uuid().nullable(),
		created_at: z.string(),
		changes: z.record(z.string(), z.unknown())
	})
);

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await requireSuperAdmin(event);
	const [auditResult, collegeResult, logoUrl] = await Promise.all([
		context.supabase
			.from('audit_logs')
			.select('id, entity_type, entity_id, action, actor_id, created_at, changes')
			.eq('university_id', context.university.id)
			.eq('entity_type', 'universities')
			.order('created_at', { ascending: false })
			.limit(25),
		context.supabase
			.from('colleges')
			.select('id', { count: 'exact', head: true })
			.eq('university_id', context.university.id),
		signedLogoUrl(context.supabase, context.university.logo_path)
	]);
	if (auditResult.error) error(500, `Unable to load audit history: ${auditResult.error.message}`);
	if (collegeResult.error) error(500, `Unable to load college total: ${collegeResult.error.message}`);
	const parsedAuditRows = auditRowsSchema.safeParse(auditResult.data);
	if (!parsedAuditRows.success) error(500, 'Audit records have an unexpected data format.');
	return {
		university: context.university,
		collegeCount: collegeResult.count ?? 0,
		auditLogs: parsedAuditRows.data,
		logoUrl
	};
};

export const actions: Actions = {
	save: saveUniversityAction,
	delete: deleteUniversityAction
};
