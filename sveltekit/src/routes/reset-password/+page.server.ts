import { error, fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import type { Actions, PageServerLoad } from './$types';
import { describeAuthError, isUnauthenticatedAuthError } from '../../lib/server/auth-session';

const passwordSchema = z
	.object({
		password: z.string().min(12, 'Use at least 12 characters for your new password.'),
		confirmPassword: z.string()
	})
	.refine((value) => value.password === value.confirmPassword, {
		message: 'The passwords do not match.',
		path: ['confirmPassword']
	});

export const load: PageServerLoad = async ({ locals }) => {
	const { data, error: authError } = await locals.supabase.auth.getUser();
	if (authError && !isUnauthenticatedAuthError(authError)) {
		console.error(`Unable to verify Supabase session: ${describeAuthError(authError)}`);
		error(503, 'Unable to verify the Supabase session.');
	}
	if (!data.user) redirect(303, '/forgot-password');
	return {};
};

export const actions: Actions = {
	default: async ({ request, locals, cookies }) => {
		const formData = await request.formData();
		const parsed = passwordSchema.safeParse({
			password: formData.get('password'),
			confirmPassword: formData.get('confirmPassword')
		});
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check your new password.' });
		}

		const { error: updateError } = await locals.supabase.auth.updateUser({
			password: parsed.data.password
		});
		if (updateError) return fail(400, { error: 'Unable to update the password. Request a new reset link.' });

		const { error: signOutError } = await locals.supabase.auth.signOut();
		if (signOutError) return fail(500, { error: 'Password changed, but the session could not be closed. Sign out manually.' });
		cookies.delete('edutrack-role-assignment', { path: '/' });
		redirect(303, '/login?passwordUpdated=1');
	}
};
