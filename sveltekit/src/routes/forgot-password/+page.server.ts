import { error, fail } from '@sveltejs/kit';
import { PUBLIC_SITE_URL } from '$app/env/public';
import { z } from 'zod';
import type { Actions } from './$types';

const emailSchema = z.string().trim().email('Enter a valid email address.');

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const formData = await request.formData();
		const parsed = emailSchema.safeParse(formData.get('email'));
		if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message });

		if (!PUBLIC_SITE_URL) error(503, 'PUBLIC_SITE_URL must be configured for password recovery.');
		const redirectTo = new URL('/auth/confirm', PUBLIC_SITE_URL).toString();
		const { error: resetError } = await locals.supabase.auth.resetPasswordForEmail(parsed.data, {
			redirectTo
		});
		if (resetError) {
			return fail(400, { error: 'Unable to send a password reset email. Please try again later.' });
		}
		return { sent: true };
	}
};
