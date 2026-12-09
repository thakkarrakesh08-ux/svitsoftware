import type { SupabaseClient } from '@supabase/supabase-js';
import type { AcademicEntity } from '#lib/academic';
import { academicSchemas } from './academic-schemas';

export type ImportPreviewRow = {
	line: number;
	values: Record<string, string>;
	errors: string[];
};

export type ImportPreview = {
	entity: AcademicEntity;
	headers: string[];
	rows: ImportPreviewRow[];
	validCount: number;
	errorCount: number;
	totalCount: number;
	truncated: boolean;
};

type DbRow = Record<string, unknown>;

const MAX_ROWS = 2000;
const MAX_BYTES = 2 * 1024 * 1024;

export const IMPORT_COLUMNS: Record<AcademicEntity, { columns: string[]; sample: string[] }> = {
	departments: {
		columns: [
			'college_code',
			'department_code',
			'department_name',
			'short_name',
			'description',
			'department_email',
			'contact_number',
			'is_active'
		],
		sample: [
			'DEMO-ENG',
			'CSE',
			'Computer Science & Engineering',
			'CSE',
			'Department of Computer Science',
			'cse@example.edu',
			'+1 555 010 1000',
			'true'
		]
	},
	programmes: {
		columns: [
			'college_code',
			'programme_code',
			'programme_name',
			'programme_type',
			'qualification_level',
			'duration_years',
			'total_semesters',
			'regulatory_body',
			'description',
			'is_active'
		],
		sample: [
			'DEMO-ENG',
			'BTECH-CSE',
			'B.Tech Computer Science',
			'Engineering',
			'Undergraduate',
			'4',
			'8',
			'UGC',
			'',
			'true'
		]
	},
	branches: {
		columns: [
			'college_code',
			'department_code',
			'programme_code',
			'branch_code',
			'branch_name',
			'short_name',
			'total_intake',
			'duration_years',
			'total_semesters',
			'is_active'
		],
		sample: [
			'DEMO-ENG',
			'CSE',
			'BTECH-CSE',
			'CSE-AI',
			'Artificial Intelligence',
			'AI',
			'60',
			'4',
			'8',
			'true'
		]
	},
	semesters: {
		columns: [
			'college_code',
			'branch_code',
			'semester_number',
			'semester_name',
			'academic_level',
			'is_active'
		],
		sample: ['DEMO-ENG', 'CSE-AI', '1', 'Semester 1', 'Foundation', 'true']
	},
	divisions: {
		columns: [
			'college_code',
			'branch_code',
			'semester_number',
			'academic_year',
			'division_code',
			'division_name',
			'capacity',
			'is_active'
		],
		sample: ['DEMO-ENG', 'CSE-AI', '1', '2026-27', 'A', 'Division A', '60', 'true']
	},
	subjects: {
		columns: [
			'college_code',
			'department_code',
			'subject_code',
			'subject_name',
			'short_name',
			'subject_type',
			'subject_category',
			'elective_group',
			'credits',
			'lecture_hours',
			'tutorial_hours',
			'practical_hours',
			'description',
			'is_active'
		],
		sample: [
			'DEMO-ENG',
			'CSE',
			'CS101',
			'Data Structures',
			'DS',
			'Theory',
			'compulsory',
			'',
			'4',
			'3',
			'1',
			'0',
			'',
			'true'
		]
	},
	branch_subjects: {
		columns: [
			'college_code',
			'branch_code',
			'semester_number',
			'subject_code',
			'subject_type',
			'is_elective',
			'elective_category',
			'effective_from',
			'effective_to',
			'is_active'
		],
		sample: ['DEMO-ENG', 'CSE-AI', '1', 'CS101', 'Theory', 'false', 'compulsory', '2026-07-01', '', 'true']
	}
};

function csvCell(value: string) {
	const safe = /^[\t\r\n ]*[=+\-@]/.test(value) ? `'${value}` : value;
	return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function templateCsv(entity: AcademicEntity) {
	const definition = IMPORT_COLUMNS[entity];
	return [definition.columns.join(','), definition.sample.map(csvCell).join(',')].join('\r\n') + '\r\n';
}

export function parseCsv(text: string): string[][] {
	const clean = text.replace(/^\uFEFF/, '');
	const rows: string[][] = [];
	let row: string[] = [];
	let field = '';
	let inQuotes = false;
	for (let index = 0; index < clean.length; index += 1) {
		const char = clean[index];
		if (inQuotes) {
			if (char === '"') {
				if (clean[index + 1] === '"') {
					field += '"';
					index += 1;
				} else {
					inQuotes = false;
				}
			} else {
				field += char;
			}
			continue;
		}
		if (char === '"') {
			inQuotes = true;
		} else if (char === ',') {
			row.push(field);
			field = '';
		} else if (char === '\n') {
			row.push(field);
			rows.push(row);
			row = [];
			field = '';
		} else if (char === '\r') {
			if (clean[index + 1] === '\n') index += 1;
			row.push(field);
			rows.push(row);
			row = [];
			field = '';
		} else {
			field += char;
		}
	}
	if (field.length || row.length) {
		row.push(field);
		rows.push(row);
	}
	return rows.filter((candidate) => candidate.some((value) => value.trim() !== ''));
}

function normalizeActive(value: string | undefined) {
	const normalized = (value ?? '').trim().toLowerCase();
	if (['', 'true', 'yes', 'y', '1', 'active'].includes(normalized)) return 'true';
	if (['false', 'no', 'n', '0', 'inactive'].includes(normalized)) return 'false';
	return normalized;
}

function normalizeBool(value: string | undefined) {
	return normalizeActive(value) === 'true' ? 'true' : 'false';
}

function normalizeCategory(value: string | undefined) {
	return (value ?? '').trim().toLowerCase().replaceAll(' ', '_').replaceAll('-', '_');
}

type Reference = {
	colleges: Map<string, { id: string; active: boolean }>;
	departments: Map<string, { id: string; active: boolean }>;
	programmes: Map<string, { id: string; active: boolean }>;
	branches: Map<string, { id: string; active: boolean; departmentId: string }>;
	semesters: Map<string, { id: string; active: boolean }>;
	years: Map<string, { id: string }>;
	subjects: Map<string, { id: string; active: boolean }>;
};

function key(...parts: string[]) {
	return parts.map((part) => part.trim().toUpperCase()).join('|');
}

async function loadReferences(supabase: SupabaseClient, universityId: string): Promise<Reference> {
	const [colleges, departments, programmes, branches, semesters, years, subjects] = await Promise.all([
		supabase.from('colleges').select('id, college_code, is_active').eq('university_id', universityId),
		supabase
			.from('departments')
			.select('id, college_id, department_code, is_active')
			.eq('university_id', universityId),
		supabase
			.from('programmes')
			.select('id, college_id, programme_code, is_active')
			.eq('university_id', universityId),
		supabase
			.from('branches')
			.select('id, college_id, department_id, branch_code, is_active')
			.eq('university_id', universityId),
		supabase.from('semesters').select('id, branch_id, semester_number, is_active').eq('university_id', universityId),
		supabase.from('academic_years').select('id, college_id, year_name').eq('university_id', universityId),
		supabase
			.from('subjects')
			.select('id, college_id, department_id, subject_code, is_active')
			.eq('university_id', universityId)
	]);
	for (const result of [colleges, departments, programmes, branches, semesters, years, subjects]) {
		if (result.error) throw new Error(`Unable to load import references: ${result.error.message}`);
	}

	const reference: Reference = {
		colleges: new Map(),
		departments: new Map(),
		programmes: new Map(),
		branches: new Map(),
		semesters: new Map(),
		years: new Map(),
		subjects: new Map()
	};
	for (const row of colleges.data ?? []) {
		reference.colleges.set(key(String(row.college_code)), { id: String(row.id), active: Boolean(row.is_active) });
	}
	for (const row of departments.data ?? []) {
		reference.departments.set(key(String(row.college_id), String(row.department_code)), {
			id: String(row.id),
			active: Boolean(row.is_active)
		});
	}
	for (const row of programmes.data ?? []) {
		reference.programmes.set(key(String(row.college_id), String(row.programme_code)), {
			id: String(row.id),
			active: Boolean(row.is_active)
		});
	}
	for (const row of branches.data ?? []) {
		reference.branches.set(key(String(row.college_id), String(row.branch_code)), {
			id: String(row.id),
			active: Boolean(row.is_active),
			departmentId: String(row.department_id)
		});
	}
	for (const row of semesters.data ?? []) {
		reference.semesters.set(key(String(row.branch_id), String(row.semester_number)), {
			id: String(row.id),
			active: Boolean(row.is_active)
		});
	}
	for (const row of years.data ?? []) {
		reference.years.set(key(String(row.college_id), String(row.year_name)), { id: String(row.id) });
	}
	for (const row of subjects.data ?? []) {
		reference.subjects.set(key(String(row.college_id), String(row.subject_code)), {
			id: String(row.id),
			active: Boolean(row.is_active)
		});
	}
	return reference;
}

async function loadExistingKeys(
	supabase: SupabaseClient,
	universityId: string,
	entity: AcademicEntity
) {
	const existing = new Set<string>();
	const add = (value: string) => existing.add(value);
	if (entity === 'departments') {
		const { data } = await supabase
			.from('departments')
			.select('college_id, department_code')
			.eq('university_id', universityId);
		for (const row of data ?? []) add(key(String(row.college_id), String(row.department_code)));
	} else if (entity === 'programmes') {
		const { data } = await supabase
			.from('programmes')
			.select('college_id, programme_code')
			.eq('university_id', universityId);
		for (const row of data ?? []) add(key(String(row.college_id), String(row.programme_code)));
	} else if (entity === 'branches') {
		const { data } = await supabase
			.from('branches')
			.select('college_id, branch_code')
			.eq('university_id', universityId);
		for (const row of data ?? []) add(key(String(row.college_id), String(row.branch_code)));
	} else if (entity === 'semesters') {
		const { data } = await supabase
			.from('semesters')
			.select('branch_id, semester_number')
			.eq('university_id', universityId);
		for (const row of data ?? []) add(key(String(row.branch_id), String(row.semester_number)));
	} else if (entity === 'divisions') {
		const { data } = await supabase
			.from('divisions')
			.select('semester_id, academic_year_id, division_code')
			.eq('university_id', universityId);
		for (const row of data ?? [])
			add(key(String(row.semester_id), String(row.academic_year_id), String(row.division_code)));
	} else if (entity === 'subjects') {
		const { data } = await supabase
			.from('subjects')
			.select('college_id, department_id, subject_code')
			.eq('university_id', universityId);
		for (const row of data ?? [])
			add(key(String(row.college_id), String(row.department_id), String(row.subject_code)));
	} else if (entity === 'branch_subjects') {
		const { data } = await supabase
			.from('branch_subjects')
			.select('branch_id, semester_id, subject_id, effective_from')
			.eq('university_id', universityId);
		for (const row of data ?? [])
			add(
				key(
					String(row.branch_id),
					String(row.semester_id),
					String(row.subject_id),
					String(row.effective_from)
				)
			);
	}
	return existing;
}

function optional(value: string | undefined) {
	const trimmed = (value ?? '').trim();
	return trimmed === '' ? null : trimmed;
}

function required(value: string | undefined) {
	return (value ?? '').trim();
}

export type PreparedImport = {
	preview: ImportPreview;
	rows: DbRow[];
};

export async function prepareImport(
	supabase: SupabaseClient,
	universityId: string,
	entity: AcademicEntity,
	csvText: string
): Promise<PreparedImport> {
	if (new TextEncoder().encode(csvText).length > MAX_BYTES) {
		throw new Error('The import file is larger than 2 MB. Split it into smaller files.');
	}
	const definition = IMPORT_COLUMNS[entity];
	const parsed = parseCsv(csvText);
	if (!parsed.length) throw new Error('The import file is empty.');
	const header = parsed[0].map((value) => value.trim().toLowerCase());
	const requiredColumns = definition.columns.filter(
		(column) => !['short_name', 'description', 'department_email', 'contact_number', 'regulatory_body', 'elective_group', 'effective_to', 'academic_level'].includes(column)
	);
	const missing = requiredColumns.filter((column) => !header.includes(column));
	if (missing.length) {
		throw new Error(`Missing required columns: ${missing.join(', ')}. Download the latest template.`);
	}
	if (parsed.length - 1 > MAX_ROWS) {
		throw new Error(`The import contains more than ${MAX_ROWS} rows. Split it into smaller files.`);
	}

	const reference = await loadReferences(supabase, universityId);
	const existing = await loadExistingKeys(supabase, universityId, entity);
	const seen = new Set<string>();
	const previewRows: ImportPreviewRow[] = [];
	const dbRows: DbRow[] = [];

	for (let index = 1; index < parsed.length; index += 1) {
		const line = index + 1;
		const values: Record<string, string> = {};
		for (const [columnIndex, column] of definition.columns.entries()) {
			values[column] = (parsed[index][columnIndex] ?? '').trim();
		}
		const raw = (name: string) => values[name] ?? '';
		const errors: string[] = [];
		const collegeCode = required(raw('college_code'));
		const college = reference.colleges.get(key(collegeCode));
		if (!collegeCode) errors.push('college_code is required.');
		else if (!college) errors.push(`College "${collegeCode}" was not found in this university.`);

		let dbRow: DbRow | null = null;
		let duplicateKey = '';

		if (college) {
			const collegeId = college.id;
			if (entity === 'departments') {
				const input = {
					college_id: collegeId,
					department_code: required(raw('department_code')),
					department_name: required(raw('department_name')),
					short_name: raw('short_name'),
					description: raw('description'),
					department_email: raw('department_email'),
					contact_number: raw('contact_number'),
					hod_user_id: '',
					is_active: normalizeActive(raw('is_active'))
				};
				const result = academicSchemas.departments.safeParse(input);
				if (!result.success) errors.push(...result.error.issues.map((issue) => issue.message));
				else {
					duplicateKey = key(collegeId, result.data.department_code);
					dbRow = {
						college_id: collegeId,
						department_code: result.data.department_code,
						department_name: result.data.department_name,
						short_name: optional(result.data.short_name),
						description: optional(result.data.description),
						department_email: optional(result.data.department_email),
						contact_number: optional(result.data.contact_number),
						is_active: result.data.is_active === 'true'
					};
				}
			} else if (entity === 'programmes') {
				const input = {
					college_id: collegeId,
					programme_code: required(raw('programme_code')),
					programme_name: required(raw('programme_name')),
					programme_type: required(raw('programme_type')),
					qualification_level: required(raw('qualification_level')),
					duration_years: raw('duration_years'),
					total_semesters: raw('total_semesters'),
					regulatory_body: raw('regulatory_body'),
					description: raw('description'),
					is_active: normalizeActive(raw('is_active'))
				};
				const result = academicSchemas.programmes.safeParse(input);
				if (!result.success) errors.push(...result.error.issues.map((issue) => issue.message));
				else {
					duplicateKey = key(collegeId, result.data.programme_code);
					dbRow = {
						college_id: collegeId,
						programme_code: result.data.programme_code,
						programme_name: result.data.programme_name,
						programme_type: result.data.programme_type,
						qualification_level: result.data.qualification_level,
						duration_years: result.data.duration_years,
						total_semesters: result.data.total_semesters,
						regulatory_body: optional(result.data.regulatory_body),
						description: optional(result.data.description),
						is_active: result.data.is_active === 'true'
					};
				}
			} else if (entity === 'branches') {
				const department = reference.departments.get(key(collegeId, required(raw('department_code'))));
				const programme = reference.programmes.get(key(collegeId, required(raw('programme_code'))));
				if (!department) errors.push(`Department "${raw('department_code')}" was not found in this college.`);
				if (!programme) errors.push(`Programme "${raw('programme_code')}" was not found in this college.`);
				if (department && programme) {
					const input = {
						college_id: collegeId,
						department_id: department.id,
						programme_id: programme.id,
						branch_code: required(raw('branch_code')),
						branch_name: required(raw('branch_name')),
						short_name: raw('short_name'),
						total_intake: raw('total_intake') || '0',
						duration_years: raw('duration_years') || '4',
						total_semesters: raw('total_semesters') || '8',
						is_active: normalizeActive(raw('is_active'))
					};
					const result = academicSchemas.branches.safeParse(input);
					if (!result.success) errors.push(...result.error.issues.map((issue) => issue.message));
					else {
						duplicateKey = key(collegeId, result.data.branch_code);
						dbRow = {
							college_id: collegeId,
							department_id: department.id,
							programme_id: programme.id,
							branch_code: result.data.branch_code,
							branch_name: result.data.branch_name,
							short_name: optional(result.data.short_name),
							total_intake: result.data.total_intake,
							duration_years: result.data.duration_years,
							total_semesters: result.data.total_semesters,
							is_active: result.data.is_active === 'true'
						};
					}
				}
			} else if (entity === 'semesters') {
				const branch = reference.branches.get(key(collegeId, required(raw('branch_code'))));
				if (!branch) errors.push(`Branch "${raw('branch_code')}" was not found in this college.`);
				if (branch) {
					const input = {
						college_id: collegeId,
						branch_id: branch.id,
						semester_number: raw('semester_number'),
						semester_name: raw('semester_name'),
						academic_level: raw('academic_level'),
						is_active: normalizeActive(raw('is_active'))
					};
					const result = academicSchemas.semesters.safeParse(input);
					if (!result.success) errors.push(...result.error.issues.map((issue) => issue.message));
					else {
						duplicateKey = key(branch.id, String(result.data.semester_number));
						dbRow = {
							college_id: collegeId,
							branch_id: branch.id,
							semester_number: result.data.semester_number,
							semester_name: result.data.semester_name,
							academic_level: optional(result.data.academic_level),
							is_active: result.data.is_active === 'true'
						};
					}
				}
			} else if (entity === 'divisions') {
				const branch = reference.branches.get(key(collegeId, required(raw('branch_code'))));
				if (!branch) errors.push(`Branch "${raw('branch_code')}" was not found in this college.`);
				const semester = branch
					? reference.semesters.get(key(branch.id, required(raw('semester_number'))))
					: undefined;
				if (branch && !semester) errors.push(`Semester ${raw('semester_number')} was not found for this branch.`);
				const year = reference.years.get(key(collegeId, required(raw('academic_year'))));
				if (!year) errors.push(`Academic year "${raw('academic_year')}" was not found in this college.`);
				if (branch && semester && year) {
					const input = {
						college_id: collegeId,
						branch_id: branch.id,
						semester_id: semester.id,
						academic_year_id: year.id,
						division_code: required(raw('division_code')),
						division_name: required(raw('division_name')),
						capacity: raw('capacity') || '1',
						is_active: normalizeActive(raw('is_active'))
					};
					const result = academicSchemas.divisions.safeParse(input);
					if (!result.success) errors.push(...result.error.issues.map((issue) => issue.message));
					else {
						duplicateKey = key(semester.id, year.id, result.data.division_code);
						dbRow = {
							college_id: collegeId,
							branch_id: branch.id,
							semester_id: semester.id,
							academic_year_id: year.id,
							division_code: result.data.division_code,
							division_name: result.data.division_name,
							capacity: result.data.capacity,
							is_active: result.data.is_active === 'true'
						};
					}
				}
			} else if (entity === 'subjects') {
				const department = reference.departments.get(key(collegeId, required(raw('department_code'))));
				if (!department) errors.push(`Department "${raw('department_code')}" was not found in this college.`);
				if (department) {
					const input = {
						college_id: collegeId,
						department_id: department.id,
						subject_code: required(raw('subject_code')),
						subject_name: required(raw('subject_name')),
						short_name: raw('short_name'),
						subject_type: raw('subject_type') || 'Theory',
						subject_category: normalizeCategory(raw('subject_category')) || 'compulsory',
						elective_group: raw('elective_group'),
						credits: raw('credits') || '0',
						lecture_hours: raw('lecture_hours') || '0',
						tutorial_hours: raw('tutorial_hours') || '0',
						practical_hours: raw('practical_hours') || '0',
						description: raw('description'),
						is_active: normalizeActive(raw('is_active'))
					};
					const result = academicSchemas.subjects.safeParse(input);
					if (!result.success) errors.push(...result.error.issues.map((issue) => issue.message));
					else {
						duplicateKey = key(collegeId, department.id, result.data.subject_code);
						dbRow = {
							college_id: collegeId,
							department_id: department.id,
							subject_code: result.data.subject_code,
							subject_name: result.data.subject_name,
							short_name: optional(result.data.short_name),
							subject_type: result.data.subject_type,
							subject_category: result.data.subject_category,
							elective_group: optional(result.data.elective_group),
							credits: result.data.credits,
							lecture_hours: result.data.lecture_hours,
							tutorial_hours: result.data.tutorial_hours,
							practical_hours: result.data.practical_hours,
							description: optional(result.data.description),
							is_active: result.data.is_active === 'true'
						};
					}
				}
			} else if (entity === 'branch_subjects') {
				const branch = reference.branches.get(key(collegeId, required(raw('branch_code'))));
				if (!branch) errors.push(`Branch "${raw('branch_code')}" was not found in this college.`);
				const semester = branch
					? reference.semesters.get(key(branch.id, required(raw('semester_number'))))
					: undefined;
				if (branch && !semester) errors.push(`Semester ${raw('semester_number')} was not found for this branch.`);
				const subject = reference.subjects.get(key(collegeId, required(raw('subject_code'))));
				if (!subject) errors.push(`Subject "${raw('subject_code')}" was not found in this college.`);
				if (branch && semester && subject) {
					const input = {
						college_id: collegeId,
						branch_id: branch.id,
						semester_id: semester.id,
						subject_id: subject.id,
						subject_type: raw('subject_type') || 'Theory',
						is_elective: normalizeBool(raw('is_elective')),
						elective_category: normalizeCategory(raw('elective_category')) || 'compulsory',
						effective_from: raw('effective_from') || new Date().toISOString().slice(0, 10),
						effective_to: raw('effective_to'),
						is_active: normalizeActive(raw('is_active'))
					};
					const result = academicSchemas.branch_subjects.safeParse(input);
					if (!result.success) errors.push(...result.error.issues.map((issue) => issue.message));
					else {
						duplicateKey = key(
							branch.id,
							semester.id,
							subject.id,
							result.data.effective_from
						);
						dbRow = {
							college_id: collegeId,
							branch_id: branch.id,
							semester_id: semester.id,
							subject_id: subject.id,
							subject_type: result.data.subject_type,
							is_elective: result.data.is_elective,
							elective_category: result.data.elective_category,
							effective_from: result.data.effective_from,
							effective_to: optional(result.data.effective_to),
							is_active: result.data.is_active === 'true'
						};
					}
				}
			}
		}

		if (duplicateKey) {
			if (seen.has(duplicateKey)) errors.push('Duplicate row in this file.');
			if (existing.has(duplicateKey)) errors.push('A record with this code already exists in the database.');
			seen.add(duplicateKey);
		}

		previewRows.push({ line, values, errors });
		if (!errors.length && dbRow) dbRows.push(dbRow);
	}

	const validCount = previewRows.filter((row) => row.errors.length === 0).length;
	return {
		preview: {
			entity,
			headers: definition.columns,
			rows: previewRows,
			validCount,
			errorCount: previewRows.length - validCount,
			totalCount: previewRows.length,
			truncated: false
		},
		rows: dbRows
	};
}
