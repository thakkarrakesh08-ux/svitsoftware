import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { z } from 'zod';
import { requireSuperAdmin } from '../../../../lib/server/admin';
import { setCollegeActiveAction } from '../../../../lib/server/college-actions';
import {
	parseCollegeListFilters,
	signedLogoUrl
} from '../../../../lib/server/college-management';

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const context = await requireSuperAdmin(event);
	let filters;
	try {
		filters = parseCollegeListFilters(event.url.searchParams);
	} catch {
		error(400, 'Invalid college search or pagination parameters.');
	}

	const pageSize = 20;
	const query = (from: number, to: number) => {
		let request = context.supabase
			.from('colleges')
			.select(
				'id, college_name, college_code, short_name, city, official_email, principal_user_id, is_active, created_at, updated_at, primary_theme_color, secondary_theme_color, logo_path',
				{ count: 'exact' }
			)
			.eq('university_id', context.university.id);
		if (filters.status !== 'all') request = request.eq('is_active', filters.status === 'active');
		if (filters.city) request = request.ilike('city', filters.city);
		if (filters.q) {
			request = request.or(
				`college_name.ilike.%${filters.q}%,college_code.ilike.%${filters.q}%`
			);
		}
		const column = filters.sort === 'code'
			? 'college_code'
			: filters.sort === 'created'
				? 'created_at'
				: 'college_name';
		return request
			.order(column, { ascending: filters.direction === 'asc' })
			.order('id', { ascending: true })
			.range(from, to);
	};

	const countQuery = (active: boolean | null) => {
		let request = context.supabase
			.from('colleges')
			.select('id', { count: 'exact', head: true })
			.eq('university_id', context.university.id);
		if (active !== null) request = request.eq('is_active', active);
		return request;
	};

	const requestedPage = filters.page;
	const [initialRows, totalResult, activeResult, inactiveResult] = await Promise.all([
		query((requestedPage - 1) * pageSize, requestedPage * pageSize - 1),
		countQuery(null),
		countQuery(true),
		countQuery(false)
	]);
	if (initialRows.error) error(503, `Unable to load colleges: ${initialRows.error.message}`);
	if (totalResult.error) error(503, `Unable to count colleges: ${totalResult.error.message}`);
	if (activeResult.error) error(503, `Unable to count active colleges: ${activeResult.error.message}`);
	if (inactiveResult.error) error(503, `Unable to count inactive colleges: ${inactiveResult.error.message}`);

	const totalRows = initialRows.count ?? 0;
	const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
	const currentPage = Math.min(requestedPage, totalPages);
	const rowsResult = currentPage === requestedPage
		? initialRows
		: await query((currentPage - 1) * pageSize, currentPage * pageSize - 1);
	if (rowsResult.error) error(503, `Unable to load colleges: ${rowsResult.error.message}`);

	const collegeIds = rowsResult.data.map((college) => college.id);
	const [principalRolesResult, logoUrls] = await Promise.all([
		collegeIds.length
			? context.supabase
				.from('user_roles')
				.select('user_id, college_id')
				.eq('university_id', context.university.id)
				.eq('role', 'principal')
				.eq('is_active', true)
				.in('college_id', collegeIds)
			: Promise.resolve({ data: [], error: null }),
		Promise.all(rowsResult.data.map((college) => signedLogoUrl(context.supabase, college.logo_path)))
	]);
	if (principalRolesResult.error) error(503, `Unable to load Principal assignments: ${principalRolesResult.error.message}`);
	const principalIds = [...new Set((principalRolesResult.data ?? []).map((role) => role.user_id))];
	const principalsResult = principalIds.length
		? await context.supabase
			.from('profiles')
			.select('id, full_name')
			.eq('is_active', true)
			.in('id', principalIds)
		: { data: [], error: null };
	if (principalsResult.error) error(503, `Unable to load Principal profiles: ${principalsResult.error.message}`);
	const principalNames = new Map((principalsResult.data ?? []).map((profile) => [profile.id, profile.full_name]));

	return {
		colleges: rowsResult.data.map((college, index) => ({
			...college,
			logoUrl: logoUrls[index],
			principalName: college.principal_user_id
				? principalNames.get(college.principal_user_id) ?? null
				: null
		})),
		university: context.university,
		filters,
		currentPage,
		pageSize,
		totalRows,
		totalPages,
		counts: {
			total: totalResult.count ?? 0,
			active: activeResult.count ?? 0,
			inactive: inactiveResult.count ?? 0
		}
	};
};

export const actions: Actions = {
	setActive: setCollegeActiveAction
};
