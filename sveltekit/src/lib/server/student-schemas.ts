import { z } from 'zod';
import { STUDENT_BLOOD_GROUPS, STUDENT_CATEGORIES, STUDENT_STATUSES } from '#lib/students';

const uuid = z.string().uuid('Select a valid record.');
const optionalUuid = z
	.union([z.literal(''), z.string().uuid()])
	.optional()
	.default('');
const requiredText = (max: number) => z.string().trim().min(1, 'This field is required.').max(max);
const optionalText = (max: number) => z.string().trim().max(max).optional().default('');
const optionalEmail = z
	.union([z.literal(''), z.string().trim().email('Enter a valid email address.').max(254)])
	.optional()
	.default('');
const optionalPhone = z
	.string()
	.trim()
	.max(30)
	.regex(/^[+0-9(). -]*$/, 'Enter a valid contact number.')
	.optional()
	.default('');
const optionalDate = z.union([z.literal(''), z.iso.date()]).optional().default('');
const optionalInt = z
	.union([z.literal(''), z.coerce.number().int().min(1900).max(2200)])
	.optional()
	.default('');
const optionalNumber = z
	.union([z.literal(''), z.coerce.number().min(0).max(1000000000)])
	.optional()
	.default('');
const optionalPercent = z
	.union([z.literal(''), z.coerce.number().min(0).max(100)])
	.optional()
	.default('');
const statusEnum = z.enum(STUDENT_STATUSES.map((item) => item.value) as [string, ...string[]]);
const genderEnum = z.enum(['', 'male', 'female', 'other', 'prefer_not_to_say']).optional().default('');
const bloodGroupEnum = z
	.union([z.literal(''), z.enum(STUDENT_BLOOD_GROUPS as unknown as [string, ...string[]])])
	.optional()
	.default('');
const categoryEnum = z
	.union([z.literal(''), z.enum(STUDENT_CATEGORIES as unknown as [string, ...string[]])])
	.optional()
	.default('');
const optionalUrl = z
	.union([z.literal(''), z.string().trim().max(500)])
	.optional()
	.default('');

const studentCore = {
	full_name: requiredText(160),
	date_of_birth: optionalDate,
	gender: genderEnum,
	blood_group: bloodGroupEnum,
	category: categoryEnum,
	religion: optionalText(80),
	nationality: optionalText(80),
	aadhaar_number: z
		.string()
		.trim()
		.regex(/^[0-9 -]{0,20}$/, 'Enter a valid Aadhaar number.')
		.optional()
		.default(''),
	personal_email: optionalEmail,
	mobile_number: optionalPhone,
	alternate_mobile: optionalPhone,
	college_id: uuid,
	department_id: optionalUuid,
	programme_id: optionalUuid,
	branch_id: uuid,
	current_semester_id: optionalUuid,
	current_division_id: optionalUuid,
	academic_year_id: optionalUuid,
	enrollment_number: optionalText(60),
	roll_number: requiredText(40),
	student_code: z
		.string()
		.trim()
		.max(40)
		.regex(/^[A-Za-z0-9._-]*$/, 'Use letters, numbers, dots, underscores or hyphens.')
		.optional()
		.default(''),
	admission_date: optionalDate,
	admission_year: optionalInt,
	status: statusEnum.optional().default('active'),
	remarks: optionalText(2000)
} as const;

export const studentRegistrationSchema = z.object({
	...studentCore,
	address_line_1: optionalText(250),
	address_line_2: optionalText(250),
	city: optionalText(120),
	district: optionalText(120),
	state: optionalText(120),
	country: optionalText(120),
	pin_code: z
		.string()
		.trim()
		.regex(/^[A-Za-z0-9 -]{0,12}$/, 'Enter a valid PIN code.')
		.optional()
		.default(''),
	guardian_relation: optionalText(60),
	guardian_full_name: optionalText(160),
	guardian_occupation: optionalText(120),
	guardian_qualification: optionalText(120),
	guardian_annual_income: optionalNumber,
	guardian_email: optionalEmail,
	guardian_mobile: optionalPhone,
	guardian_alternate_mobile: optionalPhone,
	guardian_address: optionalText(500),
	admission_number: optionalText(60),
	admission_type: optionalText(60),
	quota: optionalText(60),
	entrance_exam: optionalText(120),
	entrance_roll_number: optionalText(60),
	entrance_score: optionalNumber,
	previous_institution: optionalText(200),
	previous_board: optionalText(120),
	previous_percentage: optionalPercent,
	admission_status: z.enum(['', 'provisional', 'confirmed', 'cancelled', 'waitlisted']).optional().default('confirmed'),
	photo_path: optionalUrl
});

export const studentEditSchema = z.object(studentCore);

export const studentStatusSchema = z.object({
	student_ids: z
		.string()
		.trim()
		.min(1, 'Select at least one student.')
		.transform((value) => value.split(',').map((part) => part.trim()).filter(Boolean)),
	status: statusEnum,
	reason: optionalText(500),
	effective_date: optionalDate
});

export const promotionSchema = z.object({
	student_ids: z
		.string()
		.trim()
		.min(1, 'Select at least one student.')
		.transform((value) => value.split(',').map((part) => part.trim()).filter(Boolean)),
	target_semester_id: uuid,
	target_division_id: optionalUuid,
	target_academic_year_id: optionalUuid,
	effective_date: optionalDate,
	remarks: optionalText(500)
});

export const transferSchema = z.object({
	student_ids: z
		.string()
		.trim()
		.min(1, 'Select at least one student.')
		.transform((value) => value.split(',').map((part) => part.trim()).filter(Boolean)),
	target_college_id: uuid,
	target_branch_id: uuid,
	target_semester_id: uuid,
	target_division_id: optionalUuid,
	target_academic_year_id: optionalUuid,
	effective_date: optionalDate,
	reason: optionalText(500)
});

export const documentUploadSchema = z.object({
	document_type: requiredText(60),
	document_name: requiredText(200),
	remarks: optionalText(500)
});

export type StudentRegistrationValues = z.infer<typeof studentRegistrationSchema>;

export const studentFormFields = [
	...Object.keys(studentCore),
	'address_line_1',
	'address_line_2',
	'city',
	'district',
	'state',
	'country',
	'pin_code',
	'guardian_relation',
	'guardian_full_name',
	'guardian_occupation',
	'guardian_qualification',
	'guardian_annual_income',
	'guardian_email',
	'guardian_mobile',
	'guardian_alternate_mobile',
	'guardian_address',
	'admission_number',
	'admission_type',
	'quota',
	'entrance_exam',
	'entrance_roll_number',
	'entrance_score',
	'previous_institution',
	'previous_board',
	'previous_percentage',
	'admission_status',
	'photo_path'
] as const;

export const studentEditFields = Object.keys(studentCore) as Array<keyof typeof studentCore>;

export function formValues(
	formData: FormData,
	fields: readonly string[]
): Record<string, string> {
	const values: Record<string, string> = {};
	for (const field of fields) {
		const value = formData.get(field);
		values[field] = typeof value === 'string' ? value : '';
	}
	return values;
}
