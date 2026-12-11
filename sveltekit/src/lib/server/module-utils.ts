import { fail } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { assertSameOrigin, requireSuperAdmin } from './admin';

export const UUID_RE = /^[0-9a-f-]{36}$/i;

export function uuidOrNull(value: FormDataEntryValue | string | null | undefined) {
	const text = typeof value === 'string' ? value.trim() : '';
	return UUID_RE.test(text) ? text : null;
}

export function textField(formData: FormData, name: string) {
	const value = formData.get(name);
	return typeof value === 'string' ? value.trim() : '';
}

type DbError = { code?: string; message: string };

export function moduleErrorMessage(error: DbError, migrationHint?: string) {
	switch (error.code) {
		case '23505':
			return 'This record already exists (duplicate code/number in the same scope).';
		case '23503':
			return 'A selected record is missing or belongs to another university/college.';
		case '23514':
			return 'The database rejected these values. Check the fields and try again.';
		case '42501':
			return 'You do not have database permission for this action in this university. Check the RLS policies/migration and your Super Admin assignment.';
		case '42P01':
			return migrationHint ?? 'A required table is missing. Apply the latest migrations in supabase/migrations in order.';
		case 'P0002':
			return 'The requested record was not found (it may already have been reviewed).';
		default:
			return error.message || 'Unable to save the record.';
	}
}

export async function formContext(event: RequestEvent) {
	assertSameOrigin(event);
	return requireSuperAdmin(event);
}

export function actionFail(error: DbError, migrationHint?: string, values?: Record<string, unknown>) {
	console.error(`Module action failed: ${error.message}`);
	return fail(error.code === '23505' ? 409 : 400, {
		error: moduleErrorMessage(error, migrationHint),
		...(values ? { values } : {})
	});
}

export function isValidDateRange(from: string, to: string) {
	return !from || !to || from <= to;
}

export function csvEscape(value: unknown) {
	const text = value === null || value === undefined ? '' : String(value);
	return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toCsv(columns: string[], rows: Array<Array<unknown>>) {
	return [columns.join(','), ...rows.map((row) => row.map(csvEscape).join(','))].join('\n') + '\n';
}
