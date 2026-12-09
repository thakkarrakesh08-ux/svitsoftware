import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, locals }) => {
	const tokenHash = url.searchParams.get('token_hash');
	const type = url.searchParams.get('type');

	const code = url.searchParams.get('code');
	if (code) {
		const { error: exchangeError } = await locals.supabase.auth.exchangeCodeForSession(code);
		if (exchangeError) error(400, 'This recovery link is invalid or has expired.');
	} else if (tokenHash && type === 'recovery') {
		const { error: verificationError } = await locals.supabase.auth.verifyOtp({
			token_hash: tokenHash,
			type: 'recovery'
		});
		if (verificationError) error(400, 'This recovery link is invalid or has expired.');
	} else {
		error(400, 'Invalid or expired recovery link.');
	}

	redirect(303, '/reset-password');
};
