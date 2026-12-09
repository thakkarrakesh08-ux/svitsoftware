import { error } from '@sveltejs/kit';
import { z } from 'zod';
import type { PageServerLoad } from './$types';
import { requireSuperAdmin } from '../../../../../lib/server/admin';
import {
	getCollegeRecord,
	loadCollegeTheme,
	listCollegePrincipals,
} from '../../../../../lib/server/college-management';

const auditSchema = z.array(
	z.object({
		id: z.string().uuid(),
		action: z.enum(['INSERT', 'UPDATE', 'DELETE']),
		actor_id: z.string().uuid().nullable(),
		created_at: z.string(),
		changes: z.record(z.string(), z.unknown())
	})
);

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await requireSuperAdmin(event);
	const id = z.string().uuid().safeParse(event.params.id);
	if (!id.success) error(404, 'College not found.');
	const college = await getCollegeRecord(context.supabase, context.university.id, id.data);
	const [theme, auditResult] = await Promise.all([
		loadCollegeTheme(context.supabase, college.id),
		context.supabase
			.from('audit_logs')
			.select('id, action, actor_id, created_at, changes')
			.eq('university_id', context.university.id)
			.eq('college_id', college.id)
			.eq('entity_type', 'colleges')
			.eq('entity_id', college.id)
			.order('created_at', { ascending: false })
			.limit(25)
	]);
	if (auditResult.error) error(503, `Unable to load college audit history: ${auditResult.error.message}`);
	const parsedAudit = auditSchema.safeParse(auditResult.data);
	if (!parsedAudit.success) error(500, 'College audit history has an unexpected format.');
	const principals = await listCollegePrincipals(context.supabase, context.university.id, college.id);
	const principal = principals.find((candidate) => candidate.id === college.principal_user_id) ?? null;

	return {
		college,
		theme,
		logoUrl: theme.logoUrl,
		principal,
		principals,
		auditLogs: parsedAudit.data
	};
};
