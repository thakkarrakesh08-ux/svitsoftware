import type { AcademicEntity } from '#lib/academic';

export type FieldType =
	| 'text'
	| 'email'
	| 'tel'
	| 'number'
	| 'textarea'
	| 'select'
	| 'date'
	| 'checkbox'
	| 'toggle';

export type OptionSource =
	| 'colleges'
	| 'departments'
	| 'programmes'
	| 'branches'
	| 'semesters'
	| 'academic_years'
	| 'subjects'
	| 'hod_users'
	| 'master_programme_type'
	| 'master_qualification_level'
	| 'master_subject_type'
	| 'master_semester_level'
	| 'subject_category';

export type FieldDef = {
	name: string;
	label: string;
	type: FieldType;
	required?: boolean;
	placeholder?: string;
	help?: string;
	span?: 1 | 2 | 3;
	options?: OptionSource;
	readonlyOnCreate?: boolean;
	min?: number;
	max?: number;
	step?: number | string;
};

const college: FieldDef = {
	name: 'college_id',
	label: 'College',
	type: 'select',
	required: true,
	options: 'colleges',
	span: 1
};

export const ENTITY_FIELDS: Record<AcademicEntity, FieldDef[]> = {
	departments: [
		college,
		{
			name: 'department_code',
			label: 'Department code',
			type: 'text',
			required: true,
			placeholder: 'e.g. CSE',
			help: 'Letters, numbers, dots, underscores or hyphens.'
		},
		{ name: 'department_name', label: 'Department name', type: 'text', required: true, placeholder: 'e.g. Computer Science & Engineering' },
		{ name: 'short_name', label: 'Short name', type: 'text', placeholder: 'e.g. CSE' },
		{ name: 'department_email', label: 'Department email', type: 'email', placeholder: 'department@example.edu' },
		{ name: 'contact_number', label: 'Contact number', type: 'tel', placeholder: '+1 555 010 0000' },
		{
			name: 'hod_user_id',
			label: 'Head of Department',
			type: 'select',
			options: 'hod_users',
			help: 'Only users with an active HOD membership in this department can be selected.'
		},
		{ name: 'description', label: 'Description', type: 'textarea', span: 3 },
		{ name: 'is_active', label: 'Active department', type: 'toggle', span: 3 }
	],
	programmes: [
		college,
		{ name: 'programme_code', label: 'Programme code', type: 'text', required: true, placeholder: 'e.g. BTECH-CSE' },
		{ name: 'programme_name', label: 'Programme name', type: 'text', required: true, placeholder: 'e.g. B.Tech Computer Science', span: 2 },
		{ name: 'programme_type', label: 'Programme type', type: 'select', required: true, options: 'master_programme_type' },
		{ name: 'qualification_level', label: 'Qualification level', type: 'select', required: true, options: 'master_qualification_level' },
		{ name: 'duration_years', label: 'Duration (years)', type: 'number', required: true, min: 0.1, max: 20, step: 0.5 },
		{ name: 'total_semesters', label: 'Total semesters', type: 'number', required: true, min: 1, max: 24, step: 1 },
		{ name: 'regulatory_body', label: 'Regulatory body', type: 'text', placeholder: 'e.g. UGC, AICTE' },
		{ name: 'description', label: 'Description', type: 'textarea', span: 3 },
		{ name: 'is_active', label: 'Active programme', type: 'toggle', span: 3 }
	],
	branches: [
		college,
		{ name: 'department_id', label: 'Department', type: 'select', required: true, options: 'departments' },
		{ name: 'programme_id', label: 'Programme', type: 'select', required: true, options: 'programmes' },
		{ name: 'branch_code', label: 'Branch code', type: 'text', required: true, placeholder: 'e.g. CSE-AI' },
		{ name: 'branch_name', label: 'Branch name', type: 'text', required: true, placeholder: 'e.g. Artificial Intelligence', span: 2 },
		{ name: 'short_name', label: 'Short name', type: 'text' },
		{ name: 'total_intake', label: 'Total intake', type: 'number', required: true, min: 0, max: 1000000, step: 1 },
		{ name: 'duration_years', label: 'Duration (years)', type: 'number', required: true, min: 0.1, max: 20, step: 0.5 },
		{ name: 'total_semesters', label: 'Total semesters', type: 'number', required: true, min: 1, max: 24, step: 1 },
		{ name: 'is_active', label: 'Active branch', type: 'toggle', span: 3 }
	],
	semesters: [
		college,
		{ name: 'branch_id', label: 'Branch', type: 'select', required: true, options: 'branches' },
		{ name: 'semester_number', label: 'Semester number', type: 'number', required: true, min: 1, max: 24, step: 1 },
		{ name: 'semester_name', label: 'Semester name', type: 'text', required: true, placeholder: 'e.g. Semester 1' },
		{ name: 'academic_level', label: 'Academic level', type: 'select', options: 'master_semester_level' },
		{ name: 'is_active', label: 'Active semester', type: 'toggle', span: 3 }
	],
	divisions: [
		college,
		{ name: 'branch_id', label: 'Branch', type: 'select', required: true, options: 'branches' },
		{ name: 'semester_id', label: 'Semester', type: 'select', required: true, options: 'semesters' },
		{ name: 'academic_year_id', label: 'Academic year', type: 'select', required: true, options: 'academic_years' },
		{ name: 'division_code', label: 'Division code', type: 'text', required: true, placeholder: 'e.g. A' },
		{ name: 'division_name', label: 'Division name', type: 'text', required: true, placeholder: 'e.g. Division A' },
		{ name: 'capacity', label: 'Capacity', type: 'number', required: true, min: 1, max: 1000000, step: 1 },
		{ name: 'is_active', label: 'Active division', type: 'toggle', span: 3 }
	],
	subjects: [
		college,
		{ name: 'department_id', label: 'Department', type: 'select', required: true, options: 'departments' },
		{ name: 'subject_code', label: 'Subject code', type: 'text', required: true, placeholder: 'e.g. CS101' },
		{ name: 'subject_name', label: 'Subject name', type: 'text', required: true, placeholder: 'e.g. Data Structures', span: 2 },
		{ name: 'short_name', label: 'Short name', type: 'text' },
		{ name: 'subject_type', label: 'Subject type', type: 'select', required: true, options: 'master_subject_type' },
		{ name: 'subject_category', label: 'Subject category', type: 'select', required: true, options: 'subject_category' },
		{ name: 'elective_group', label: 'Elective group', type: 'text', placeholder: 'Optional group name' },
		{ name: 'credits', label: 'Credits', type: 'number', required: true, min: 0, max: 100, step: 0.5 },
		{ name: 'lecture_hours', label: 'Lecture hours', type: 'number', required: true, min: 0, max: 1000, step: 0.5 },
		{ name: 'tutorial_hours', label: 'Tutorial hours', type: 'number', required: true, min: 0, max: 1000, step: 0.5 },
		{ name: 'practical_hours', label: 'Practical hours', type: 'number', required: true, min: 0, max: 1000, step: 0.5 },
		{ name: 'description', label: 'Description', type: 'textarea', span: 3 },
		{ name: 'is_active', label: 'Active subject', type: 'toggle', span: 3 }
	],
	branch_subjects: [
		college,
		{ name: 'branch_id', label: 'Branch', type: 'select', required: true, options: 'branches' },
		{ name: 'semester_id', label: 'Semester', type: 'select', required: true, options: 'semesters' },
		{
			name: 'subject_id',
			label: 'Subject',
			type: 'select',
			required: true,
			options: 'subjects',
			help: 'Subjects are limited to the branch department within the selected college.'
		},
		{ name: 'subject_type', label: 'Subject type', type: 'select', required: true, options: 'master_subject_type' },
		{ name: 'elective_category', label: 'Elective category', type: 'select', required: true, options: 'subject_category' },
		{ name: 'effective_from', label: 'Effective from', type: 'date', required: true },
		{ name: 'effective_to', label: 'Effective to', type: 'date' },
		{ name: 'is_elective', label: 'Elective subject', type: 'toggle', span: 3 },
		{ name: 'is_active', label: 'Active mapping', type: 'toggle', span: 3 }
	]
};

export const DEFAULT_VALUES: Record<AcademicEntity, Record<string, string | boolean>> = {
	departments: {
		college_id: '',
		department_code: '',
		department_name: '',
		short_name: '',
		department_email: '',
		contact_number: '',
		hod_user_id: '',
		description: '',
		is_active: true
	},
	programmes: {
		college_id: '',
		programme_code: '',
		programme_name: '',
		programme_type: '',
		qualification_level: '',
		duration_years: '4',
		total_semesters: '8',
		regulatory_body: '',
		description: '',
		is_active: true
	},
	branches: {
		college_id: '',
		department_id: '',
		programme_id: '',
		branch_code: '',
		branch_name: '',
		short_name: '',
		total_intake: '0',
		duration_years: '4',
		total_semesters: '8',
		is_active: true
	},
	semesters: {
		college_id: '',
		branch_id: '',
		semester_number: '1',
		semester_name: '',
		academic_level: '',
		is_active: true
	},
	divisions: {
		college_id: '',
		branch_id: '',
		semester_id: '',
		academic_year_id: '',
		division_code: '',
		division_name: '',
		capacity: '60',
		is_active: true
	},
	subjects: {
		college_id: '',
		department_id: '',
		subject_code: '',
		subject_name: '',
		short_name: '',
		subject_type: 'Theory',
		subject_category: 'compulsory',
		elective_group: '',
		credits: '0',
		lecture_hours: '0',
		tutorial_hours: '0',
		practical_hours: '0',
		description: '',
		is_active: true
	},
	branch_subjects: {
		college_id: '',
		branch_id: '',
		semester_id: '',
		subject_id: '',
		subject_type: 'Theory',
		is_elective: false,
		elective_category: 'compulsory',
		effective_from: new Date().toISOString().slice(0, 10),
		effective_to: '',
		is_active: true
	}
};

export function recordToValues(entity: AcademicEntity, record: Record<string, unknown> | null | undefined) {
	const base = { ...DEFAULT_VALUES[entity] };
	if (!record) return base;
	for (const field of ENTITY_FIELDS[entity]) {
		const value = record[field.name];
		if (value === null || value === undefined) continue;
		if (field.type === 'toggle') base[field.name] = Boolean(value);
		else if (field.type === 'date') base[field.name] = String(value).slice(0, 10);
		else base[field.name] = String(value);
	}
	return base;
}
