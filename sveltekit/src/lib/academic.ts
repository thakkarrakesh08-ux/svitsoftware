export type AcademicEntity =
	| 'departments'
	| 'programmes'
	| 'branches'
	| 'semesters'
	| 'divisions'
	| 'subjects'
	| 'branch_subjects';

export type AcademicEntityMeta = {
	entity: AcademicEntity;
	table: AcademicEntity;
	title: string;
	singular: string;
	route: string;
	codeField: string;
	nameField: string;
	description: string;
};

export const ACADEMIC_ENTITY_META: Record<AcademicEntity, AcademicEntityMeta> = {
	departments: {
		entity: 'departments',
		table: 'departments',
		title: 'Departments',
		singular: 'Department',
		route: '/admin/departments',
		codeField: 'department_code',
		nameField: 'department_name',
		description: 'Academic departments inside a college.'
	},
	programmes: {
		entity: 'programmes',
		table: 'programmes',
		title: 'Programmes',
		singular: 'Programme',
		route: '/admin/programmes',
		codeField: 'programme_code',
		nameField: 'programme_name',
		description: 'College-scoped degree, diploma and certificate programmes.'
	},
	branches: {
		entity: 'branches',
		table: 'branches',
		title: 'Branches',
		singular: 'Branch',
		route: '/admin/branches',
		codeField: 'branch_code',
		nameField: 'branch_name',
		description: 'Department and programme scoped branches with intake capacity.'
	},
	semesters: {
		entity: 'semesters',
		table: 'semesters',
		title: 'Semesters',
		singular: 'Semester',
		route: '/admin/semesters',
		codeField: 'semester_number',
		nameField: 'semester_name',
		description: 'Dynamic semester structure for each branch.'
	},
	divisions: {
		entity: 'divisions',
		table: 'divisions',
		title: 'Divisions',
		singular: 'Division',
		route: '/admin/divisions',
		codeField: 'division_code',
		nameField: 'division_name',
		description: 'Academic-year scoped divisions for a semester.'
	},
	subjects: {
		entity: 'subjects',
		table: 'subjects',
		title: 'Subjects',
		singular: 'Subject',
		route: '/admin/subjects',
		codeField: 'subject_code',
		nameField: 'subject_name',
		description: 'Department subjects with credits and teaching hours.'
	},
	branch_subjects: {
		entity: 'branch_subjects',
		table: 'branch_subjects',
		title: 'Subject Mapping',
		singular: 'Subject Mapping',
		route: '/admin/subject-mapping',
		codeField: 'subject_id',
		nameField: 'subject_id',
		description: 'Effective-dated subject mappings for each branch and semester.'
	}
};

export const ACADEMIC_ENTITY_ORDER: AcademicEntity[] = [
	'departments',
	'programmes',
	'branches',
	'semesters',
	'divisions',
	'subjects',
	'branch_subjects'
];

export const MASTER_OPTION_CATEGORIES = [
	'programme_type',
	'qualification_level',
	'subject_type',
	'semester_level',
	'elective_category'
] as const;

export type MasterOptionCategory = (typeof MASTER_OPTION_CATEGORIES)[number];

export const MASTER_OPTION_LABELS: Record<MasterOptionCategory, string> = {
	programme_type: 'Programme type',
	qualification_level: 'Qualification level',
	subject_type: 'Subject type',
	semester_level: 'Academic level',
	elective_category: 'Elective category'
};

export const SUBJECT_CATEGORIES = [
	{ value: 'compulsory', label: 'Compulsory' },
	{ value: 'elective', label: 'Elective' },
	{ value: 'open_elective', label: 'Open Elective' },
	{ value: 'department_elective', label: 'Department Elective' }
] as const;

export const IMPORT_ENTITIES = ACADEMIC_ENTITY_ORDER;

export const REPORT_DEFINITIONS = [
	{ key: 'college-structure', label: 'College-wise Academic Structure Report' },
	{ key: 'department-branches', label: 'Department-wise Branch Report' },
	{ key: 'branch-semesters', label: 'Branch-wise Semester Report' },
	{ key: 'semester-divisions', label: 'Semester-wise Division Report' },
	{ key: 'subject-mappings', label: 'Subject-wise Mapping Report' }
] as const;

export type ReportKey = (typeof REPORT_DEFINITIONS)[number]['key'];

export function isAcademicEntity(value: string): value is AcademicEntity {
	return ACADEMIC_ENTITY_ORDER.includes(value as AcademicEntity);
}

export function isReportKey(value: string): value is ReportKey {
	return REPORT_DEFINITIONS.some((definition) => definition.key === value);
}
