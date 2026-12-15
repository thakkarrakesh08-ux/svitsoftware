import { error, fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import type { Actions, PageServerLoad } from './$types';
import { describeAuthError, isUnauthenticatedAuthError } from '../../lib/server/auth-session';

const loginSchema = z.object({
	email: z.string().trim().email('Enter a valid email address.'),
	password: z.string().min(1, 'Enter your password.')
});

function safeDestination(value: FormDataEntryValue | null): string {
	if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) {
		return '/dashboard';
	}
	return value;
}

export const load: PageServerLoad = async ({ locals, url }) => {
	const { data, error: sessionError } = await locals.supabase.auth.getUser();
	if (sessionError && !isUnauthenticatedAuthError(sessionError)) {
		console.error(`Unable to verify Supabase session: ${describeAuthError(sessionError)}`);
		error(503, 'Unable to verify the Supabase session.');
	}
	if (data.user) redirect(303, '/dashboard');
	const reason = url.searchParams.get('reason');
	const notice =
		reason === 'university-deleted'
			? 'University profile deleted. Sign in with another provisioned account if you need access.'
			: '';
	return { redirectTo: safeDestination(url.searchParams.get('redirectTo')), notice };
};

export const actions: Actions = {
	default: async ({ request, locals, url }) => {
		const formData = await request.formData();
		const redirectTo = safeDestination(formData.get('redirectTo') ?? url.searchParams.get('redirectTo'));
		const parsed = loginSchema.safeParse({
			email: formData.get('email'),
			password: formData.get('password')
		});
		if (!parsed.success) {
			return fail(400, {
				error: parsed.error.issues[0]?.message ?? 'Check your sign-in details.',
				redirectTo
			});
		}

		const { error: signInError } = await locals.supabase.auth.signInWithPassword(parsed.data);
		if (signInError) {
			return fail(400, {
				error: 'Sign-in failed. Check your email and password, then try again.',
				redirectTo
			});
		}

		redirect(303, redirectTo);
	}
};
