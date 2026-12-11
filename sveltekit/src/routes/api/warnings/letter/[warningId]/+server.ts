import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { loadPortalContext } from '../../../../../lib/server/admin';
import { buildWarningLetterPdf } from '../../../../../lib/server/warnings-pdf';

const querySchema = z.object({
	recipient_id: z.string().uuid().optional()
});

export const GET: RequestHandler = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await loadPortalContext(event);
	const warningId = event.params.warningId;

	const { data: canRead, error: rpcError } = await context.supabase.rpc('warning_can_read', {
		p_warning_id: warningId
	});
	if (rpcError || !canRead) {
		error(404, 'Warning not found or not accessible.');
	}

	const { data: warning, error: wErr } = await context.supabase
		.from('warnings')
		.select('*')
		.eq('id', warningId)
		.maybeSingle();
	if (wErr || !warning) {
		error(404, 'Warning not found.');
	}

	const { data: recipient } = await context.supabase
		.from('warning_recipients')
		.select('recipient_name, recipient_code, recipient_profile_id, college_id, department_id')
		.eq('warning_id', warningId)
		.maybeSingle();

	let recipientName = warning.subject_name;
	let recipientCode = warning.subject_code;
	let collegeId = warning.college_id;
	let departmentId = warning.department_id;
	if (recipient) {
		recipientName = recipient.recipient_name;
		recipientCode = recipient.recipient_code;
		collegeId = recipient.college_id ?? warning.college_id;
		departmentId = recipient.department_id ?? warning.department_id;
	}

	const [collegeResult, departmentResult] = await Promise.all([
		collegeId ? context.supabase.from('colleges').select('college_name, address_line_1, address_line_2, city, state, pin_code, logo_path').eq('id', collegeId).maybeSingle() : Promise.resolve({ data: null, error: null }),
		departmentId ? context.supabase.from('departments').select('department_name').eq('id', departmentId).maybeSingle() : Promise.resolve({ data: null, error: null })
	]);

	const college = collegeResult.data;
	const department = departmentResult.data;

	const pdfBuffer = await buildWarningLetterPdf(
		{
			warning,
			recipientName,
			recipientCode,
			collegeName: college?.college_name ?? null,
			collegeAddress: college ? [college.address_line_1, college.address_line_2, college.city, college.state, college.pin_code].filter(Boolean).join(', ') || null : null,
			departmentName: department?.department_name ?? null,
			universityName: context.university.name,
			issuerName: warning.issuer_name ?? null,
			issuerDesignation: warning.issuer_designation ?? null,
			logoPath: college?.logo_path ?? null,
			language: warning.language
		},
		context.supabase
	);

	const fileName = `warning-${warning.warning_number ?? warningId}.pdf`;
	return new Response(new Uint8Array(pdfBuffer), {
		headers: {
			'content-type': 'application/pdf',
			'content-disposition': `attachment; filename="${fileName}"`,
			'cache-control': 'private, no-store'
		}
	});
};
