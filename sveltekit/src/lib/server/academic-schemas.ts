import { z } from 'zod';
import type { AcademicEntity } from '#lib/academic';

const uuid = z.string().uuid('Select a valid record.');
const optionalUuid = z.union([z.literal(''), z.string().uuid()]).optional();
const code = z
	.string()
	.trim()
	.min(1, 'Enter a code.')
	.max(32)
	.regex(/^[A-Za-z0-9._-]+$/, 'Use letters, numbers, dots, underscores, or hyphens only.')
	.transform((value) => value.toUpperCase());
const requiredText = (max: number) => z.string().trim().min(1, 'This field is required.').max(max);
const optionalText = (max: number) => z.string().trim().max(max).optional().default('');
const optionalEmail = z.union([z.literal(''), z.string().trim().email().max(254)]).optional().default('');
const optionalPhone = z
	.string()
	.trim()
	.max(30)
	.regex(/^[+0-9(). -]*$/, 'Enter a valid contact number.')
	.optional()
	.default('');
const number = (min: number, max: number, message: string) =>
	z.coerce.number({ error: message }).min(min, message).max(max, message);
const integer = (min: number, max: number, message: string) =>
	z.coerce.number({ error: message }).int(message).min(min, message).max(max, message);
const active = z.enum(['true', 'false']).optional().default('true');
const date = z
	.union([z.literal(''), z.iso.date()])
	.optional()
	.default('');
const bool = z
	.union([z.boolean(), z.enum(['true', 'false', 'on', 'off'])])
	.optional()
	.transform((value) => value === true || value === 'true' || value === 'on');

export const departmentSchema = z.object({
	college_id: uuid,
	department_code: code,
	department_name: requiredText(160),
	short_name: optionalText(40),
	description: optionalText(4000),
	department_email: optionalEmail,
	contact_number: optionalPhone,
	hod_user_id: optionalUuid,
	is_active: active
});

export const programmeSchema = z.object({
	college_id: uuid,
	programme_code: code,
	programme_name: requiredText(200),
	programme_type: requiredText(80),
	qualification_level: requiredText(80),
	duration_years: number(0.1, 20, 'Enter a duration between 0.1 and 20 years.'),
	total_semesters: integer(1, 24, 'Enter between 1 and 24 semesters.'),
	regulatory_body: optionalText(200),
	description: optionalText(4000),
	is_active: active
});

export const branchSchema = z.object({
	college_id: uuid,
	department_id: uuid,
	programme_id: uuid,
	branch_code: code,
	branch_name: requiredText(200),
	short_name: optionalText(40),
	total_intake: integer(0, 1000000, 'Intake must be a non-negative whole number.'),
	duration_years: number(0.1, 20, 'Enter a duration between 0.1 and 20 years.'),
	total_semesters: integer(1, 24, 'Enter between 1 and 24 semesters.'),
	is_active: active
});

export const semesterSchema = z.object({
	college_id: uuid,
	branch_id: uuid,
	semester_number: integer(1, 24, 'Enter a semester number between 1 and 24.'),
	semester_name: requiredText(120),
	academic_level: optionalText(80),
	is_active: active
});

export const divisionSchema = z
	.object({
		college_id: uuid,
		branch_id: uuid,
		semester_id: uuid,
		academic_year_id: uuid,
		division_code: z
			.string()
			.trim()
			.min(1, 'Enter a division code.')
			.max(20)
			.regex(/^[A-Za-z0-9._-]+$/, 'Use letters, numbers, dots, underscores, or hyphens only.')
			.transform((value) => value.toUpperCase()),
		division_name: requiredText(120),
		capacity: integer(1, 1000000, 'Capacity must be a positive whole number.'),
		is_active: active
	})
	.strict();

export const subjectSchema = z.object({
	college_id: uuid,
	department_id: uuid,
	subject_code: code,
	subject_name: requiredText(200),
	short_name: optionalText(40),
	subject_type: requiredText(80),
	subject_category: z.enum(['compulsory', 'elective', 'open_elective', 'department_elective']),
	elective_group: optionalText(120),
	credits: number(0, 100, 'Credits must be between 0 and 100.'),
	lecture_hours: number(0, 1000, 'Lecture hours cannot be negative.'),
	tutorial_hours: number(0, 1000, 'Tutorial hours cannot be negative.'),
	practical_hours: number(0, 1000, 'Practical hours cannot be negative.'),
	description: optionalText(4000),
	is_active: active
});

export const branchSubjectSchema = z
	.object({
		college_id: uuid,
		branch_id: uuid,
		semester_id: uuid,
		subject_id: uuid,
		subject_type: requiredText(80),
		is_elective: bool,
		elective_category: z.enum(['compulsory', 'elective', 'open_elective', 'department_elective']),
		effective_from: z.iso.date('Choose an effective start date.'),
		effective_to: date,
		is_active: active
	})
	.superRefine((value, context) => {
		if (value.effective_to && value.effective_to < value.effective_from) {
			context.addIssue({
				code: 'custom',
				path: ['effective_to'],
				message: 'The effective end date cannot be before the start date.'
			});
		}
	});

export const academicSchemas = {
	departments: departmentSchema,
	programmes: programmeSchema,
	branches: branchSchema,
	semesters: semesterSchema,
	divisions: divisionSchema,
	subjects: subjectSchema,
	branch_subjects: branchSubjectSchema
} satisfies Record<AcademicEntity, z.ZodType>;

export const academicFormFields: Record<AcademicEntity, readonly string[]> = {
	departments: [
		'college_id',
		'department_code',
		'department_name',
		'short_name',
		'description',
		'department_email',
		'contact_number',
		'hod_user_id',
		'is_active'
	],
	programmes: [
		'college_id',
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
	branches: [
		'college_id',
		'department_id',
		'programme_id',
		'branch_code',
		'branch_name',
		'short_name',
		'total_intake',
		'duration_years',
		'total_semesters',
		'is_active'
	],
	semesters: [
		'college_id',
		'branch_id',
		'semester_number',
		'semester_name',
		'academic_level',
		'is_active'
	],
	divisions: [
		'college_id',
		'branch_id',
		'semester_id',
		'academic_year_id',
		'division_code',
		'division_name',
		'capacity',
		'is_active'
	],
	subjects: [
		'college_id',
		'department_id',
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
	branch_subjects: [
		'college_id',
		'branch_id',
		'semester_id',
		'subject_id',
		'subject_type',
		'is_elective',
		'elective_category',
		'effective_from',
		'effective_to',
		'is_active'
	]
};

export function formValues(formData: FormData, fields: readonly string[]) {
	return Object.fromEntries(
		fields.map((field) => {
			const value = formData.get(field);
			if (field === 'is_elective') return [field, value === null ? false : value];
			return [field, typeof value === 'string' ? value : ''];
		})
	);
}

export const academicListQuerySchema = z.object({
	q: z.string().trim().max(100).optional().default(''),
	status: z.enum(['all', 'active', 'inactive']).default('all'),
	college_id: z.union([z.literal(''), z.string().uuid()]).optional().default(''),
	page: z.coerce.number().int().positive().max(100000).default(1)
});

export type AcademicListFilters = z.infer<typeof academicListQuerySchema>;
