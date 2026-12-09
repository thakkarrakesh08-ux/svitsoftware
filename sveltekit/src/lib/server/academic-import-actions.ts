import { fail, redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { isAcademicEntity, ACADEMIC_ENTITY_META } from '#lib/academic';
import { assertSameOrigin, requireSuperAdmin } from './admin';
import { academicErrorMessage } from './academic-actions';
import { prepareImport } from './academic-import';

async function readCsv(event: RequestEvent) {
	const formData = await event.request.formData();
	const entity = String(formData.get('entity') ?? '');
	if (!isAcademicEntity(entity)) {
		return { error: 'Choose a valid import entity.', formData, entity: null, csvText: '' };
	}
	const file = formData.get('file');
	let csvText = String(formData.get('csv_text') ?? '');
	if (file instanceof File && file.size > 0) {
		if (!/\.(csv|txt)$/i.test(file.name)) {
			return {
				error: 'Upload a CSV file. Excel workbooks must be saved as CSV UTF-8 before importing.',
				formData,
				entity,
				csvText
			};
		}
		if (file.size > 2 * 1024 * 1024) {
			return { error: 'The import file is larger than 2 MB.', formData, entity, csvText };
		}
		csvText = await file.text();
	}
	if (!csvText.trim()) {
		return { error: 'Upload a CSV file or paste CSV content.', formData, entity, csvText };
	}
	return { error: null, formData, entity, csvText };
}

export async function previewImportAction(event: RequestEvent) {
	assertSameOrigin(event);
	const context = await requireSuperAdmin(event);
	const input = await readCsv(event);
	if (input.error || !input.entity) {
		return fail(400, {
			error: input.error ?? 'Choose an import entity.',
			preview: null,
			csvText: input.csvText,
			entity: input.entity
		});
	}
	try {
		const prepared = await prepareImport(
			context.supabase,
			context.university.id,
			input.entity,
			input.csvText
		);
		return {
			error: null,
			preview: prepared.preview,
			csvText: input.csvText,
			entity: input.entity
		};
	} catch (cause) {
		return fail(400, {
			error: cause instanceof Error ? cause.message : 'Unable to read the import file.',
			preview: null,
			csvText: input.csvText,
			entity: input.entity
		});
	}
}

export async function confirmImportAction(event: RequestEvent) {
	assertSameOrigin(event);
	const context = await requireSuperAdmin(event);
	const input = await readCsv(event);
	if (input.error || !input.entity) {
		return fail(400, {
			error: input.error ?? 'Choose an import entity.',
			preview: null,
			csvText: input.csvText,
			entity: input.entity
		});
	}
	try {
		const prepared = await prepareImport(
			context.supabase,
			context.university.id,
			input.entity,
			input.csvText
		);
		if (prepared.preview.errorCount > 0) {
			return fail(400, {
				error: `${prepared.preview.errorCount} row(s) still have errors. Fix them before importing.`,
				preview: prepared.preview,
				csvText: input.csvText,
				entity: input.entity
			});
		}
		const result = await context.supabase.rpc('import_academic_rows', {
			p_entity: input.entity,
			p_rows: prepared.rows
		});
		if (result.error) {
			return fail(400, {
				error: academicErrorMessage(result.error),
				preview: prepared.preview,
				csvText: input.csvText,
				entity: input.entity
			});
		}
	} catch (cause) {
		return fail(400, {
			error: cause instanceof Error ? cause.message : 'Unable to import the file.',
			preview: null,
			csvText: input.csvText,
			entity: input.entity
		});
	}
	redirect(303, `${ACADEMIC_ENTITY_META[input.entity].route}?success=imported`);
}
