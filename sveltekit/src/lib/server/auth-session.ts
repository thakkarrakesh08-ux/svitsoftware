export interface AuthErrorLike {
	name?: string;
	status?: number;
	code?: string;
	message?: string;
}

const INVALID_SESSION_CODES = new Set([
	'invalid_grant',
	'refresh_token_not_found',
	'refresh_token_already_used',
	'session_not_found',
	'session_expired',
	'bad_jwt',
	'user_not_found',
	'user_banned'
]);

const INVALID_SESSION_NAMES = new Set(['AuthInvalidJwtError', 'AuthInvalidTokenResponseError']);

export function isMissingAuthSession(authError: AuthErrorLike | null): boolean {
	return authError?.name === 'AuthSessionMissingError';
}

/**
 * True when Supabase definitively rejected the presented session, e.g. an
 * expired or revoked refresh token ("Refresh token is not valid", 400).
 * The session can never become valid again: the stored cookie must be
 * discarded and the visitor treated as signed out, otherwise every page
 * (including /login) fails forever while the browser resends the dead cookie.
 */
export function isInvalidAuthSession(authError: AuthErrorLike | null): boolean {
	if (!authError) return false;
	if (INVALID_SESSION_NAMES.has(authError.name ?? '')) return true;
	if (authError.code && INVALID_SESSION_CODES.has(authError.code)) return true;
	if (
		authError.name === 'AuthApiError' &&
		typeof authError.status === 'number' &&
		authError.status >= 400 &&
		authError.status < 500 &&
		authError.status !== 429
	) {
		return true;
	}
	const message = authError.message ?? '';
	return (
		/refresh token.*(not valid|invalid|not found|already used|expired)/i.test(message) ||
		/session.*(not found|expired)/i.test(message)
	);
}

/** True when there is no usable session: either none stored, or a rejected one. */
export function isUnauthenticatedAuthError(authError: AuthErrorLike | null): boolean {
	return isMissingAuthSession(authError) || isInvalidAuthSession(authError);
}

/**
 * True for transient Supabase Auth failures (network error, 429, 5xx such as
 * a paused/unreachable project) where retrying later may succeed. These are
 * the only failures that should surface as 503.
 */
export function isRetryableAuthError(authError: AuthErrorLike | null): boolean {
	if (!authError) return false;
	if (authError.name === 'AuthRetryableFetchError') return true;
	return (
		typeof authError.status === 'number' && (authError.status === 429 || authError.status >= 500)
	);
}

export function describeAuthError(authError: AuthErrorLike | null): string {
	if (!authError) return 'unknown error';
	const parts = [authError.name, authError.code, authError.message].filter(Boolean);
	return parts.join(' ');
}
