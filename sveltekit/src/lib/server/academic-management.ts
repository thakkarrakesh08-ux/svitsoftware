import { error } from '@sveltejs/kit';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AcademicEntity, MasterOptionCategory } from '#lib/academic';
import { ACADEMIC_ENTITY_META } from '#lib/academic';
import type { AcademicListFilters } from './academic-schemas';

export type OptionRow = { id: string; label: string; code?: string | null; is_active?: boolean };
export type CollegeOption = { id: string; label: string; code: string; is_active: boolean };
export type MasterOption = { category: MasterOptionCategory; code: string; label: string; sort_order: number };

export type FormOptions = {
	colleges: CollegeOption[];
	departments: OptionRow[];
	programmes: OptionRow[];
	branches: OptionRow[];
	semesters: OptionRow[];
	academicYears: OptionRow[];
	subjects: OptionRow[];
	hodUsers: OptionRow[];
	masterOptions: MasterOption[];
};

export type AcademicListRow = {
	id: string;
	title: string;
	subtitle: string | null;
	cells: string[];
	isActive: boolean;
	editHref: string;
};

export type AcademicListData = {
	entity: AcademicEntity;
	title: string;
	singular: string;
	description: string;
	route: string;
	columns: string[];
	rows: AcademicListRow[];
	filters: AcademicListFilters;
	colleges: CollegeOption[];
	counts: { total: number; active: number; inactive: number };
	page: number;
	pageSize: number;
	totalRows: number;
	totalPages: number;
};

const DEFAULT_PAGE_SIZE = 20;

const listColumns: Record<AcademicEntity, string[]> = {
	departments: ['Code', 'Department', 'College', 'HOD', 'Email', 'Status'],
	programmes: ['Code', 'Programme', 'College', 'Type', 'Level', 'Semesters', 'Status'],
	branches: ['Code', 'Branch', 'College', 'Department', 'Programme', 'Intake', 'Semesters', 'Status'],
	semesters: ['Branch', 'Semester', 'Name', 'Level', 'Status'],
	divisions: ['Code', 'Division', 'Branch', 'Semester', 'Academic year', 'Capacity', 'Status'],
	subjects: ['Code', 'Subject', 'Department', 'Type', 'Credits', 'Hours', 'Status'],
	branch_subjects: ['Branch', 'Semester', 'Subject', 'Type', 'Elective', 'Effective period', 'Status']
};

function unique(values: Array<string | null | undefined>) {
	return [...new Set(values.filter((value): value is string => Boolean(value)))];
}

async function lookupRows(
	supabase: SupabaseClient,
	table: string,
	columns: string,
	ids: string[]
) {
	if (!ids.length) return [];
	const result = await supabase.from(table).select(columns).in('id', ids);
	if (result.error) error(503, `Unable to load ${table}: ${result.error.message}`);
	return result.data as unknown as Record<string, unknown>[];
}

export async function listColleges(supabase: SupabaseClient, universityId: string): Promise<CollegeOption[]> {
	const result = await supabase
		.from('colleges')
		.select('id, college_name, college_code, is_active')
		.eq('university_id', universityId)
		.order('college_name', { ascending: true });
	if (result.error) error(503, `Unable to load colleges: ${result.error.message}`);
	return (result.data ?? []).map((college) => ({
		id: String(college.id),
		label: String(college.college_name),
		code: String(college.college_code),
		is_active: Boolean(college.is_active)
	}));
}

export async function loadMasterOptions(
	supabase: SupabaseClient,
	universityId: string
): Promise<MasterOption[]> {
	const result = await supabase
		.from('academic_master_options')
		.select('category, code, label, sort_order, university_id, is_active')
		.eq('is_active', true)
		.or(`university_id.is.null,university_id.eq.${universityId}`)
		.order('category')
		.order('sort_order')
		.order('label');
	if (result.error) error(503, `Unable to load master options: ${result.error.message}`);
	return (result.data ?? []).map((option) => ({
		category: option.category as MasterOptionCategory,
		code: String(option.code),
		label: String(option.label),
		sort_order: Number(option.sort_order)
	}));
}

export async function getAcademicRecord(
	supabase: SupabaseClient,
	universityId: string,
	entity: AcademicEntity,
	id: string
) {
	const result = await supabase
		.from(ACADEMIC_ENTITY_META[entity].table)
		.select('*')
		.eq('id', id)
		.eq('university_id', universityId)
		.maybeSingle();
	if (result.error) error(503, `Unable to load ${ACADEMIC_ENTITY_META[entity].singular.toLowerCase()}: ${result.error.message}`);
	if (!result.data) error(404, `${ACADEMIC_ENTITY_META[entity].singular} not found in this university.`);
	return result.data as Record<string, unknown>;
}

export async function loadHodUsers(
	supabase: SupabaseClient,
	universityId: string,
	collegeId?: string | null,
	departmentId?: string | null
): Promise<OptionRow[]> {
	if (!collegeId || !departmentId) return [];
	const rolesResult = await supabase
		.from('user_roles')
		.select('user_id')
		.eq('university_id', universityId)
		.eq('college_id', collegeId)
		.eq('department_id', departmentId)
		.eq('role', 'hod')
		.eq('is_active', true);
	if (rolesResult.error) error(503, `Unable to load HOD memberships: ${rolesResult.error.message}`);
	const ids = unique((rolesResult.data ?? []).map((role) => String(role.user_id)));
	if (!ids.length) return [];
	const profilesResult = await supabase
		.from('profiles')
		.select('id, full_name, email, is_active')
		.eq('is_active', true)
		.in('id', ids)
		.order('full_name');
	if (profilesResult.error) error(503, `Unable to load HOD profiles: ${profilesResult.error.message}`);
	return (profilesResult.data ?? []).map((profile) => ({
		id: String(profile.id),
		label: String(profile.full_name),
		code: typeof profile.email === 'string' ? profile.email : null,
		is_active: true
	}));
}

export async function getAcademicOptions(
	supabase: SupabaseClient,
	universityId: string,
	type: string,
	params: Record<string, string | null | undefined>
): Promise<OptionRow[]> {
	const collegeId = params.college_id ?? null;
	const departmentId = params.department_id ?? null;
	const branchId = params.branch_id ?? null;
	const semesterId = params.semester_id ?? null;

	const requireCollege = async () => {
		if (!collegeId) return false;
		const result = await supabase
			.from('colleges')
			.select('id')
			.eq('id', collegeId)
			.eq('university_id', universityId)
			.maybeSingle();
		if (result.error) error(503, `Unable to verify college: ${result.error.message}`);
		return Boolean(result.data);
	};

	if (type === 'colleges') {
		return (await listColleges(supabase, universityId)).map((college) => ({
			id: college.id,
			label: college.label,
			code: college.code,
			is_active: college.is_active
		}));
	}

	if (type === 'master_options') {
		const category = params.category as MasterOptionCategory | null;
		const options = await loadMasterOptions(supabase, universityId);
		return options
			.filter((option) => !category || option.category === category)
			.map((option) => ({ id: option.code, label: option.label, code: option.code }));
	}

	if (type === 'hod_users') {
		return loadHodUsers(supabase, universityId, collegeId, departmentId);
	}

	if (!(await requireCollege())) return [];

	if (type === 'departments') {
		const result = await supabase
			.from('departments')
			.select('id, department_code, department_name, is_active')
			.eq('university_id', universityId)
			.eq('college_id', collegeId)
			.order('department_name');
		if (result.error) error(503, `Unable to load departments: ${result.error.message}`);
		return (result.data ?? []).map((row) => ({
			id: String(row.id),
			label: String(row.department_name),
			code: String(row.department_code),
			is_active: Boolean(row.is_active)
		}));
	}

	if (type === 'programmes') {
		const result = await supabase
			.from('programmes')
			.select('id, programme_code, programme_name, is_active')
			.eq('university_id', universityId)
			.eq('college_id', collegeId)
			.order('programme_name');
		if (result.error) error(503, `Unable to load programmes: ${result.error.message}`);
		return (result.data ?? []).map((row) => ({
			id: String(row.id),
			label: String(row.programme_name),
			code: String(row.programme_code),
			is_active: Boolean(row.is_active)
		}));
	}

	if (type === 'branches') {
		let query = supabase
			.from('branches')
			.select('id, branch_code, branch_name, department_id, is_active')
			.eq('university_id', universityId)
			.eq('college_id', collegeId)
			.order('branch_name');
		if (departmentId) query = query.eq('department_id', departmentId);
		const result = await query;
		if (result.error) error(503, `Unable to load branches: ${result.error.message}`);
		return (result.data ?? []).map((row) => ({
			id: String(row.id),
			label: String(row.branch_name),
			code: String(row.branch_code),
			is_active: Boolean(row.is_active)
		}));
	}

	if (type === 'semesters') {
		if (!branchId) return [];
		const branchResult = await supabase
			.from('branches')
			.select('id')
			.eq('id', branchId)
			.eq('university_id', universityId)
			.eq('college_id', collegeId)
			.maybeSingle();
		if (branchResult.error) error(503, `Unable to verify branch: ${branchResult.error.message}`);
		if (!branchResult.data) return [];
		const result = await supabase
			.from('semesters')
			.select('id, semester_number, semester_name, is_active')
			.eq('university_id', universityId)
			.eq('branch_id', branchId)
			.order('semester_number');
		if (result.error) error(503, `Unable to load semesters: ${result.error.message}`);
		return (result.data ?? []).map((row) => ({
			id: String(row.id),
			label: String(row.semester_name),
			code: String(row.semester_number),
			is_active: Boolean(row.is_active)
		}));
	}

	if (type === 'academic_years') {
		const result = await supabase
			.from('academic_years')
			.select('id, year_name, start_date, end_date, is_active')
			.eq('university_id', universityId)
			.eq('college_id', collegeId)
			.order('start_date', { ascending: false });
		if (result.error) error(503, `Unable to load academic years: ${result.error.message}`);
		return (result.data ?? []).map((row) => ({
			id: String(row.id),
			label: String(row.year_name),
			code: `${row.start_date} to ${row.end_date}`,
			is_active: Boolean(row.is_active)
		}));
	}

	if (type === 'divisions') {
		if (!semesterId) return [];
		let query = supabase
			.from('divisions')
			.select('id, division_code, division_name, semester_id, academic_year_id, is_active')
			.eq('university_id', universityId)
			.eq('college_id', collegeId)
			.eq('semester_id', semesterId)
			.order('division_name');
		if (params.academic_year_id) query = query.eq('academic_year_id', params.academic_year_id);
		const result = await query;
		if (result.error) error(503, `Unable to load divisions: ${result.error.message}`);
		return (result.data ?? []).map((row) => ({
			id: String(row.id),
			label: String(row.division_name),
			code: String(row.division_code),
			is_active: Boolean(row.is_active)
		}));
	}

	if (type === 'subjects') {
		let query = supabase
			.from('subjects')
			.select('id, subject_code, subject_name, department_id, is_active')
			.eq('university_id', universityId)
			.eq('college_id', collegeId)
			.order('subject_name');
		if (departmentId) query = query.eq('department_id', departmentId);
		if (branchId) {
			const branchResult = await supabase
				.from('branches')
				.select('department_id')
				.eq('id', branchId)
				.eq('university_id', universityId)
				.eq('college_id', collegeId)
				.maybeSingle();
			if (branchResult.error) error(503, `Unable to verify branch: ${branchResult.error.message}`);
			if (!branchResult.data) return [];
			query = query.eq('department_id', branchResult.data.department_id);
		}
		const result = await query;
		if (result.error) error(503, `Unable to load subjects: ${result.error.message}`);
		return (result.data ?? []).map((row) => ({
			id: String(row.id),
			label: String(row.subject_name),
			code: String(row.subject_code),
			is_active: Boolean(row.is_active)
		}));
	}

	return [];
}

export async function loadFormOptions(
	supabase: SupabaseClient,
	universityId: string,
	record?: Record<string, unknown> | null
): Promise<FormOptions> {
	const colleges = await listColleges(supabase, universityId);
	const masterOptions = await loadMasterOptions(supabase, universityId);
	const collegeId = typeof record?.college_id === 'string' ? record.college_id : null;
	const departmentId = typeof record?.department_id === 'string' ? record.department_id : null;
	const branchId = typeof record?.branch_id === 'string' ? record.branch_id : null;
	const [departments, programmes, branches, semesters, academicYears, subjects, hodUsers] = await Promise.all([
		collegeId
			? getAcademicOptions(supabase, universityId, 'departments', { college_id: collegeId })
			: Promise.resolve([]),
		collegeId
			? getAcademicOptions(supabase, universityId, 'programmes', { college_id: collegeId })
			: Promise.resolve([]),
		collegeId
			? getAcademicOptions(supabase, universityId, 'branches', { college_id: collegeId })
			: Promise.resolve([]),
		collegeId && branchId
			? getAcademicOptions(supabase, universityId, 'semesters', { college_id: collegeId, branch_id: branchId })
			: Promise.resolve([]),
		collegeId
			? getAcademicOptions(supabase, universityId, 'academic_years', { college_id: collegeId })
			: Promise.resolve([]),
		collegeId
			? getAcademicOptions(supabase, universityId, 'subjects', { college_id: collegeId })
			: Promise.resolve([]),
		collegeId && departmentId
			? loadHodUsers(supabase, universityId, collegeId, departmentId)
			: Promise.resolve([])
	]);
	return {
		colleges,
		departments,
		programmes,
		branches,
		semesters,
		academicYears,
		subjects,
		hodUsers,
		masterOptions
	};
}

async function countRows(
	supabase: SupabaseClient,
	entity: AcademicEntity,
	universityId: string,
	active: boolean | null,
	collegeId: string
) {
	let query = supabase
		.from(ACADEMIC_ENTITY_META[entity].table)
		.select('id', { count: 'exact', head: true })
		.eq('university_id', universityId);
	if (active !== null) query = query.eq('is_active', active);
	if (collegeId) query = query.eq('college_id', collegeId);
	const result = await query;
	if (result.error) error(503, `Unable to count ${ACADEMIC_ENTITY_META[entity].title.toLowerCase()}: ${result.error.message}`);
	return result.count ?? 0;
}

export async function listAcademicRecords(
	supabase: SupabaseClient,
	universityId: string,
	entity: AcademicEntity,
	filters: AcademicListFilters,
	options?: { pageSize?: number }
): Promise<AcademicListData> {
	const meta = ACADEMIC_ENTITY_META[entity];
	const pageSize = Math.min(Math.max(options?.pageSize ?? DEFAULT_PAGE_SIZE, 1), 10000);
	const colleges = await listColleges(supabase, universityId);

	let query = supabase
		.from(meta.table)
		.select('*', { count: 'exact' })
		.eq('university_id', universityId);
	if (filters.status !== 'all') query = query.eq('is_active', filters.status === 'active');
	if (filters.college_id) query = query.eq('college_id', filters.college_id);
	if (filters.q && entity !== 'branch_subjects') {
		query = query.or(`${meta.codeField}.ilike.%${filters.q}%,${meta.nameField}.ilike.%${filters.q}%`);
	}
	const requestedPage = filters.page;
	const orderColumn =
		entity === 'semesters' ? 'semester_number' : entity === 'subjects' ? 'subject_name' : 'created_at';
	const orderAscending = entity === 'semesters' || entity === 'subjects';
	const rowsResult = await query
		.order(orderColumn, { ascending: orderAscending })
		.order('id', { ascending: true })
		.range((requestedPage - 1) * pageSize, requestedPage * pageSize - 1);
	if (rowsResult.error) error(503, `Unable to load ${meta.title.toLowerCase()}: ${rowsResult.error.message}`);

	const totalRows = rowsResult.count ?? 0;
	const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
	const currentPage = Math.min(requestedPage, totalPages);
	const rows = currentPage === requestedPage
		? (rowsResult.data ?? [])
		: (await (async () => {
			let retry = supabase
				.from(meta.table)
				.select('*')
				.eq('university_id', universityId);
			if (filters.status !== 'all') retry = retry.eq('is_active', filters.status === 'active');
			if (filters.college_id) retry = retry.eq('college_id', filters.college_id);
			if (filters.q && entity !== 'branch_subjects') {
				retry = retry.or(`${meta.codeField}.ilike.%${filters.q}%,${meta.nameField}.ilike.%${filters.q}%`);
			}
			const result = await retry
				.order(orderColumn, { ascending: orderAscending })
				.order('id', { ascending: true })
				.range((currentPage - 1) * pageSize, currentPage * pageSize - 1);
			if (result.error) error(503, `Unable to load ${meta.title.toLowerCase()}: ${result.error.message}`);
			return result.data ?? [];
		})());

	const [total, active, inactive] = await Promise.all([
		countRows(supabase, entity, universityId, null, filters.college_id),
		countRows(supabase, entity, universityId, true, filters.college_id),
		countRows(supabase, entity, universityId, false, filters.college_id)
	]);

	const collegeIds = unique(rows.map((row) => row.college_id as string | undefined));
	const departmentIds = unique(rows.map((row) => row.department_id as string | undefined));
	const programmeIds = unique(rows.map((row) => row.programme_id as string | undefined));
	const branchIds = unique(rows.map((row) => row.branch_id as string | undefined));
	const semesterIds = unique(rows.map((row) => row.semester_id as string | undefined));
	const academicYearIds = unique(rows.map((row) => row.academic_year_id as string | undefined));
	const subjectIds = unique(rows.map((row) => row.subject_id as string | undefined));
	const hodIds = unique(rows.map((row) => row.hod_user_id as string | undefined));

	const [collegeRows, departmentRows, programmeRows, branchRows, semesterRows, academicYearRows, subjectRows, hodRows] =
		await Promise.all([
			lookupRows(supabase, 'colleges', 'id, college_name, college_code', collegeIds),
			lookupRows(supabase, 'departments', 'id, department_name, department_code', departmentIds),
			lookupRows(supabase, 'programmes', 'id, programme_name, programme_code', programmeIds),
			lookupRows(supabase, 'branches', 'id, branch_name, branch_code', branchIds),
			lookupRows(supabase, 'semesters', 'id, semester_name, semester_number', semesterIds),
			lookupRows(supabase, 'academic_years', 'id, year_name', academicYearIds),
			lookupRows(supabase, 'subjects', 'id, subject_name, subject_code', subjectIds),
			lookupRows(supabase, 'profiles', 'id, full_name', hodIds)
		]);

	const collegeMap = new Map(collegeRows.map((row) => [String(row.id), `${row.college_name}`]));
	const departmentMap = new Map(departmentRows.map((row) => [String(row.id), `${row.department_name}`]));
	const programmeMap = new Map(programmeRows.map((row) => [String(row.id), `${row.programme_name}`]));
	const branchMap = new Map(branchRows.map((row) => [String(row.id), `${row.branch_name}`]));
	const semesterMap = new Map(
		semesterRows.map((row) => [String(row.id), `${row.semester_name} (${row.semester_number})`])
	);
	const academicYearMap = new Map(academicYearRows.map((row) => [String(row.id), `${row.year_name}`]));
	const subjectMap = new Map(
		subjectRows.map((row) => [String(row.id), `${row.subject_name} (${row.subject_code})`])
	);
	const hodMap = new Map(hodRows.map((row) => [String(row.id), `${row.full_name}`]));

	const displayRows: AcademicListRow[] = rows.map((row) => {
		const id = String(row.id);
		const isActive = Boolean(row.is_active);
		let title = '';
		let subtitle: string | null = null;
		let cells: string[] = [];
		switch (entity) {
			case 'departments':
				title = String(row.department_name);
				subtitle = String(row.department_code);
				cells = [
					String(row.department_code),
					String(row.department_name),
					collegeMap.get(String(row.college_id)) ?? 'Unknown college',
					row.hod_user_id ? hodMap.get(String(row.hod_user_id)) ?? 'HOD profile unavailable' : 'Not assigned',
					row.department_email ? String(row.department_email) : '—',
					isActive ? 'Active' : 'Inactive'
				];
				break;
			case 'programmes':
				title = String(row.programme_name);
				subtitle = String(row.programme_code);
				cells = [
					String(row.programme_code),
					String(row.programme_name),
					collegeMap.get(String(row.college_id)) ?? 'Unknown college',
					String(row.programme_type),
					String(row.qualification_level),
					String(row.total_semesters),
					isActive ? 'Active' : 'Inactive'
				];
				break;
			case 'branches':
				title = String(row.branch_name);
				subtitle = String(row.branch_code);
				cells = [
					String(row.branch_code),
					String(row.branch_name),
					collegeMap.get(String(row.college_id)) ?? 'Unknown college',
					departmentMap.get(String(row.department_id)) ?? 'Unknown department',
					programmeMap.get(String(row.programme_id)) ?? 'Unknown programme',
					String(row.total_intake),
					String(row.total_semesters),
					isActive ? 'Active' : 'Inactive'
				];
				break;
			case 'semesters':
				title = String(row.semester_name);
				subtitle = `Semester ${row.semester_number}`;
				cells = [
					branchMap.get(String(row.branch_id)) ?? 'Unknown branch',
					String(row.semester_number),
					String(row.semester_name),
					row.academic_level ? String(row.academic_level) : '—',
					isActive ? 'Active' : 'Inactive'
				];
				break;
			case 'divisions':
				title = String(row.division_name);
				subtitle = String(row.division_code);
				cells = [
					String(row.division_code),
					String(row.division_name),
					branchMap.get(String(row.branch_id)) ?? 'Unknown branch',
					semesterMap.get(String(row.semester_id)) ?? 'Unknown semester',
					academicYearMap.get(String(row.academic_year_id)) ?? 'Unknown year',
					String(row.capacity),
					isActive ? 'Active' : 'Inactive'
				];
				break;
			case 'subjects':
				title = String(row.subject_name);
				subtitle = String(row.subject_code);
				cells = [
					String(row.subject_code),
					String(row.subject_name),
					departmentMap.get(String(row.department_id)) ?? 'Unknown department',
					String(row.subject_type),
					String(row.credits),
					String(row.total_hours),
					isActive ? 'Active' : 'Inactive'
				];
				break;
			case 'branch_subjects':
				title = subjectMap.get(String(row.subject_id)) ?? 'Unknown subject';
				subtitle = `${branchMap.get(String(row.branch_id)) ?? 'Unknown branch'} · ${semesterMap.get(String(row.semester_id)) ?? 'Unknown semester'}`;
				cells = [
					branchMap.get(String(row.branch_id)) ?? 'Unknown branch',
					semesterMap.get(String(row.semester_id)) ?? 'Unknown semester',
					subjectMap.get(String(row.subject_id)) ?? 'Unknown subject',
					String(row.subject_type),
					row.is_elective ? String(row.elective_category).replaceAll('_', ' ') : 'Compulsory',
					`${row.effective_from}${row.effective_to ? ` → ${row.effective_to}` : ' → open'}`,
					isActive ? 'Active' : 'Inactive'
				];
				break;
		}
		return {
			id,
			title,
			subtitle,
			cells,
			isActive,
			editHref: `${meta.route}/${id}/edit`
		};
	});

	return {
		entity,
		title: meta.title,
		singular: meta.singular,
		description: meta.description,
		route: meta.route,
		columns: listColumns[entity],
		rows: displayRows,
		filters,
		colleges,
		counts: { total, active, inactive },
		page: currentPage,
		pageSize,
		totalRows,
		totalPages
	};
}

export type AcademicTreeNode = {
	id: string;
	label: string;
	sublabel: string | null;
	isActive: boolean;
	href: string;
	children: AcademicTreeNode[];
};

export async function buildAcademicTree(
	supabase: SupabaseClient,
	universityId: string,
	collegeId: string
): Promise<AcademicTreeNode> {
	const [collegeResult, departmentsResult, programmesResult, branchesResult, semestersResult, divisionsResult, yearsResult, subjectsResult, mappingsResult] =
		await Promise.all([
			supabase.from('colleges').select('id, college_name, college_code, is_active').eq('id', collegeId).eq('university_id', universityId).maybeSingle(),
			supabase.from('departments').select('id, department_name, department_code, is_active').eq('university_id', universityId).eq('college_id', collegeId).order('department_name'),
			supabase.from('programmes').select('id, programme_name, programme_code, is_active').eq('university_id', universityId).eq('college_id', collegeId).order('programme_name'),
			supabase.from('branches').select('id, branch_name, branch_code, department_id, programme_id, is_active').eq('university_id', universityId).eq('college_id', collegeId).order('branch_name'),
			supabase.from('semesters').select('id, semester_name, semester_number, branch_id, is_active').eq('university_id', universityId).eq('college_id', collegeId).order('semester_number'),
			supabase.from('divisions').select('id, division_name, division_code, branch_id, semester_id, academic_year_id, is_active').eq('university_id', universityId).eq('college_id', collegeId).order('division_name'),
			supabase.from('academic_years').select('id, year_name, is_active').eq('university_id', universityId).eq('college_id', collegeId).order('start_date', { ascending: false }),
			supabase.from('subjects').select('id, subject_name, subject_code, department_id, is_active').eq('university_id', universityId).eq('college_id', collegeId).order('subject_name'),
			supabase.from('branch_subjects').select('id, branch_id, semester_id, subject_id, subject_type, is_elective, elective_category, is_active').eq('university_id', universityId).eq('college_id', collegeId).order('created_at')
		]);
	for (const result of [collegeResult, departmentsResult, programmesResult, branchesResult, semestersResult, divisionsResult, yearsResult, subjectsResult, mappingsResult]) {
		if (result.error) error(503, `Unable to build academic structure: ${result.error.message}`);
	}
	if (!collegeResult.data) error(404, 'College not found in this university.');

	const subjectMap = new Map((subjectsResult.data ?? []).map((subject) => [String(subject.id), subject]));
	const yearMap = new Map((yearsResult.data ?? []).map((year) => [String(year.id), year]));
	const semestersByBranch = new Map<string, Record<string, unknown>[]>();
	for (const semester of semestersResult.data ?? []) {
		const key = String(semester.branch_id);
		semestersByBranch.set(key, [...(semestersByBranch.get(key) ?? []), semester]);
	}
	const divisionsByBranch = new Map<string, Record<string, unknown>[]>();
	for (const division of divisionsResult.data ?? []) {
		const key = String(division.branch_id);
		divisionsByBranch.set(key, [...(divisionsByBranch.get(key) ?? []), division]);
	}
	const mappingsBySemester = new Map<string, Record<string, unknown>[]>();
	for (const mapping of mappingsResult.data ?? []) {
		const key = String(mapping.semester_id);
		mappingsBySemester.set(key, [...(mappingsBySemester.get(key) ?? []), mapping]);
	}

	const branches = branchesResult.data ?? [];
	const programmes = programmesResult.data ?? [];

	const departmentNodes: AcademicTreeNode[] = (departmentsResult.data ?? []).map((department) => {
		const departmentId = String(department.id);
		const programmeNodes = programmes.map((programme) => {
			const programmeId = String(programme.id);
			const branchNodes = branches
				.filter((branch) => String(branch.department_id) === departmentId && String(branch.programme_id) === programmeId)
				.map((branch) => {
					const branchId = String(branch.id);
					const branchDivisions = divisionsByBranch.get(branchId) ?? [];
					const yearIds = unique(branchDivisions.map((division) => String(division.academic_year_id)));
					const yearNodes: AcademicTreeNode[] = yearIds.map((yearId) => {
						const year = yearMap.get(yearId);
						const yearDivisions = branchDivisions.filter((division) => String(division.academic_year_id) === yearId);
						const semesterIds = unique(yearDivisions.map((division) => String(division.semester_id)));
						const semesterNodes: AcademicTreeNode[] = semesterIds.map((semesterId) => {
							const semester = (semestersByBranch.get(branchId) ?? []).find((candidate) => String(candidate.id) === semesterId);
							const divisionNodes: AcademicTreeNode[] = yearDivisions
								.filter((division) => String(division.semester_id) === semesterId)
								.map((division) => ({
									id: String(division.id),
									label: String(division.division_name),
									sublabel: String(division.division_code),
									isActive: Boolean(division.is_active),
									href: `/admin/divisions/${division.id}/edit`,
									children: []
								}));
							const subjectNodes: AcademicTreeNode[] = (mappingsBySemester.get(semesterId) ?? [])
								.filter((mapping) => String(mapping.branch_id) === branchId)
								.map((mapping) => {
									const subject = subjectMap.get(String(mapping.subject_id));
									return {
										id: `mapping-${mapping.id}`,
										label: subject ? String(subject.subject_name) : 'Unknown subject',
										sublabel: subject
											? `${subject.subject_code}${mapping.is_elective ? ` · ${String(mapping.elective_category).replaceAll('_', ' ')}` : ''}`
											: null,
										isActive: Boolean(mapping.is_active),
										href: `/admin/subject-mapping/${mapping.id}/edit`,
										children: []
									};
								});
							return {
								id: semesterId,
								label: semester ? String(semester.semester_name) : 'Semester',
								sublabel: semester ? `Semester ${semester.semester_number}` : null,
								isActive: semester ? Boolean(semester.is_active) : false,
								href: semester ? `/admin/semesters/${semesterId}/edit` : '/admin/semesters',
								children: [...divisionNodes, ...subjectNodes]
							};
						});
						const semesterIdsWithNoDivisions = (semestersByBranch.get(branchId) ?? [])
							.map((semester) => String(semester.id))
							.filter((semesterId) => !semesterIds.includes(semesterId));
						for (const semesterId of semesterIdsWithNoDivisions) {
							const semester = (semestersByBranch.get(branchId) ?? []).find((candidate) => String(candidate.id) === semesterId);
							const subjectNodes: AcademicTreeNode[] = (mappingsBySemester.get(semesterId) ?? [])
								.filter((mapping) => String(mapping.branch_id) === branchId)
								.map((mapping) => {
									const subject = subjectMap.get(String(mapping.subject_id));
									return {
										id: `mapping-${mapping.id}`,
										label: subject ? String(subject.subject_name) : 'Unknown subject',
										sublabel: subject ? String(subject.subject_code) : null,
										isActive: Boolean(mapping.is_active),
										href: `/admin/subject-mapping/${mapping.id}/edit`,
										children: []
									};
								});
							if (subjectNodes.length) {
								semesterNodes.push({
									id: semesterId,
									label: semester ? String(semester.semester_name) : 'Semester',
									sublabel: semester ? `Semester ${semester.semester_number}` : null,
									isActive: semester ? Boolean(semester.is_active) : false,
									href: semester ? `/admin/semesters/${semesterId}/edit` : '/admin/semesters',
									children: subjectNodes
								});
							}
						}
						return {
							id: yearId,
							label: year ? String(year.year_name) : 'Academic year',
							sublabel: year ? (year.is_active ? 'Active academic year' : 'Inactive academic year') : null,
							isActive: year ? Boolean(year.is_active) : false,
							href: '/admin/divisions',
							children: semesterNodes
						};
					});
					if (!yearNodes.length) {
						const orphanSemesterNodes: AcademicTreeNode[] = (semestersByBranch.get(branchId) ?? []).map((semester) => ({
							id: String(semester.id),
							label: String(semester.semester_name),
							sublabel: `Semester ${semester.semester_number}`,
							isActive: Boolean(semester.is_active),
							href: `/admin/semesters/${semester.id}/edit`,
							children: (mappingsBySemester.get(String(semester.id)) ?? []).map((mapping) => {
								const subject = subjectMap.get(String(mapping.subject_id));
								return {
									id: `mapping-${mapping.id}`,
									label: subject ? String(subject.subject_name) : 'Unknown subject',
									sublabel: subject ? String(subject.subject_code) : null,
									isActive: Boolean(mapping.is_active),
									href: `/admin/subject-mapping/${mapping.id}/edit`,
									children: []
								};
							})
						}));
						yearNodes.push(...orphanSemesterNodes);
					}
					return {
						id: branchId,
						label: String(branch.branch_name),
						sublabel: String(branch.branch_code),
						isActive: Boolean(branch.is_active),
						href: `/admin/branches/${branchId}/edit`,
						children: yearNodes
					};
				});
			return {
				id: programmeId,
				label: String(programme.programme_name),
				sublabel: String(programme.programme_code),
				isActive: Boolean(programme.is_active),
				href: `/admin/programmes/${programmeId}/edit`,
				children: branchNodes
			};
		});
		return {
			id: departmentId,
			label: String(department.department_name),
			sublabel: String(department.department_code),
			isActive: Boolean(department.is_active),
			href: `/admin/departments/${departmentId}/edit`,
			children: programmeNodes
		};
	});

	return {
		id: String(collegeResult.data.id),
		label: String(collegeResult.data.college_name),
		sublabel: String(collegeResult.data.college_code),
		isActive: Boolean(collegeResult.data.is_active),
		href: '/admin/colleges',
		children: departmentNodes
	};
}
