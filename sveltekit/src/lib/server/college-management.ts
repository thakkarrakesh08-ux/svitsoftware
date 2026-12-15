import { randomUUID } from 'node:crypto';
import { error } from '@sveltejs/kit';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { collegeListQuerySchema, collegeSchema } from './schemas';

export const MAX_BRAND_IMAGE_BYTES = 5 * 1024 * 1024;
export const SIGNED_IMAGE_LIFETIME_SECONDS = 60 * 60;

const collegeThemeSchema = z.object({
	primary_theme_color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
	secondary_theme_color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
	logo_path: z.string().nullable()
});

export const collegeRecordSchema = z.object({
	id: z.string().uuid(),
	university_id: z.string().uuid(),
	college_name: z.string(),
	college_code: z.string(),
	short_name: z.string().nullable(),
	college_type: z.string().nullable(),
	affiliation_name: z.string().nullable(),
	address_line_1: z.string().nullable(),
	address_line_2: z.string().nullable(),
	city: z.string().nullable(),
	district: z.string().nullable(),
	state: z.string().nullable(),
	country: z.string().nullable(),
	pin_code: z.string().nullable(),
	official_email: z.string().nullable(),
	contact_number: z.string().nullable(),
	alternate_contact_number: z.string().nullable(),
	website: z.string().nullable(),
	logo_path: z.string().nullable(),
	primary_theme_color: z.string(),
	secondary_theme_color: z.string(),
	principal_user_id: z.string().uuid().nullable(),
	establishment_date: z.string().nullable(),
	is_active: z.boolean(),
	created_at: z.string(),
	updated_at: z.string(),
	created_by: z.string().uuid().nullable(),
	updated_by: z.string().uuid().nullable()
});

export async function getCollegeRecord(supabase: SupabaseClient, universityId: string, collegeId: string) {
	const result = await supabase
		.from('colleges')
		.select('*')
		.eq('id', collegeId)
		.eq('university_id', universityId)
		.maybeSingle();
	if (result.error) error(503, `Unable to load college: ${result.error.message}`);
	if (!result.data) error(404, 'College not found in this university.');
	const parsed = collegeRecordSchema.safeParse(result.data);
	if (!parsed.success) error(500, 'College information has an unexpected format.');
	return parsed.data;
}

export type CollegeListFilters = z.infer<typeof collegeListQuerySchema>;

export async function listCollegePrincipals(
	supabase: SupabaseClient,
	universityId: string,
	collegeId: string
) {
	const rolesResult = await supabase
		.from('user_roles')
		.select('user_id')
		.eq('university_id', universityId)
		.eq('college_id', collegeId)
		.eq('role', 'principal')
		.eq('is_active', true);
	if (rolesResult.error) error(503, `Unable to load Principal memberships: ${rolesResult.error.message}`);
	const ids = [...new Set(rolesResult.data.map((role) => role.user_id))];
	if (!ids.length) return [];

	const profilesResult = await supabase
		.from('profiles')
		.select('id, full_name, email')
		.eq('is_active', true)
		.in('id', ids)
		.order('full_name', { ascending: true });
	if (profilesResult.error) error(503, `Unable to load Principal profiles: ${profilesResult.error.message}`);
	return profilesResult.data;
}

export function parseCollegeListFilters(searchParams: URLSearchParams): CollegeListFilters {
	const search = searchParams.get('q') ?? '';
	const safeSearch = search.replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim();
	return collegeListQuerySchema.parse({
		q: safeSearch,
		status: searchParams.get('status') ?? 'all',
		city: searchParams.get('city') ?? '',
		page: searchParams.get('page') ?? '1',
		sort: searchParams.get('sort') ?? 'name',
		direction: searchParams.get('direction') ?? 'asc'
	});
}

export function normalizeOptional(value: string | undefined) {
	const trimmed = value?.trim();
	return trimmed ? trimmed : null;
}

export function collegeProfileValues(
	values: z.infer<typeof collegeSchema>,
	logoPath: string | null
) {
	return {
		college_name: values.college_name,
		college_code: values.college_code,
		short_name: normalizeOptional(values.short_name),
		college_type: normalizeOptional(values.college_type),
		affiliation_name: normalizeOptional(values.affiliation_name),
		address_line_1: normalizeOptional(values.address_line_1),
		address_line_2: normalizeOptional(values.address_line_2),
		city: normalizeOptional(values.city),
		district: normalizeOptional(values.district),
		state: normalizeOptional(values.state),
		country: normalizeOptional(values.country),
		pin_code: normalizeOptional(values.pin_code),
		official_email: normalizeOptional(values.official_email),
		contact_number: normalizeOptional(values.contact_number),
		alternate_contact_number: normalizeOptional(values.alternate_contact_number),
		website: normalizeOptional(values.website),
		primary_theme_color: values.primary_theme_color.toUpperCase(),
		secondary_theme_color: values.secondary_theme_color.toUpperCase(),
		theme_color: values.primary_theme_color.toUpperCase(),
		principal_user_id: normalizeOptional(values.principal_user_id),
		establishment_date: normalizeOptional(values.establishment_date),
		is_active: values.is_active !== 'false',
		logo_path: logoPath,
		logo_url: logoPath
	};
}

export function sniffImageMime(bytes: Uint8Array): { mimeType: string; extension: string } | null {
	if (
		bytes.length >= 8 &&
		bytes[0] === 0x89 &&
		bytes[1] === 0x50 &&
		bytes[2] === 0x4e &&
		bytes[3] === 0x47 &&
		bytes[4] === 0x0d &&
		bytes[5] === 0x0a &&
		bytes[6] === 0x1a &&
		bytes[7] === 0x0a
	) {
		return { mimeType: 'image/png', extension: 'png' };
	}
	if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
		return { mimeType: 'image/jpeg', extension: 'jpg' };
	}
	if (
		bytes.length >= 12 &&
		bytes[0] === 0x52 &&
		bytes[1] === 0x49 &&
		bytes[2] === 0x46 &&
		bytes[3] === 0x46 &&
		bytes[8] === 0x57 &&
		bytes[9] === 0x45 &&
		bytes[10] === 0x42 &&
		bytes[11] === 0x50
	) {
		return { mimeType: 'image/webp', extension: 'webp' };
	}
	return null;
}

export type ValidatedImage = {
	file: File;
	mimeType: string;
	extension: string;
};

export async function validateBrandImage(value: FormDataEntryValue | null): Promise<
	| { ok: true; image: ValidatedImage | null }
	| { ok: false; message: string }
> {
	if (value === null || (value instanceof File && value.size === 0 && !value.name)) {
		return { ok: true, image: null };
	}
	if (!(value instanceof File)) return { ok: false, message: 'Select a valid image file.' };
	if (value.size > MAX_BRAND_IMAGE_BYTES) {
		return { ok: false, message: 'Logo files must be 5 MB or smaller.' };
	}

	const bytes = new Uint8Array(await value.arrayBuffer());
	const detected = sniffImageMime(bytes);
	if (!detected || value.type !== detected.mimeType) {
		return { ok: false, message: 'Choose a genuine PNG, JPG, JPEG, or WebP image.' };
	}
	return { ok: true, image: { file: value, ...detected } };
}

export async function uploadBrandImage(
	supabase: SupabaseClient,
	pathPrefix: string,
	image: ValidatedImage
): Promise<{ path: string } | { error: string }> {
	const path = `${pathPrefix}/${randomUUID()}.${image.extension}`;
	const { error: uploadError } = await supabase.storage
		.from('college-assets')
		.upload(path, image.file, {
			contentType: image.mimeType,
			cacheControl: '3600',
			upsert: false
		});
	if (uploadError) return { error: uploadError.message };
	return { path };
}

export async function removeBrandImage(
	supabase: SupabaseClient,
	path: string | null
): Promise<string | null> {
	if (!path) return null;
	const { error: removeError } = await supabase.storage.from('college-assets').remove([path]);
	return removeError?.message ?? null;
}

export async function signedLogoUrl(
	supabase: SupabaseClient,
	path: string | null
): Promise<string | null> {
	if (!path) return null;
	const { data, error: signedUrlError } = await supabase.storage
		.from('college-assets')
		.createSignedUrl(path, SIGNED_IMAGE_LIFETIME_SECONDS);
	if (signedUrlError) {
		console.warn(`Unable to access the private logo: ${signedUrlError.message}`);
		return null;
	}
	return data.signedUrl;
}

export async function loadCollegeTheme(supabase: SupabaseClient, collegeId: string) {
	const { data, error: queryError } = await supabase
		.from('colleges')
		.select('id, primary_theme_color, secondary_theme_color, logo_path')
		.eq('id', collegeId)
		.maybeSingle();
	if (queryError) error(503, `Unable to load college branding: ${queryError.message}`);
	if (!data) error(404, 'College not found in this workspace.');

	const parsed = collegeThemeSchema.safeParse(data);
	if (!parsed.success) error(500, 'College branding has an unexpected format.');
	return {
		collegeId,
		primaryColor: parsed.data.primary_theme_color,
		secondaryColor: parsed.data.secondary_theme_color,
		logoPath: parsed.data.logo_path,
		logoUrl: await signedLogoUrl(supabase, parsed.data.logo_path),
		style: `--college-primary:${parsed.data.primary_theme_color};--college-secondary:${parsed.data.secondary_theme_color}`
	};
}
