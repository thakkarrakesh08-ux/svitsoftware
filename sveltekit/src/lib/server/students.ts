import { error } from '@sveltejs/kit';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { StudentStatus } from '#lib/students';

export type StudentOption = {
	id: string;
	label: string;
	code: string;
	is_active: boolean;
	college_id?: string | null;
	department_id?: string | null;
	programme_id?: string | null;
	branch_id?: string | null;
	semester_id?: string | null;
	academic_year_id?: string | null;
	semester_number?: number | null;
};

export type StudentFormOptions = {
	colleges: StudentOption[];
	departments: StudentOption[];
	programmes: StudentOption[];
	branches: StudentOption[];
	semesters: StudentOption[];
	divisions: StudentOption[];
	academicYears: StudentOption[];
};

export type StudentFilters = {
	q: string;
	college_id: string;
	programme_id: string;
	branch_id: string;
	semester_id: string;
	status: string;
	gender: string;
	page: number;
};

export type StudentListRow = {
	id: string;
	student_code: string | null;
	full_name: string;
	roll_number: string;
	enrollment_number: string | null;
	college_name: string | null;
	programme_name: string | null;
	branch_name: string | null;
	semester_name: string | null;
	division_name: string | null;
	status: StudentStatus;
	gender: string | null;
	mobile_number: string | null;
	photoPath: string | null;
};

export type StudentSummary = {
	total: number;
	active: number;
	inactive: number;
	graduated: number;
	withdrawn: number;
	suspended: number;
	transferred: number;
	new_admissions: number;
	with_documents: number;
	by_status: Array<{ status: string; count: number }>;
	by_college: Array<{ college_id: string | null; college_name: string | null; count: number }>;
	by_programme: Array<{ programme_id: string | null; programme_name: string | null; count: number }>;
};

export type StudentListData = {
	rows: StudentListRow[];
	filters: StudentFilters;
	options: StudentFormOptions;
	summary: StudentSummary;
	totalRows: number;
	page: number;
	pageSize: number;
	totalPages: number;
};

export type StudentDocumentRow = {
	id: string;
	document_type: string;
	document_name: string;
	file_path: string;
	file_name: string | null;
	mime_type: string | null;
	file_size: number | null;
	is_verified: boolean;
	verified_at: string | null;
	remarks: string | null;
	created_at: string;
	signedUrl: string | null;
};

export type StudentDetail = {
	student: Record<string, unknown> & {
		id: string;
		full_name: string;
		status: StudentStatus;
		college_id: string | null;
		university_id: string | null;
	};
	photoUrl: string | null;
	addresses: Record<string, unknown>[];
	guardians: Record<string, unknown>[];
	admission: Record<string, unknown> | null;
	enrollments: Record<string, unknown>[];
	documents: StudentDocumentRow[];
	statusHistory: Record<string, unknown>[];
	lookups: {
		college?: string;
		department?: string;
		programme?: string;
		branch?: string;
		semester?: string;
		division?: string;
		academicYear?: string;
	};
};

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 200;

function text(value: unknown) {
	return typeof value === 'string' ? value : value == null ? '' : String(value);
}

function maybeText(value: unknown) {
	const valueText = text(value).trim();
	return valueText ? valueText : null;
}

function mapOption(id: unknown, label: unknown, code: unknown, extra: Partial<StudentOption> = {}): StudentOption {
	return {
		id: String(id),
		label: text(label) || text(code) || 'Untitled',
		code: text(code),
		is_active: true,
		...extra
	};
}

async function signedUrl(supabase: SupabaseClient, bucket: string, path: string | null) {
	if (!path) return null;
	const result = await supabase.storage.from(bucket).createSignedUrl(path, 60 * 60);
	return result.data?.signedUrl ?? null;
}

export async function loadStudentOptions(
	supabase: SupabaseClient,
	universityId: string
): Promise<StudentFormOptions> {
	const [colleges, departments, programmes, branches, semesters, divisions, academicYears] =
		await Promise.all([
			supabase
				.from('colleges')
				.select('id, college_name, college_code, is_active')
				.eq('university_id', universityId)
				.order('college_name'),
			supabase
				.from('departments')
				.select('id, college_id, department_name, department_code, is_active')
				.eq('university_id', universityId)
				.order('department_name'),
			supabase
				.from('programmes')
				.select('id, college_id, programme_name, programme_code, is_active')
				.eq('university_id', universityId)
				.order('programme_name'),
			supabase
				.from('branches')
				.select(
					'id, college_id, department_id, programme_id, branch_name, branch_code, is_active'
				)
				.eq('university_id', universityId)
				.order('branch_name'),
			supabase
				.from('semesters')
				.select('id, college_id, branch_id, semester_number, semester_name, is_active')
				.eq('university_id', universityId)
				.order('semester_number'),
			supabase
				.from('divisions')
				.select(
					'id, college_id, branch_id, semester_id, academic_year_id, division_name, division_code, is_active'
				)
				.eq('university_id', universityId)
				.order('division_name'),
			supabase
				.from('academic_years')
				.select('id, college_id, year_name, start_date, end_date, is_active')
				.eq('university_id', universityId)
				.order('start_date', { ascending: false })
		]);

	for (const result of [colleges, departments, programmes, branches, semesters, divisions, academicYears]) {
		if (result.error) error(503, `Unable to load student options: ${result.error.message}`);
	}

	return {
		colleges: (colleges.data ?? []).map((row) =>
			mapOption(row.id, row.college_name, row.college_code, { is_active: Boolean(row.is_active) })
		),
		departments: (departments.data ?? []).map((row) =>
			mapOption(row.id, row.department_name, row.department_code, {
				college_id: row.college_id ? String(row.college_id) : null,
				is_active: Boolean(row.is_active)
			})
		),
		programmes: (programmes.data ?? []).map((row) =>
			mapOption(row.id, row.programme_name, row.programme_code, {
				college_id: row.college_id ? String(row.college_id) : null,
				is_active: Boolean(row.is_active)
			})
		),
		branches: (branches.data ?? []).map((row) =>
			mapOption(row.id, row.branch_name, row.branch_code, {
				college_id: row.college_id ? String(row.college_id) : null,
				department_id: row.department_id ? String(row.department_id) : null,
				programme_id: row.programme_id ? String(row.programme_id) : null,
				is_active: Boolean(row.is_active)
			})
		),
		semesters: (semesters.data ?? []).map((row) =>
			mapOption(row.id, row.semester_name, String(row.semester_number), {
				college_id: row.college_id ? String(row.college_id) : null,
				branch_id: row.branch_id ? String(row.branch_id) : null,
				semester_number: Number(row.semester_number),
				is_active: Boolean(row.is_active)
			})
		),
		divisions: (divisions.data ?? []).map((row) =>
			mapOption(row.id, row.division_name, row.division_code, {
				college_id: row.college_id ? String(row.college_id) : null,
				branch_id: row.branch_id ? String(row.branch_id) : null,
				semester_id: row.semester_id ? String(row.semester_id) : null,
				academic_year_id: row.academic_year_id ? String(row.academic_year_id) : null,
				is_active: Boolean(row.is_active)
			})
		),
		academicYears: (academicYears.data ?? []).map((row) =>
			mapOption(row.id, row.year_name, `${row.start_date} to ${row.end_date}`, {
				college_id: row.college_id ? String(row.college_id) : null,
				is_active: Boolean(row.is_active)
			})
		)
	};
}

function buildOptionMaps(options: StudentFormOptions) {
	return {
		colleges: new Map(options.colleges.map((option) => [option.id, option.label])),
		departments: new Map(options.departments.map((option) => [option.id, option.label])),
		programmes: new Map(options.programmes.map((option) => [option.id, option.label])),
		branches: new Map(options.branches.map((option) => [option.id, option.label])),
		semesters: new Map(options.semesters.map((option) => [option.id, option.label])),
		divisions: new Map(options.divisions.map((option) => [option.id, option.label])),
		academicYears: new Map(options.academicYears.map((option) => [option.id, option.label]))
	};
}

function summaryFrom(value: unknown): StudentSummary {
	const payload = (value ?? {}) as Record<string, unknown>;
	const number = (key: string) => Number(payload[key] ?? 0) || 0;
	return {
		total: number('total'),
		active: number('active'),
		inactive: number('inactive'),
		graduated: number('graduated'),
		withdrawn: number('withdrawn'),
		suspended: number('suspended'),
		transferred: number('transferred'),
		new_admissions: number('new_admissions'),
		with_documents: number('with_documents'),
		by_status: Array.isArray(payload.by_status)
			? (payload.by_status as Array<Record<string, unknown>>).map((item) => ({
					status: text(item.status),
					count: Number(item.count ?? 0) || 0
				}))
			: [],
		by_college: Array.isArray(payload.by_college)
			? (payload.by_college as Array<Record<string, unknown>>).map((item) => ({
					college_id: maybeText(item.college_id),
					college_name: maybeText(item.college_name),
					count: Number(item.count ?? 0) || 0
				}))
			: [],
		by_programme: Array.isArray(payload.by_programme)
			? (payload.by_programme as Array<Record<string, unknown>>).map((item) => ({
					programme_id: maybeText(item.programme_id),
					programme_name: maybeText(item.programme_name),
					count: Number(item.count ?? 0) || 0
				}))
			: []
	};
}

export async function listStudents(
	supabase: SupabaseClient,
	universityId: string,
	filters: StudentFilters,
	pageSize = DEFAULT_PAGE_SIZE
): Promise<StudentListData> {
	const size = Math.min(Math.max(pageSize, 1), MAX_PAGE_SIZE);
	const page = Math.max(1, filters.page || 1);
	let query = supabase
		.from('students')
		.select('*', { count: 'exact' })
		.eq('university_id', universityId);

	const search = filters.q.replace(/[(),]/g, ' ').trim();
	if (search) {
		const pattern = `%${search}%`;
		query = query.or(
			[
				`full_name.ilike.${pattern}`,
				`student_code.ilike.${pattern}`,
				`enrollment_number.ilike.${pattern}`,
				`roll_number.ilike.${pattern}`,
				`mobile_number.ilike.${pattern}`
			].join(',')
		);
	}
	if (filters.college_id) query = query.eq('college_id', filters.college_id);
	if (filters.programme_id) query = query.eq('programme_id', filters.programme_id);
	if (filters.branch_id) query = query.eq('branch_id', filters.branch_id);
	if (filters.semester_id) query = query.eq('current_semester_id', filters.semester_id);
	if (filters.status && filters.status !== 'all') query = query.eq('status', filters.status);
	if (filters.gender && filters.gender !== 'all') query = query.eq('gender', filters.gender);

	const from = (page - 1) * size;
	const [studentsResult, options, summaryResult] = await Promise.all([
		query.order('created_at', { ascending: false }).range(from, from + size - 1),
		loadStudentOptions(supabase, universityId),
		supabase.rpc('student_dashboard_summary')
	]);

	if (studentsResult.error) error(503, `Unable to load students: ${studentsResult.error.message}`);
	if (summaryResult.error) error(503, `Unable to load student summary: ${summaryResult.error.message}`);

	const maps = buildOptionMaps(options);
	const rows: StudentListRow[] = ((studentsResult.data ?? []) as Array<Record<string, unknown>>).map((row) => ({
		id: String(row.id),
		student_code: maybeText(row.student_code),
		full_name: text(row.full_name) || 'Unnamed student',
		roll_number: text(row.roll_number),
		enrollment_number: maybeText(row.enrollment_number),
		college_name: maybeText(row.college_id) ? maps.colleges.get(String(row.college_id)) ?? null : null,
		programme_name: maybeText(row.programme_id) ? maps.programmes.get(String(row.programme_id)) ?? null : null,
		branch_name: maybeText(row.branch_id) ? maps.branches.get(String(row.branch_id)) ?? null : null,
		semester_name: maybeText(row.current_semester_id)
			? maps.semesters.get(String(row.current_semester_id)) ?? null
			: null,
		division_name: maybeText(row.current_division_id)
			? maps.divisions.get(String(row.current_division_id)) ?? null
			: null,
		status: (text(row.status) || 'active') as StudentStatus,
		gender: maybeText(row.gender),
		mobile_number: maybeText(row.mobile_number),
		photoPath: maybeText(row.photo_path)
	}));

	const totalRows = studentsResult.count ?? rows.length;
	return {
		rows,
		filters: { ...filters, page },
		options,
		summary: summaryFrom(summaryResult.data),
		totalRows,
		page,
		pageSize: size,
		totalPages: Math.max(1, Math.ceil(totalRows / size))
	};
}

export async function getStudentDetail(
	supabase: SupabaseClient,
	universityId: string,
	id: string
): Promise<StudentDetail> {
	if (!/^[0-9a-f-]{36}$/i.test(id)) error(404, 'Student not found.');
	const studentResult = await supabase
		.from('students')
		.select('*')
		.eq('id', id)
		.eq('university_id', universityId)
		.maybeSingle();
	if (studentResult.error) error(503, `Unable to load student: ${studentResult.error.message}`);
	if (!studentResult.data) error(404, 'Student not found in this university.');

	const student = studentResult.data as Record<string, unknown>;
	const [addresses, guardians, admissions, enrollments, documents, statusHistory, options] =
		await Promise.all([
			supabase
				.from('student_addresses')
				.select('*')
				.eq('student_id', id)
				.order('address_type'),
			supabase
				.from('student_guardians')
				.select('*')
				.eq('student_id', id)
				.order('is_primary', { ascending: false })
				.order('created_at'),
			supabase
				.from('student_admissions')
				.select('*')
				.eq('student_id', id)
				.order('admission_date', { ascending: false })
				.limit(1),
			supabase
				.from('student_academic_enrollments')
				.select('*')
				.eq('student_id', id)
				.order('enrollment_date', { ascending: false }),
			supabase
				.from('student_documents')
				.select('*')
				.eq('student_id', id)
				.order('created_at', { ascending: false }),
			supabase
				.from('student_status_history')
				.select('*')
				.eq('student_id', id)
				.order('created_at', { ascending: false })
				.limit(50),
			loadStudentOptions(supabase, universityId)
		]);

	for (const result of [addresses, guardians, admissions, enrollments, documents, statusHistory]) {
		if (result.error) error(503, `Unable to load student profile: ${result.error.message}`);
	}

	const photoPath = maybeText(student.photo_path);
	const signedDocuments = await Promise.all(
		((documents.data ?? []) as Array<Record<string, unknown>>).map(async (row) => {
			const path = text(row.file_path);
			return {
				id: String(row.id),
				document_type: text(row.document_type),
				document_name: text(row.document_name),
				file_path: path,
				file_name: maybeText(row.file_name),
				mime_type: maybeText(row.mime_type),
				file_size: row.file_size == null ? null : Number(row.file_size),
				is_verified: Boolean(row.is_verified),
				verified_at: maybeText(row.verified_at),
				remarks: maybeText(row.remarks),
				created_at: text(row.created_at),
				signedUrl: await signedUrl(supabase, 'student-documents', path)
			};
		})
	);

	const maps = buildOptionMaps(options);
	return {
		student: student as StudentDetail['student'],
		photoUrl: await signedUrl(supabase, 'student-photos', photoPath),
		addresses: (addresses.data ?? []) as Record<string, unknown>[],
		guardians: (guardians.data ?? []) as Record<string, unknown>[],
		admission: ((admissions.data ?? [])[0] as Record<string, unknown>) ?? null,
		enrollments: (enrollments.data ?? []) as Record<string, unknown>[],
		documents: signedDocuments,
		statusHistory: (statusHistory.data ?? []) as Record<string, unknown>[],
		lookups: {
			college: maybeText(student.college_id) ? maps.colleges.get(String(student.college_id)) : undefined,
			department: maybeText(student.department_id)
				? maps.departments.get(String(student.department_id)) ?? undefined
				: undefined,
			programme: maybeText(student.programme_id)
				? maps.programmes.get(String(student.programme_id))
				: undefined,
			branch: maybeText(student.branch_id) ? maps.branches.get(String(student.branch_id)) : undefined,
			semester: maybeText(student.current_semester_id)
				? maps.semesters.get(String(student.current_semester_id))
				: undefined,
			division: maybeText(student.current_division_id)
				? maps.divisions.get(String(student.current_division_id))
				: undefined,
			academicYear: maybeText(student.academic_year_id)
				? maps.academicYears.get(String(student.academic_year_id))
				: undefined
		}
	};
}

export async function getStudentRecord(
	supabase: SupabaseClient,
	universityId: string,
	id: string
) {
	if (!/^[0-9a-f-]{36}$/i.test(id)) error(404, 'Student not found.');
	const result = await supabase
		.from('students')
		.select('*')
		.eq('id', id)
		.eq('university_id', universityId)
		.maybeSingle();
	if (result.error) error(503, `Unable to load student: ${result.error.message}`);
	if (!result.data) error(404, 'Student not found in this university.');
	return result.data as Record<string, unknown>;
}

export type IdCardData = {
	student: Record<string, unknown>;
	photoUrl: string | null;
	lookups: {
		college?: string;
		programme?: string;
		branch?: string;
		semester?: string;
		division?: string;
		academicYear?: string;
	};
	university: { name: string; address: string | null; logoUrl: string | null };
};

export async function getStudentIdCard(
	supabase: SupabaseClient,
	universityId: string,
	id: string
): Promise<IdCardData> {
	const detail = await getStudentDetail(supabase, universityId, id);
	const universityResult = await supabase
		.from('universities')
		.select('name, address_line_1, city, state, pin_code, logo_path')
		.eq('id', universityId)
		.maybeSingle();
	if (universityResult.error) error(503, `Unable to load university: ${universityResult.error.message}`);
	const university = (universityResult.data ?? {}) as Record<string, unknown>;
	const address = [
		maybeText(university.address_line_1),
		maybeText(university.city),
		maybeText(university.state),
		maybeText(university.pin_code)
	]
		.filter(Boolean)
		.join(', ');
	return {
		student: detail.student,
		photoUrl: detail.photoUrl,
		lookups: detail.lookups,
		university: {
			name: text(university.name),
			address: address || null,
			logoUrl: await signedUrl(supabase, 'college-assets', maybeText(university.logo_path))
		}
	};
}

export type StudentReportPayload = {
	title: string;
	columns: string[];
	rows: string[][];
};

export async function buildStudentReport(
	supabase: SupabaseClient,
	reportKey: string,
	filters: Record<string, string>
): Promise<StudentReportPayload> {
	const result = await supabase.rpc('student_report', {
		p_report: reportKey,
		p_filters: filters
	});
	if (result.error) error(503, `Unable to build report: ${result.error.message}`);
	const payload = (result.data ?? {}) as Record<string, unknown>;
	const columns = Array.isArray(payload.columns)
		? (payload.columns as unknown[]).map((column) => text(column))
		: [];
	const rows = Array.isArray(payload.rows)
		? (payload.rows as unknown[]).map((row) =>
				Array.isArray(row) ? row.map((cell) => (cell == null ? '' : text(cell))) : []
			)
		: [];
	return {
		title: text(payload.title) || 'Student Report',
		columns,
		rows
	};
}

export async function listIdCardStudents(
	supabase: SupabaseClient,
	universityId: string,
	filters: StudentFilters
) {
	const data = await listStudents(supabase, universityId, { ...filters, page: 1 }, MAX_PAGE_SIZE);
	const rows = await Promise.all(
		data.rows.map(async (row) => ({
			...row,
			photoUrl: await signedUrl(supabase, 'student-photos', row.photoPath)
		}))
	);
	return { rows, total: data.totalRows, options: data.options };
}
