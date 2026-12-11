import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { loadPortalContext } from '../../../../lib/server/admin';
import { loadWarningsList } from '../../../../lib/server/warnings';
import { generateWarningsTablePdf } from '../../../../lib/server/warnings-pdf';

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

	const pdf = await generateWarningsTablePdf(rows, 'Warnings Register');
	const fileName = `warnings-register-${new Date().toISOString().slice(0, 10)}.pdf`;
	return new Response(new Uint8Array(pdf), {
		headers: {
			'content-type': 'application/pdf',
			'content-disposition': `attachment; filename="${fileName}"`,
			'cache-control': 'private, no-store'
		}
	});
};
