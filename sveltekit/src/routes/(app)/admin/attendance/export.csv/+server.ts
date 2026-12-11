import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireSuperAdmin } from '../../../../../lib/server/admin';
import { loadAttendancePage } from '../../../../../lib/server/attendance-admin';
import { toCsv } from '../../../../../lib/server/module-utils';

export const GET: RequestHandler = async (event) => {
	const context = await requireSuperAdmin(event);
	const params = event.url.searchParams;
	const today = new Date().toISOString().slice(0, 10);
	const filters = {
		from: params.get('from') ?? today,
		to: params.get('to') ?? today,
		class_id: params.get('class_id') ?? '',
		report_type: params.get('report_type') ?? 'all'
	};
	let data;
	try {
		data = await loadAttendancePage(context.supabase, context.university.id, filters);
	} catch (cause) {
		error(503, cause instanceof Error ? cause.message : 'Unable to export attendance report.');
	}
	const csv = toCsv(
		['report_type', 'entity_id', 'entity_label', 'lecture_count', 'present_count', 'absent_count', 'late_count', 'on_leave_count'],
		data.reportRows.map((row) => [
			row.report_type,
			row.entity_id,
			row.entity_label,
			row.lecture_count,
			row.present_count,
			row.absent_count,
			row.late_count,
			row.on_leave_count
		])
	);
	return new Response(csv, {
		headers: {
			'content-type': 'text/csv; charset=utf-8',
			'content-disposition': `attachment; filename="attendance-${filters.from}-to-${filters.to}.csv"`,
			'cache-control': 'private, no-store'
		}
	});
};
