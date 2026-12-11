import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { warnContext, isRecipientRole, formatWarningDate, isOverdue } from '../../../../lib/server/warnings';

export const load: PageServerLoad = async (event) => {
	const context = await warnContext(event);
	if (!isRecipientRole(context.role)) {
		redirect(303, '/unauthorized');
	}

	const { data: recipients, error } = await context.supabase
		.from('warning_recipients')
		.select('*, warning(id, warning_number, title, category, severity, status, respond_by, issued_at, warning_date, issuer_name, college_id, department_id)')
		.eq('recipient_profile_id', context.user.id)
		.order('created_at', { ascending: false });
	if (error) throw new Error(`Unable to load warnings: ${error.message}`);

	const rows = (recipients ?? []) as Array<{ warning: any } & { status: string; viewed_at: string | null; acknowledged_at: string | null; replied_at: string | null; resolved_at: string | null; recipient_type: string; recipient_name: string; recipient_code: string | null }>;

	const stats = {
		total: rows.length,
		new: rows.filter((r) => r.status === 'pending').length,
		viewed: rows.filter((r) => r.status === 'viewed').length,
		acknowledged: rows.filter((r) => r.status === 'acknowledged').length,
		pendingReply: rows.filter((r) => r.status === 'replied').length,
		overdue: rows.filter((r) => r.status !== 'resolved' && (isOverdue(r.warning.respond_by, r.status) || isOverdue(r.warning.action_deadline, r.status))).length,
		resolved: rows.filter((r) => r.status === 'resolved').length
	};

	return { rows, stats, role: context.role, university: context.university, formatWarningDate };
};
