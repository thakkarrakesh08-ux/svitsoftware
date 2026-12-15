import { fail, redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { assertSameOrigin, requireSuperAdmin, ROLE_COOKIE } from './admin';
import { isUnauthenticatedAuthError } from './auth-session';
import {
	normalizeOptional,
	removeBrandImage,
	uploadBrandImage,
	validateBrandImage
} from './college-management';
import { universitySchema } from './schemas';
import { clearSupabaseAuthCookies } from './supabase';

const universityFields = [
	'name',
	'code',
	'address_line_1',
	'address_line_2',
	'city',
	'state',
	'country',
	'pin_code',
	'official_email',
	'contact_number',
	'website',
	'establishment_date',
	'description',
	'primary_theme_color',
	'secondary_theme_color',
	'is_active'
] as const;

export async function saveUniversityAction(event: RequestEvent) {
	assertSameOrigin(event);
	const context = await requireSuperAdmin(event);
	const formData = await event.request.formData();
	const values = Object.fromEntries(
		universityFields.map((field) => {
			const value = formData.get(field);
			return [field, typeof value === 'string' ? value : ''];
		})
	);
	const parsed = universitySchema.safeParse(values);
	if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check the university details.' });
	if (parsed.data.is_active === 'false' && formData.get('confirm_deactivation') !== 'true') {
		return fail(400, { error: 'Confirm deactivating the university. This pauses sign-in for every member.' });
	}

	const imageResult = await validateBrandImage(formData.get('logo'));
	if (!imageResult.ok) return fail(400, { error: imageResult.message });
	const { data: current, error: currentError } = await context.supabase
		.from('universities')
		.select('logo_path')
		.eq('id', context.university.id)
		.maybeSingle();
	if (currentError) {
		console.error(`Unable to load current university profile: ${currentError.message}`);
		return fail(503, { error: 'Unable to load the existing university profile.' });
	}
	if (!current) return fail(404, { error: 'University profile not found.' });

	const removeLogo = formData.get('remove_logo') === 'true';
	let logoPath = current.logo_path as string | null;
	let newlyUploadedPath: string | null = null;
	if (imageResult.image) {
		const uploadResult = await uploadBrandImage(
			context.supabase,
			`universities/${context.university.id}`,
			imageResult.image
		);
		if ('error' in uploadResult) {
			console.error(`Unable to upload university logo: ${uploadResult.error}`);
			return fail(502, { error: 'Unable to upload the logo. Check the image and try again.' });
		}
		logoPath = uploadResult.path;
		newlyUploadedPath = uploadResult.path;
	} else if (removeLogo) {
		logoPath = null;
	}

	const { data, error: updateError } = await context.supabase
		.from('universities')
		.update({
			name: parsed.data.name,
			code: parsed.data.code,
			address_line_1: normalizeOptional(parsed.data.address_line_1),
			address_line_2: normalizeOptional(parsed.data.address_line_2),
			city: normalizeOptional(parsed.data.city),
			state: normalizeOptional(parsed.data.state),
			country: normalizeOptional(parsed.data.country),
			pin_code: normalizeOptional(parsed.data.pin_code),
			official_email: normalizeOptional(parsed.data.official_email),
			contact_number: normalizeOptional(parsed.data.contact_number),
			website: normalizeOptional(parsed.data.website),
			establishment_date: normalizeOptional(parsed.data.establishment_date),
			description: normalizeOptional(parsed.data.description),
			primary_theme_color: parsed.data.primary_theme_color.toUpperCase(),
			secondary_theme_color: parsed.data.secondary_theme_color.toUpperCase(),
			is_active: parsed.data.is_active === 'true',
			logo_path: logoPath
		})
		.eq('id', context.university.id)
		.select('id')
		.maybeSingle();
	if (updateError || !data) {
		if (newlyUploadedPath) {
			const cleanupError = await removeBrandImage(context.supabase, newlyUploadedPath);
			if (cleanupError) console.error(`Unable to remove unreferenced university logo "${newlyUploadedPath}": ${cleanupError}`);
		}
		if (updateError?.code === '23505') return fail(409, { error: 'That university code is already in use.' });
		if (updateError) {
			console.error(`Unable to save university profile: ${updateError.message}`);
			return fail(500, { error: 'Unable to save the university profile.' });
		}
		return fail(404, { error: 'University profile not found.' });
	}

	let warning = '';
	if (logoPath !== current.logo_path && current.logo_path) {
		const cleanupError = await removeBrandImage(context.supabase, current.logo_path);
		if (cleanupError) {
			console.error(`Unable to remove replaced university logo "${current.logo_path}": ${cleanupError}`);
			warning = '&warning=logo-cleanup';
		}
	}
	redirect(303, `/university?success=updated${warning}`);
}

export async function deleteUniversityAction(event: RequestEvent) {
	assertSameOrigin(event);
	const context = await requireSuperAdmin(event);
	const formData = await event.request.formData();
	const confirmName = formData.get('confirm_name');
	if (typeof confirmName !== 'string' || confirmName.trim() !== context.university.name) {
		return fail(400, {
			error: 'Type the exact university name to confirm permanent deletion.'
		});
	}

	const logoPath = context.university.logo_path;
	const { data, error: deleteError } = await context.supabase
		.from('universities')
		.delete()
		.eq('id', context.university.id)
		.select('id')
		.maybeSingle();
	if (deleteError) {
		console.error(`Unable to delete university profile: ${deleteError.message}`);
		if (deleteError.code === '23503') {
			return fail(409, {
				error:
					'This university cannot be deleted because related records still reference it. Remove dependent records first, or deactivate the university instead.'
			});
		}
		return fail(500, { error: 'Unable to delete the university profile. Please try again.' });
	}
	if (!data) return fail(404, { error: 'University profile not found.' });

	const cleanupError = await removeBrandImage(context.supabase, logoPath);
	if (cleanupError) {
		console.error(`Unable to remove deleted university logo "${logoPath}": ${cleanupError}`);
	}

	const { error: signOutError } = await event.locals.supabase.auth.signOut();
	if (signOutError && !isUnauthenticatedAuthError(signOutError)) {
		console.error(`Unable to end session after university deletion: ${signOutError.message}`);
	}
	if (signOutError) clearSupabaseAuthCookies(event.cookies);
	event.cookies.delete(ROLE_COOKIE, { path: '/' });
	redirect(303, '/login?reason=university-deleted');
}
