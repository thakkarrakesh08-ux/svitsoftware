import { describe, it, expect } from 'vitest';
import {
	isMissingAuthSession,
	isInvalidAuthSession,
	isUnauthenticatedAuthError,
	isRetryableAuthError,
	describeAuthError
} from './auth-session';

// Exact error returned by GoTrue when the stored refresh token is dead
// (revoked, rotated, reused, or the user/session no longer exists).
const staleRefreshToken = {
	name: 'AuthApiError',
	message: 'Refresh token is not valid',
	status: 400,
	code: 'validation_failed'
};

describe('isMissingAuthSession', () => {
	it('detects AuthSessionMissingError', () => {
		expect(isMissingAuthSession({ name: 'AuthSessionMissingError' })).toBe(true);
		expect(isMissingAuthSession(staleRefreshToken)).toBe(false);
		expect(isMissingAuthSession(null)).toBe(false);
	});
});

describe('isInvalidAuthSession', () => {
	it('detects a dead refresh token (400 AuthApiError)', () => {
		expect(isInvalidAuthSession(staleRefreshToken)).toBe(true);
	});

	it('detects invalid_grant / refresh-token error codes', () => {
		expect(isInvalidAuthSession({ name: 'AuthApiError', status: 400, code: 'invalid_grant' })).toBe(true);
		expect(
			isInvalidAuthSession({ name: 'AuthApiError', status: 400, code: 'refresh_token_not_found' })
		).toBe(true);
		expect(
			isInvalidAuthSession({ name: 'AuthApiError', status: 400, code: 'refresh_token_already_used' })
		).toBe(true);
	});

	it('detects expired/invalid access tokens', () => {
		expect(isInvalidAuthSession({ name: 'AuthApiError', status: 401, code: 'bad_jwt' })).toBe(true);
		expect(isInvalidAuthSession({ name: 'AuthInvalidJwtError', message: 'Token signature is invalid' })).toBe(true);
		expect(isInvalidAuthSession({ name: 'AuthApiError', status: 401, code: 'session_not_found' })).toBe(true);
	});

	it('is false for missing session, transient failures, and null', () => {
		expect(isInvalidAuthSession({ name: 'AuthSessionMissingError' })).toBe(false);
		expect(isInvalidAuthSession({ name: 'AuthRetryableFetchError', status: 503 })).toBe(false);
		expect(isInvalidAuthSession({ name: 'AuthApiError', status: 500, code: 'unexpected_failure' })).toBe(false);
		expect(isInvalidAuthSession({ name: 'AuthApiError', status: 429, code: 'over_request_rate_limit' })).toBe(false);
		expect(isInvalidAuthSession(null)).toBe(false);
	});
});

describe('isUnauthenticatedAuthError', () => {
	it('covers both missing and invalid sessions', () => {
		expect(isUnauthenticatedAuthError({ name: 'AuthSessionMissingError' })).toBe(true);
		expect(isUnauthenticatedAuthError(staleRefreshToken)).toBe(true);
		expect(isUnauthenticatedAuthError({ name: 'AuthRetryableFetchError', status: 503 })).toBe(false);
		expect(isUnauthenticatedAuthError(null)).toBe(false);
	});
});

describe('isRetryableAuthError', () => {
	it('detects fetch failures, rate limits, and 5xx', () => {
		expect(isRetryableAuthError({ name: 'AuthRetryableFetchError', status: 0 })).toBe(true);
		expect(isRetryableAuthError({ name: 'AuthApiError', status: 429 })).toBe(true);
		expect(isRetryableAuthError({ name: 'AuthApiError', status: 503 })).toBe(true);
	});

	it('is false for definitive session rejection', () => {
		expect(isRetryableAuthError(staleRefreshToken)).toBe(false);
		expect(isRetryableAuthError(null)).toBe(false);
	});
});

describe('describeAuthError', () => {
	it('formats name, code, and message for server logs', () => {
		expect(describeAuthError(staleRefreshToken)).toBe(
			'AuthApiError validation_failed Refresh token is not valid'
		);
		expect(describeAuthError(null)).toBe('unknown error');
	});
});
