import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireSuperAdmin } from '../../../../../lib/server/admin';
import { parseCollegeListFilters } from '../../../../../lib/server/college-management';

function csvCell(value: string | null | undefined) {
	let safe = value ?? '';
	if (/^[\t\r\n ]*[=+\-@]/.test(safe)) safe = `'${safe}`;
	return `"${safe.replaceAll('"', '""')}"`;
}

export const GET: RequestHandler = async (event) => {
	const context = await requireSuperAdmin(event);
	let filters;
	try {
		filters = parseCollegeListFilters(event.url.searchParams);
	} catch {
		error(400, 'Invalid college export filters.');
	}

	const rows: Array<{
		college_name: string;
		college_code: string;
		short_name: string | null;
		city: string | null;
		official_email: string | null;
		principal_user_id: string | null;
		is_active: boolean;
		created_at: string;
	}> = [];
	const batchSize = 1000;
	for (let from = 0; ; from += batchSize) {
		let query = context.supabase
			.from('colleges')
			.select('college_name, college_code, short_name, city, official_email, principal_user_id, is_active, created_at')
			.eq('university_id', context.university.id);
		if (filters.status !== 'all') query = query.eq('is_active', filters.status === 'active');
		if (filters.city) query = query.ilike('city', filters.city);
		if (filters.q) query = query.or(`college_name.ilike.%${filters.q}%,college_code.ilike.%${filters.q}%`);
		const column: 'college_code' | 'created_at' | 'college_name' = filters.sort === 'code' ? 'college_code' : filters.sort === 'created' ? 'created_at' : 'college_name';
		const result = await query
			.order(column, { ascending: filters.direction === 'asc' })
			.order('college_code', { ascending: true })
			.range(from, from + batchSize - 1);
		if (result.error) error(503, `Unable to export colleges: ${result.error.message}`);
		rows.push(...result.data);
		if (result.data.length < batchSize) break;
	}
	const principalIds = [...new Set(rows.flatMap((row) => row.principal_user_id ? [row.principal_user_id] : []))];
	const principalNames = new Map<string, string>();
	for (let offset = 0; offset < principalIds.length; offset += 500) {
		const result = await context.supabase
			.from('profiles')
			.select('id, full_name')
			.in('id', principalIds.slice(offset, offset + 500));
		if (result.error) error(503, `Unable to load Principal names for export: ${result.error.message}`);
		for (const profile of result.data) principalNames.set(profile.id, profile.full_name);
	}

	const lines = [
		['College Name', 'College Code', 'Short Name', 'City', 'Contact Email', 'Principal', 'Status', 'Created At'].map(csvCell).join(','),
		...rows.map((row) => [
			row.college_name,
			row.college_code,
			row.short_name,
			row.city,
			row.official_email,
			row.principal_user_id ? principalNames.get(row.principal_user_id) ?? 'Principal (profile unavailable)' : 'Not assigned',
			row.is_active ? 'Active' : 'Inactive',
			row.created_at
		].map((value) => csvCell(value)).join(','))
	];
	return new Response(`\uFEFF${lines.join('\r\n')}`, {
		headers: {
			'content-type': 'text/csv; charset=utf-8',
			'content-disposition': 'attachment; filename="colleges.csv"',
			'cache-control': 'private, no-store'
		}
	});
};
