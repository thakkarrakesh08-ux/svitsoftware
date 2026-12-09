import { randomUUID } from 'node:crypto';
import { fail, redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { assertSameOrigin, requireSuperAdmin } from './admin';
import {
	collegeProfileValues,
	normalizeOptional,
	removeBrandImage,
	uploadBrandImage,
	validateBrandImage
} from './college-management';
import { activeStateSchema, collegeIdSchema, collegeSchema } from './schemas';

const collegeFields = [
	'college_name',
	'college_code',
	'short_name',
	'college_type',
	'affiliation_name',
	'address_line_1',
	'address_line_2',
	'city',
	'district',
	'state',
	'country',
	'pin_code',
	'official_email',
	'contact_number',
	'alternate_contact_number',
	'website',
	'primary_theme_color',
	'secondary_theme_color',
	'principal_user_id',
	'establishment_date',
	'is_active'
] as const;

function collegeFormValues(formData: FormData) {
	return Object.fromEntries(
		collegeFields.map((field) => {
			const value = formData.get(field);
			return [field, typeof value === 'string' ? value : ''];
		})
	);
}

function parseCollegeForm(formData: FormData) {
	return collegeSchema.safeParse(collegeFormValues(formData));
}

async function validatePrincipal(
	supabase: Awaited<ReturnType<typeof requireSuperAdmin>>['supabase'],
	principalUserId: string | null,
	universityId: string,
	collegeId: string
) {
	if (!principalUserId) return true;
	const roleResult = await supabase
		.from('user_roles')
		.select('id')
		.eq('user_id', principalUserId)
		.eq('university_id', universityId)
		.eq('college_id', collegeId)
		.eq('role', 'principal')
		.eq('is_active', true)
		.limit(1)
		.maybeSingle();
	if (roleResult.error) return roleResult.error.message;
	if (!roleResult.data) return false;

	const profileResult = await supabase
		.from('profiles')
		.select('id')
		.eq('id', principalUserId)
		.eq('is_active', true)
		.maybeSingle();
	if (profileResult.error) return profileResult.error.message;
	return Boolean(profileResult.data);
}

async function cleanupUploadedImage(
	supabase: Awaited<ReturnType<typeof requireSuperAdmin>>['supabase'],
	path: string | null
) {
	const cleanupError = await removeBrandImage(supabase, path);
	if (cleanupError) {
		console.error(`Unable to remove unreferenced college logo "${path}": ${cleanupError}`);
		return ` The uploaded image also needs cleanup (${path}).`;
	}
	return '';
}

export async function createCollegeAction(event: RequestEvent) {
	assertSameOrigin(event);
	const context = await requireSuperAdmin(event);
	const formData = await event.request.formData();
	const parsed = parseCollegeForm(formData);
	if (!parsed.success) {
		return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the college details.' });
	}
	const principalUserId = normalizeOptional(parsed.data.principal_user_id);
	if (principalUserId) {
		return fail(400, { error: 'Assign a Principal after the college has an active Principal membership.' });
	}

	const imageResult = await validateBrandImage(formData.get('logo'));
	if (!imageResult.ok) return fail(400, { error: imageResult.message });

	const id = randomUUID();
	let logoPath: string | null = null;
	if (imageResult.image) {
		const uploadResult = await uploadBrandImage(
			context.supabase,
			`${context.university.id}/${id}`,
			imageResult.image
		);
		if ('error' in uploadResult) {
			console.error(`Unable to upload college logo: ${uploadResult.error}`);
			return fail(502, { error: 'Unable to upload the logo. Check the image and try again.' });
		}
		logoPath = uploadResult.path;
	}

	const values = collegeProfileValues(parsed.data, logoPath);
	const { error: insertError } = await context.supabase.from('colleges').insert({
		id,
		university_id: context.university.id,
		...values
	});
	if (insertError) {
		const cleanupMessage = await cleanupUploadedImage(context.supabase, logoPath);
		if (insertError.code === '23505') {
			return fail(409, { error: `A college with this code already exists.${cleanupMessage}` });
		}
		console.error(`Unable to add college: ${insertError.message}`);
		return fail(500, {
			error: `Unable to add college. Verify the form and database migration.${cleanupMessage}`
		});
	}
	redirect(303, `/admin/colleges/${id}?success=created`);
}

export async function updateCollegeAction(event: RequestEvent) {
	assertSameOrigin(event);
	const context = await requireSuperAdmin(event);
	const formData = await event.request.formData();
	const id = collegeIdSchema.safeParse(formData.get('id'));
	const parsed = parseCollegeForm(formData);
	if (!id.success) return fail(400, { error: 'Invalid college identifier.' });
	if (!parsed.success) {
		return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the college details.' });
	}

	const currentResult = await context.supabase
		.from('colleges')
		.select('id, logo_path')
		.eq('id', id.data)
		.eq('university_id', context.university.id)
		.maybeSingle();
	if (currentResult.error) {
		console.error(`Unable to load college for update: ${currentResult.error.message}`);
		return fail(503, { error: 'Unable to load this college. Please try again.' });
	}
	if (!currentResult.data) return fail(404, { error: 'College not found in this university.' });

	const principalUserId = normalizeOptional(parsed.data.principal_user_id);
	const principalIsValid = await validatePrincipal(
		context.supabase,
		principalUserId,
		context.university.id,
		id.data
	);
	if (typeof principalIsValid === 'string') {
		console.error(`Unable to verify Principal membership: ${principalIsValid}`);
		return fail(503, { error: 'Unable to verify the selected Principal. Please try again.' });
	}
	if (!principalIsValid) {
		return fail(400, {
			error: 'The selected user must have an active Principal role in this university and college.'
		});
	}

	const imageResult = await validateBrandImage(formData.get('logo'));
	if (!imageResult.ok) return fail(400, { error: imageResult.message });
	const removeLogo = formData.get('remove_logo') === 'true';
	let logoPath = currentResult.data.logo_path as string | null;
	let newlyUploadedPath: string | null = null;
	if (imageResult.image) {
		const uploadResult = await uploadBrandImage(
			context.supabase,
			`${context.university.id}/${id.data}`,
			imageResult.image
		);
		if ('error' in uploadResult) {
			console.error(`Unable to upload college logo: ${uploadResult.error}`);
			return fail(502, { error: 'Unable to upload the logo. Check the image and try again.' });
		}
		logoPath = uploadResult.path;
		newlyUploadedPath = uploadResult.path;
	} else if (removeLogo) {
		logoPath = null;
	}

	const { data, error: updateError } = await context.supabase
		.from('colleges')
		.update(collegeProfileValues(parsed.data, logoPath))
		.eq('id', id.data)
		.eq('university_id', context.university.id)
		.select('id')
		.maybeSingle();
	if (updateError || !data) {
		const cleanupMessage = await cleanupUploadedImage(context.supabase, newlyUploadedPath);
		if (updateError?.code === '23505') {
			return fail(409, { error: `A college with this code already exists.${cleanupMessage}` });
		}
		if (updateError) {
			console.error(`Unable to update college: ${updateError.message}`);
			return fail(500, { error: `Unable to update college.${cleanupMessage}` });
		}
		return fail(404, { error: 'College not found in this university.' });
	}

	let warning = '';
	if (logoPath !== currentResult.data.logo_path && currentResult.data.logo_path) {
		const cleanupError = await removeBrandImage(context.supabase, currentResult.data.logo_path);
		if (cleanupError) {
			console.error(`Unable to remove replaced college logo "${currentResult.data.logo_path}": ${cleanupError}`);
			warning = '&warning=logo-cleanup';
		}
	}
	redirect(303, `/admin/colleges/${id.data}/edit?success=updated${warning}`);
}

export async function setCollegeActiveAction(event: RequestEvent) {
	assertSameOrigin(event);
	const context = await requireSuperAdmin(event);
	const formData = await event.request.formData();
	const id = collegeIdSchema.safeParse(formData.get('id'));
	const nextActive = activeStateSchema.safeParse(formData.get('next_active'));
	if (!id.success || !nextActive.success) return fail(400, { error: 'Invalid college status request.' });

	const { data, error: updateError } = await context.supabase
		.from('colleges')
		.update({ is_active: nextActive.data === 'true' })
		.eq('id', id.data)
		.eq('university_id', context.university.id)
		.select('id')
		.maybeSingle();
	if (updateError) {
		console.error(`Unable to change college status: ${updateError.message}`);
		return fail(500, { error: 'Unable to change college status.' });
	}
	if (!data) return fail(404, { error: 'College not found in this university.' });
	redirect(
		303,
		`/admin/colleges${formData.get('return_to') === 'detail' ? `/${id.data}` : ''}?success=${nextActive.data === 'true' ? 'activated' : 'deactivated'}`
	);
}
