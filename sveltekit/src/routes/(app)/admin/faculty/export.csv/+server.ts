import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireSuperAdmin } from '../../../../../lib/server/admin';
import { loadFacultyPage } from '../../../../../lib/server/faculty';
import { csvEscape } from '../../../../../lib/server/module-utils';

export const GET: RequestHandler = async (event) => {
	const context = await requireSuperAdmin(event);
	const filters = {
		q: event.url.searchParams.get('q') ?? '',
		college_id: event.url.searchParams.get('college_id') ?? '',
		status: event.url.searchParams.get('status') ?? 'all',
		designation_id: event.url.searchParams.get('designation_id') ?? '',
		employment_type_id: event.url.searchParams.get('employment_type_id') ?? '',
		page: 1
	};

	try {
		const first = await loadFacultyPage(context.supabase, context.university.id, { ...filters, page: 1 });
		const rows = [...first.rows];
		for (let page = 2; page <= first.totalPages; page += 1) {
			const next = await loadFacultyPage(context.supabase, context.university.id, { ...filters, page });
			rows.push(...next.rows);
		}
		const header = ['Employee code', 'Full name', 'Official email', 'College', 'Department', 'Designation', 'Employment type', 'Status', 'Joining date'];
		const lines = [header.join(',')];
		for (const row of rows) {
			lines.push([
				row.employee_code ?? '',
				row.full_name ?? row.first_name ?? '',
				row.official_email ?? row.personal_email ?? '',
				row.college_name ?? '',
				row.department_name ?? '',
				row.designation_name ?? '',
				row.employment_type_name ?? '',
				row.employment_status ?? '',
				row.joining_date ?? ''
			].map(csvEscape).join(','));
		}
		return new Response(lines.join('\n'), {
			headers: {
				'content-type': 'text/csv; charset=utf-8',
				'content-disposition': `attachment; filename="faculty-${new Date().toISOString().slice(0, 10)}.csv"`
			}
		});
	} catch (cause) {
		error(503, cause instanceof Error ? cause.message : 'Unable to export faculty.');
	}
};
