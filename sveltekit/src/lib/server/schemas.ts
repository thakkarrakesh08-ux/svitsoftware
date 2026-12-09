import { z } from 'zod';

const optionalHttpUrl = z.union([
	z.literal(''),
	z
		.string()
		.trim()
		.url()
		.max(2048)
		.refine((value) => /^https?:\/\//i.test(value), 'Use an HTTP or HTTPS website URL.')
]);

export const collegeSchema = z.object({
	college_name: z.string().trim().min(2, 'Enter a college name.').max(160),
	college_code: z
		.string()
		.trim()
		.min(2, 'Enter a college code.')
		.max(32)
		.regex(/^[A-Za-z0-9-]+$/, 'Use letters, numbers, and hyphens only.')
		.transform((value) => value.toUpperCase()),
	short_name: z.string().trim().max(40).optional(),
	college_type: z.string().trim().max(80).optional(),
	affiliation_name: z.string().trim().max(200).optional(),
	address_line_1: z.string().trim().max(200).optional(),
	address_line_2: z.string().trim().max(200).optional(),
	city: z.string().trim().max(100).optional(),
	district: z.string().trim().max(100).optional(),
	state: z.string().trim().max(100).optional(),
	country: z.string().trim().max(100).optional(),
	pin_code: z
		.string()
		.trim()
		.max(16)
		.regex(/^([A-Za-z0-9 -]{3,16})?$/, 'Enter a valid PIN or postal code.')
		.optional(),
	official_email: z.union([z.literal(''), z.string().trim().email().max(254)]).optional(),
	contact_number: z
		.string()
		.trim()
		.max(30)
		.regex(/^[+0-9(). -]*$/, 'Enter a valid contact number.')
		.optional(),
	alternate_contact_number: z
		.string()
		.trim()
		.max(30)
		.regex(/^[+0-9(). -]*$/, 'Enter a valid alternate contact number.')
		.optional(),
	website: optionalHttpUrl.optional(),
	primary_theme_color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Choose a valid primary hex color.'),
	secondary_theme_color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Choose a valid secondary hex color.'),
	principal_user_id: z.union([z.literal(''), z.string().uuid()]).optional(),
	establishment_date: z.union([z.literal(''), z.iso.date()]).optional(),
	is_active: z.enum(['true', 'false']).optional()
});

export const universitySchema = z.object({
	name: z.string().trim().min(2, 'Enter a university name.').max(200),
	code: z
		.string()
		.trim()
		.min(2, 'Enter a university code.')
		.max(32)
		.regex(/^[A-Za-z0-9-]+$/, 'Use letters, numbers, and hyphens only.')
		.transform((value) => value.toUpperCase()),
	address_line_1: z.string().trim().max(200).optional(),
	address_line_2: z.string().trim().max(200).optional(),
	city: z.string().trim().max(100).optional(),
	state: z.string().trim().max(100).optional(),
	country: z.string().trim().max(100).optional(),
	pin_code: z
		.string()
		.trim()
		.max(16)
		.regex(/^([A-Za-z0-9 -]{3,16})?$/, 'Enter a valid PIN or postal code.')
		.optional(),
	official_email: z.union([z.literal(''), z.string().trim().email().max(254)]).optional(),
	contact_number: z
		.string()
		.trim()
		.max(30)
		.regex(/^[+0-9(). -]*$/, 'Enter a valid contact number.')
		.optional(),
	website: optionalHttpUrl.optional(),
	establishment_date: z.union([z.literal(''), z.iso.date()]).optional(),
	description: z.string().trim().max(4000).optional(),
	primary_theme_color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Choose a valid primary hex color.'),
	secondary_theme_color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Choose a valid secondary hex color.'),
	is_active: z.enum(['true', 'false'])
});

export const collegeIdSchema = z.string().uuid('Invalid college identifier.');

export const activeStateSchema = z.enum(['true', 'false']);
export const collegeListQuerySchema = z.object({
	q: z.string().trim().max(100).optional().default(''),
	status: z.enum(['all', 'active', 'inactive']).default('all'),
	city: z.string().trim().max(100).optional().default(''),
	page: z.coerce.number().int().positive().max(100000).default(1),
	sort: z.enum(['name', 'code', 'created']).default('name'),
	direction: z.enum(['asc', 'desc']).default('asc')
});
