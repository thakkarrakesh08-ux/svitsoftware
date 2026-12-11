import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { loadPortalContext } from '../../../../lib/server/admin';
import { loadWarningsList, warningsToCsv, type WarningRow } from '../../../../lib/server/warnings';

export const GET: RequestHandler = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await loadPortalContext(event);
	const { rows } = await loadWarningsList(context, {
		status: event.url.searchParams.get('status') ?? 'all',
		q: event.url.searchParams.get('q') ?? '',
		recipientType: event.url.searchParams.get('recipientType') ?? 'all',
		category: event.url.searchParams.get('category') ?? '',
		severity: event.url.searchParams.get('severity') ?? '',
		departmentId: event.url.searchParams.get('departmentId') ?? '',
		collegeId: event.url.searchParams.get('collegeId') ?? '',
		from: event.url.searchParams.get('from') ?? '',
		to: event.url.searchParams.get('to') ?? '',
		page: 1,
		pageSize: 10000
	});

	const columns: Array<{ key: keyof WarningRow; label: string }> = [
		{ key: 'warning_number', label: 'Warning Number' },
		{ key: 'subject_type', label: 'Recipient Type' },
		{ key: 'subject_name', label: 'Recipient' },
		{ key: 'category', label: 'Category' },
		{ key: 'severity', label: 'Severity' },
		{ key: 'status', label: 'Status' },
		{ key: 'issued_at', label: 'Issued At' },
		{ key: 'respond_by', label: 'Respond By' },
		{ key: 'reason', label: 'Reason' }
	];

	const csv = warningsToCsv(rows, columns);
	const fileName = `warnings-export-${new Date().toISOString().slice(0, 10)}.csv`;
	return new Response(csv, {
		headers: {
			'content-type': 'text/csv; charset=utf-8',
			'content-disposition': `attachment; filename="${fileName}"`,
			'cache-control': 'private, no-store'
		}
	});
};
