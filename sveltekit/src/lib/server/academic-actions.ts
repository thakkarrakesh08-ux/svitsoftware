import { fail, redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import type { AcademicEntity } from '#lib/academic';
import { ACADEMIC_ENTITY_META } from '#lib/academic';
import { assertSameOrigin, requireSuperAdmin } from './admin';
import {
	academicFormFields,
	academicSchemas,
	formValues
} from './academic-schemas';

const optionalColumns: Record<AcademicEntity, readonly string[]> = {
	departments: [
		'short_name',
		'description',
		'department_email',
		'contact_number',
		'hod_user_id'
	],
	programmes: ['regulatory_body', 'description'],
	branches: ['short_name'],
	semesters: ['academic_level'],
	divisions: [],
	subjects: ['short_name', 'elective_group', 'description'],
	branch_subjects: ['effective_to']
};

function emptyToNull(entity: AcademicEntity, record: Record<string, unknown>) {
	const columns = optionalColumns[entity];
	for (const column of columns) {
		const value = record[column];
		if (typeof value === 'string' && value.trim() === '') record[column] = null;
	}
	return record;
}

export function academicErrorMessage(error: { code?: string; message: string; details?: string | null }) {
	switch (error.code) {
		case '23505':
			return 'A record with this code already exists in the selected scope. Codes must be unique.';
		case '23503':
			return 'A selected parent record is missing or belongs to another college. Refresh the form and try again.';
		case '23514':
			return 'The database rejected these details. Check that all parents are active and belong to the same college.';
		case '23P01':
			return 'An overlapping subject mapping already exists for this branch, semester and subject.';
		case '42501':
			return 'You do not have permission to manage academic records for this tenant.';
		case '42P01':
			return 'The Phase 3 migration has not been applied. Apply 202612090010_phase3_academic_structure.sql first.';
		default:
			return error.message || 'Unable to save the record.';
	}
}

function redirectTarget(entity: AcademicEntity, id?: string) {
	const meta = ACADEMIC_ENTITY_META[entity];
	return id ? `${meta.route}/${id}/edit` : meta.route;
}

export function createAcademicAction(entity: AcademicEntity) {
	return async function handle(event: RequestEvent) {
		assertSameOrigin(event);
		const context = await requireSuperAdmin(event);
		const formData = await event.request.formData();
		const values = formValues(formData, academicFormFields[entity]);
		const parsed = academicSchemas[entity].safeParse(values);
		if (!parsed.success) {
			return fail(400, {
				error: parsed.error.issues[0]?.message ?? 'Check the record details.',
				values
			});
		}

		const record = emptyToNull(entity, {
			...parsed.data,
			university_id: context.university.id
		}) as Record<string, unknown>;
		if (entity === 'departments') record.hod_user_id = null;
		if (entity === 'branch_subjects' && !record.effective_to) record.effective_to = null;

		const meta = ACADEMIC_ENTITY_META[entity];
		const result = await context.supabase
			.from(meta.table)
			.insert(record)
			.select('id')
			.single();
		if (result.error) {
			console.error(`Unable to create ${meta.singular}: ${result.error.message}`);
			return fail(result.error.code === '23505' ? 409 : 400, {
				error: academicErrorMessage(result.error),
				values
			});
		}
		redirect(303, `${redirectTarget(entity, String(result.data.id))}?success=created`);
	};
}

export function updateAcademicAction(entity: AcademicEntity) {
	return async function handle(event: RequestEvent) {
		assertSameOrigin(event);
		const context = await requireSuperAdmin(event);
		const formData = await event.request.formData();
		const id = String(formData.get('id') ?? '').trim();
		const values = formValues(formData, academicFormFields[entity]);
		if (!/^[0-9a-f-]{36}$/i.test(id)) {
			return fail(400, { error: 'Invalid record identifier.', values });
		}
		const parsed = academicSchemas[entity].safeParse(values);
		if (!parsed.success) {
			return fail(400, {
				error: parsed.error.issues[0]?.message ?? 'Check the record details.',
				values
			});
		}

		const record = emptyToNull(entity, {
			...parsed.data,
			university_id: context.university.id
		}) as Record<string, unknown>;
		if (entity === 'branch_subjects' && !record.effective_to) record.effective_to = null;

		const meta = ACADEMIC_ENTITY_META[entity];
		const result = await context.supabase
			.from(meta.table)
			.update(record)
			.eq('id', id)
			.eq('university_id', context.university.id)
			.select('id')
			.maybeSingle();
		if (result.error) {
			console.error(`Unable to update ${meta.singular}: ${result.error.message}`);
			return fail(result.error.code === '23505' ? 409 : 400, {
				error: academicErrorMessage(result.error),
				values
			});
		}
		if (!result.data) {
			return fail(404, { error: `${meta.singular} not found in this university.`, values });
		}
		redirect(303, `${redirectTarget(entity, id)}?success=updated`);
	};
}

export function toggleAcademicAction(entity: AcademicEntity) {
	return async function handle(event: RequestEvent) {
		assertSameOrigin(event);
		const context = await requireSuperAdmin(event);
		const formData = await event.request.formData();
		const id = String(formData.get('id') ?? '').trim();
		const nextActive = String(formData.get('next_active') ?? '');
		const returnTo = String(formData.get('return_to') ?? 'edit');
		if (!/^[0-9a-f-]{36}$/i.test(id) || !['true', 'false'].includes(nextActive)) {
			return fail(400, { error: 'Invalid status request.' });
		}
		const meta = ACADEMIC_ENTITY_META[entity];
		const result = await context.supabase
			.from(meta.table)
			.update({ is_active: nextActive === 'true' })
			.eq('id', id)
			.eq('university_id', context.university.id)
			.select('id')
			.maybeSingle();
		if (result.error) {
			console.error(`Unable to change ${meta.singular} status: ${result.error.message}`);
			return fail(500, { error: academicErrorMessage(result.error) });
		}
		if (!result.data) return fail(404, { error: `${meta.singular} not found in this university.` });
		redirect(
			303,
			`${returnTo === 'list' ? meta.route : redirectTarget(entity, id)}?success=${nextActive === 'true' ? 'activated' : 'deactivated'}`
		);
	};
}
