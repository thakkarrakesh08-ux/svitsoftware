import { error, fail, redirect } from '@sveltejs/kit';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Actions, PageServerLoad } from './$types';
import { describeAuthError, isUnauthenticatedAuthError } from '../../lib/server/auth-session';
import { createSupabaseAdminClient } from '../../lib/server/supabase';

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
	default: async ({ request, locals, cookies, setHeaders }) => {
		setHeaders({ 'cache-control': 'private, no-store' });
		const formData = await request.formData();
		const parsed = passwordSchema.safeParse({
			password: formData.get('password'),
			confirmPassword: formData.get('confirmPassword')
		});
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? 'Check your new password.' });
		}

		const { data: authData, error: userError } = await locals.supabase.auth.getUser();
		if (userError && !isUnauthenticatedAuthError(userError)) {
			console.error(`Unable to verify Supabase session: ${describeAuthError(userError)}`);
			return fail(503, { error: 'Unable to verify the current session. Try again later.' });
		}
		if (!authData.user) return fail(401, { error: 'Your recovery session expired. Request a new reset link.' });

		const profileResult = await locals.supabase
			.from('profiles')
			.select('pending_user_role_id')
			.eq('id', authData.user.id)
			.maybeSingle();
		if (profileResult.error) {
			console.error(`Unable to check password setup status: ${profileResult.error.message}`);
			return fail(503, { error: 'Unable to verify account setup. Try again later.' });
		}
		const requiresSetup =
			authData.user.app_metadata?.must_change_password === true ||
			Boolean(profileResult.data?.pending_user_role_id);

		let adminClient: SupabaseClient | undefined;
		if (requiresSetup) {
			try {
				adminClient = createSupabaseAdminClient();
			} catch {
				return fail(503, { error: 'Password setup is unavailable until the server Auth key is configured.' });
			}
		}

		const { error: updateError } = await locals.supabase.auth.updateUser({
			password: parsed.data.password
		});
		if (updateError) return fail(400, { error: 'Unable to update the password. Request a new reset link.' });

		if (requiresSetup && adminClient) {
			const { error: metadataError } = await adminClient.auth.admin.updateUserById(authData.user.id, {
				app_metadata: {
					...authData.user.app_metadata,
					must_change_password: false
				}
			});
			if (metadataError) {
				console.error(`Unable to complete password setup metadata: ${metadataError.message}`);
				return fail(503, { error: 'Password changed, but account activation could not finish. Submit the new password again or contact an administrator.' });
			}

			const { error: setupError } = await adminClient.rpc('complete_user_password_setup', {
				p_user_id: authData.user.id
			});
			if (setupError) {
				console.error(`Unable to activate provisioned account: ${setupError.message}`);
				return fail(503, { error: 'Password changed, but account activation could not finish. Submit the new password again or contact an administrator.' });
			}
		}

		const { error: signOutError } = await locals.supabase.auth.signOut();
		if (signOutError) return fail(500, { error: 'Password changed, but the session could not be closed. Sign out manually.' });
		cookies.delete('edutrack-role-assignment', { path: '/' });
		redirect(303, '/login?passwordUpdated=1');
	}
};
